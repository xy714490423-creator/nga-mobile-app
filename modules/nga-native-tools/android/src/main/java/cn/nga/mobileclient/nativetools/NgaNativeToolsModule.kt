package cn.nga.mobileclient.nativetools

import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ClipDescription
import android.content.ClipboardManager
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.provider.Settings
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import android.view.WindowManager
import android.webkit.CookieManager
import androidx.core.content.FileProvider
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.BufferedInputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.InetAddress
import java.net.URL
import java.security.KeyStore
import java.security.MessageDigest
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong
import java.util.concurrent.atomic.AtomicReference
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import kotlin.coroutines.resume
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull

class NgaNativeToolsModule : Module() {
  companion object {
    private const val SECURE_KEY_ALIAS = "nga_secure_vault_v1"
    private const val SECURE_PREFS_NAME = "nga_secure_prefs_v1"
    private const val SECURE_VALUE_PREFIX = "v1:"
    private const val GCM_TAG_BITS = 128
    private const val GCM_IV_BYTES = 12
    private const val APK_CACHE_SUBDIR = "apk-updates"
    private const val MAX_APK_BYTES = 200L * 1024L * 1024L
    private const val MIN_APK_BYTES = 100L * 1024L
    private const val MAX_REDIRECTS = 8
    private const val USER_AGENT = "NGA-Mobile-Updater/1.5.0"
  }

  private val secureLock = Any()
  private val downloadStateLock = Any()
  private var downloadInProgress = false
  private var downloadGeneration = 0L
  private val cancelledGeneration = AtomicLong(0L)
  private val activeConnRef = AtomicReference<HttpURLConnection?>(null)

  private fun isDownloadCancelled(generation: Long): Boolean {
    return cancelledGeneration.get() >= generation
  }

  private val shareLock = Any()
  private val hasIncomingShareListener = AtomicBoolean(false)
  private val shareSeq = AtomicLong(0L)
  private var pendingIncomingShare: String? = null
  private var pendingIncomingShareId: String? = null

  // ---------------------------------------------------------------------------
  // AndroidKeyStore AES-256-GCM Hardware-Backed Secure Storage Helpers
  // ---------------------------------------------------------------------------

  private fun loadExistingSecretKey(): SecretKey? {
    val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    val entry = ks.getEntry(SECURE_KEY_ALIAS, null) as? KeyStore.SecretKeyEntry
    return entry?.secretKey
  }

  private fun generateSecretKey(recreate: Boolean = false): SecretKey {
    val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    if (recreate && ks.containsAlias(SECURE_KEY_ALIAS)) {
      ks.deleteEntry(SECURE_KEY_ALIAS)
    } else {
      val existing = (ks.getEntry(SECURE_KEY_ALIAS, null) as? KeyStore.SecretKeyEntry)?.secretKey
      if (existing != null) return existing
    }
    val keyGen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
    val spec = KeyGenParameterSpec.Builder(
      SECURE_KEY_ALIAS,
      KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
    )
      .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
      .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
      .setKeySize(256)
      .setRandomizedEncryptionRequired(true)
      .build()
    keyGen.init(spec)
    return keyGen.generateKey()
  }

  private fun encryptWithKeyStore(plaintext: String): String {
    fun runEncrypt(key: SecretKey): String {
      val cipher = Cipher.getInstance("AES/GCM/NoPadding")
      cipher.init(Cipher.ENCRYPT_MODE, key)
      val iv = cipher.iv
      if (iv == null || iv.size != GCM_IV_BYTES) {
        throw IllegalStateException("Unexpected GCM IV length: ${iv?.size ?: 0}")
      }
      val ciphertext = cipher.doFinal(plaintext.toByteArray(Charsets.UTF_8))
      val ivB64 = Base64.encodeToString(iv, Base64.NO_WRAP)
      val ctB64 = Base64.encodeToString(ciphertext, Base64.NO_WRAP)
      return "$SECURE_VALUE_PREFIX$ivB64:$ctB64"
    }

    return try {
      runEncrypt(generateSecretKey(recreate = false))
    } catch (_: Exception) {
      // Recover if keystore key was invalidated after OS/lockscreen change
      runEncrypt(generateSecretKey(recreate = true))
    }
  }

  private fun decryptWithKeyStore(encoded: String): String? {
    if (!encoded.startsWith(SECURE_VALUE_PREFIX)) return null
    val body = encoded.substring(SECURE_VALUE_PREFIX.length)
    val sepIdx = body.indexOf(':')
    if (sepIdx <= 0 || sepIdx >= body.length - 1) return null
    val iv = Base64.decode(body.substring(0, sepIdx), Base64.NO_WRAP)
    val ciphertext = Base64.decode(body.substring(sepIdx + 1), Base64.NO_WRAP)
    if (iv.size != GCM_IV_BYTES || ciphertext.isEmpty()) return null
    val key = loadExistingSecretKey() ?: return null
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(GCM_TAG_BITS, iv))
    val plainBytes = cipher.doFinal(ciphertext)
    return String(plainBytes, Charsets.UTF_8)
  }

  // ---------------------------------------------------------------------------
  // Incoming Share Intent Helpers (Crash-Safe & Single-Channel)
  // ---------------------------------------------------------------------------

  private fun extractShareTextFromIntent(intent: Intent?): String? {
    if (intent == null) return null
    return try {
      if (intent.getBooleanExtra("__nga_share_consumed__", false)) return null
      when (intent.action) {
        Intent.ACTION_SEND -> {
          val extraText = intent.getStringExtra(Intent.EXTRA_TEXT)?.trim()
          val clipText = intent.clipData
            ?.takeIf { it.itemCount > 0 }
            ?.getItemAt(0)
            ?.text
            ?.toString()
            ?.trim()
          val chosen = if (!extraText.isNullOrBlank()) extraText else clipText
          if (!chosen.isNullOrBlank()) {
            intent.putExtra("__nga_share_consumed__", true)
            chosen
          } else {
            null
          }
        }
        // ACTION_VIEW is handled exclusively by Expo Router (+native-intent.ts)
        // to avoid dual-channel navigation races and foreground ghost replays.
        else -> null
      }
    } catch (_: Throwable) {
      null
    }
  }

  // ---------------------------------------------------------------------------
  // APK Download Security & Archive Verification Helpers
  // ---------------------------------------------------------------------------

  private fun sanitizeApkFileName(rawName: String): String {
    val cleaned = rawName
      .trim()
      .replace(Regex("[^a-zA-Z0-9._-]"), "_")
      .replace(Regex("\\.{2,}"), "_")
      .trimStart('.')
    val nonEmpty = if (cleaned.isBlank()) "nga-update.apk" else cleaned
    return if (nonEmpty.endsWith(".apk", ignoreCase = true)) nonEmpty else "$nonEmpty.apk"
  }

  private fun getCanonicalApkCacheDir(ctx: Context): File {
    val cacheDir = File(ctx.cacheDir, APK_CACHE_SUBDIR)
    if (!cacheDir.exists()) {
      cacheDir.mkdirs()
    }
    return cacheDir.canonicalFile
  }

  private fun resolveVerifiedCachedApk(ctx: Context, filePath: String): File? {
    if (filePath.isBlank()) return null
    return try {
      val canonicalCacheDir = getCanonicalApkCacheDir(ctx)
      val candidate = File(filePath).canonicalFile
      if (candidate.parentFile != canonicalCacheDir) return null
      if (!candidate.name.endsWith(".apk", ignoreCase = true)) return null
      if (!candidate.exists() || !candidate.isFile) return null
      candidate
    } catch (_: Throwable) {
      null
    }
  }

  private fun isForbiddenIpv4(b0: Int, b1: Int, b2: Int): Boolean {
    if (b0 == 0) return true                                // 0.0.0.0/8 (this network / any-local)
    if (b0 == 10) return true                               // 10.0.0.0/8 (RFC1918 private)
    if (b0 == 100 && (b1 and 0xC0) == 64) return true       // 100.64.0.0/10 (CGNAT & Alibaba metadata 100.100.100.200)
    if (b0 == 127) return true                              // 127.0.0.0/8 (loopback)
    if (b0 == 169 && b1 == 254) return true                 // 169.254.0.0/16 (link-local & cloud metadata 169.254.169.254)
    if (b0 == 172 && b1 in 16..31) return true              // 172.16.0.0/12 (RFC1918 private)
    if (b0 == 192 && b1 == 0 && b2 == 0) return true        // 192.0.0.0/24 (IETF protocol assignments)
    if (b0 == 192 && b1 == 0 && b2 == 2) return true        // 192.0.2.0/24 (TEST-NET-1)
    if (b0 == 192 && b1 == 168) return true                 // 192.168.0.0/16 (RFC1918 private)
    // Intentionally allow 198.18.0.0/15 (RFC 2544) used as Fake-IP pool by Clash/Mihomo/FlClash/sing-box TUN proxies
    if (b0 == 198 && b1 == 51 && b2 == 100) return true     // 198.51.100.0/24 (TEST-NET-2)
    if (b0 == 203 && b1 == 0 && b2 == 113) return true      // 203.0.113.0/24 (TEST-NET-3)
    if (b0 >= 224) return true                              // 224.0.0.0/4 multicast + 240.0.0.0/4 reserved + 255.255.255.255
    return false
  }

  private fun isForbiddenAddress(addr: InetAddress): Boolean {
    if (
      addr.isAnyLocalAddress ||
      addr.isLoopbackAddress ||
      addr.isLinkLocalAddress ||
      addr.isSiteLocalAddress ||
      addr.isMulticastAddress
    ) {
      return true
    }
    val raw = addr.address ?: return true
    if (raw.size == 4) {
      return isForbiddenIpv4(
        raw[0].toInt() and 0xFF,
        raw[1].toInt() and 0xFF,
        raw[2].toInt() and 0xFF
      )
    }
    if (raw.size == 16) {
      val b0 = raw[0].toInt() and 0xFF
      val b1 = raw[1].toInt() and 0xFF
      val b2 = raw[2].toInt() and 0xFF
      // Block ULA fc00::/7 (including fd00::/8 & fd00:ec2::254 cloud metadata),
      // while allowing Clash/Mihomo/FlClash/sing-box Fake-IP range fc00::/18
      val isFakeIpV6 = b0 == 0xFC && b1 == 0x00 && (b2 and 0xC0) == 0x00
      if ((b0 and 0xFE) == 0xFC && !isFakeIpV6) return true
      // fe80::/10 link-local, fec0::/10 site-local
      if (b0 == 0xFE && ((b1 and 0xC0) == 0x80 || (b1 and 0xC0) == 0xC0)) return true
      // ff00::/8 multicast
      if (b0 == 0xFF) return true
      // Unspecified :: or loopback ::1
      val allZeroPrefix = (0..14).all { raw[it].toInt() == 0 }
      if (allZeroPrefix && (raw[15].toInt() == 0 || raw[15].toInt() == 1)) return true
      // IPv4-compatible IPv6 ::a.b.c.d
      val isIpv4Compatible = (0..11).all { raw[it].toInt() == 0 }
      if (isIpv4Compatible) {
        return isForbiddenIpv4(
          raw[12].toInt() and 0xFF,
          raw[13].toInt() and 0xFF,
          raw[14].toInt() and 0xFF
        )
      }
      // IPv4-mapped IPv6 ::ffff:a.b.c.d
      val isIpv4Mapped = (0..9).all { raw[it].toInt() == 0 } &&
        (raw[10].toInt() and 0xFF) == 0xFF &&
        (raw[11].toInt() and 0xFF) == 0xFF
      if (isIpv4Mapped) {
        return isForbiddenIpv4(
          raw[12].toInt() and 0xFF,
          raw[13].toInt() and 0xFF,
          raw[14].toInt() and 0xFF
        )
      }
      // NAT64 well-known prefix 64:ff9b::/96
      val isNat64 = (raw[0].toInt() and 0xFF) == 0x00 &&
        (raw[1].toInt() and 0xFF) == 0x64 &&
        (raw[2].toInt() and 0xFF) == 0xFF &&
        (raw[3].toInt() and 0xFF) == 0x9B &&
        (4..11).all { raw[it].toInt() == 0 }
      if (isNat64) {
        return isForbiddenIpv4(
          raw[12].toInt() and 0xFF,
          raw[13].toInt() and 0xFF,
          raw[14].toInt() and 0xFF
        )
      }
      return false
    }
    return true
  }

  private fun validateHttpsDownloadUrl(rawUrl: String): URL {
    val trimmed = rawUrl.trim()
    val parsed = try {
      URL(trimmed)
    } catch (_: Exception) {
      throw SecurityException("下载地址格式无效")
    }
    if (!parsed.protocol.equals("https", ignoreCase = true)) {
      throw SecurityException("仅允许使用 HTTPS 协议下载安装包")
    }
    if (!parsed.userInfo.isNullOrEmpty()) {
      throw SecurityException("下载地址不允许包含凭据信息")
    }
    val host = parsed.host?.trim()?.lowercase()
    if (host.isNullOrBlank()) {
      throw SecurityException("下载地址缺少有效主机名")
    }
    if (
      host == "localhost" ||
      host.endsWith(".localhost") ||
      host.endsWith(".local") ||
      host.endsWith(".internal")
    ) {
      throw SecurityException("已拦截本地或内网下载地址 ($host)")
    }
    val addresses = try {
      InetAddress.getAllByName(host)
    } catch (_: Exception) {
      throw IllegalStateException("无法解析下载服务器域名 ($host)")
    }
    if (addresses.isEmpty()) {
      throw IllegalStateException("未解析到有效的下载服务器地址 ($host)")
    }
    for (addr in addresses) {
      if (isForbiddenAddress(addr)) {
        throw SecurityException("已拦截不安全的目标网络地址 ($host)")
      }
    }
    return parsed
  }

  private fun getArchivePackageInfo(pm: PackageManager, apkPath: String, withSignatures: Boolean): PackageInfo? {
    if (!withSignatures) {
      return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        pm.getPackageArchiveInfo(apkPath, PackageManager.PackageInfoFlags.of(0L))
      } else {
        @Suppress("DEPRECATION")
        pm.getPackageArchiveInfo(apkPath, 0)
      }
    }

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      val primary = try {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
          pm.getPackageArchiveInfo(
            apkPath,
            PackageManager.PackageInfoFlags.of(PackageManager.GET_SIGNING_CERTIFICATES.toLong())
          )
        } else {
          @Suppress("DEPRECATION")
          pm.getPackageArchiveInfo(apkPath, PackageManager.GET_SIGNING_CERTIFICATES)
        }
      } catch (_: Throwable) {
        null
      }
      if (primary != null && extractSignatureSha256Set(primary).isNotEmpty()) {
        return primary
      }

      // Fallback for AOSP b/243324820 (Android 9-13): GET_SIGNING_CERTIFICATES may return signingInfo == null
      val legacy = try {
        @Suppress("DEPRECATION")
        val legacyFlag = PackageManager.GET_SIGNATURES
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
          pm.getPackageArchiveInfo(apkPath, PackageManager.PackageInfoFlags.of(legacyFlag.toLong()))
        } else {
          @Suppress("DEPRECATION")
          pm.getPackageArchiveInfo(apkPath, legacyFlag)
        }
      } catch (_: Throwable) {
        null
      }
      if (legacy != null && extractSignatureSha256Set(legacy).isNotEmpty()) {
        return legacy
      }
      return primary ?: legacy
    }

    @Suppress("DEPRECATION")
    return pm.getPackageArchiveInfo(apkPath, PackageManager.GET_SIGNATURES)
  }

  private fun getInstalledPackageInfoWithSignatures(pm: PackageManager, packageName: String): PackageInfo? {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      val primary = try {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
          pm.getPackageInfo(
            packageName,
            PackageManager.PackageInfoFlags.of(PackageManager.GET_SIGNING_CERTIFICATES.toLong())
          )
        } else {
          @Suppress("DEPRECATION")
          pm.getPackageInfo(packageName, PackageManager.GET_SIGNING_CERTIFICATES)
        }
      } catch (_: Throwable) {
        null
      }
      if (primary != null && extractSignatureSha256Set(primary).isNotEmpty()) {
        return primary
      }

      // Fallback when GET_SIGNING_CERTIFICATES returns null/empty signingInfo (AOSP b/243324820)
      val legacy = try {
        @Suppress("DEPRECATION")
        val legacyFlag = PackageManager.GET_SIGNATURES
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
          pm.getPackageInfo(packageName, PackageManager.PackageInfoFlags.of(legacyFlag.toLong()))
        } else {
          @Suppress("DEPRECATION")
          pm.getPackageInfo(packageName, legacyFlag)
        }
      } catch (_: Throwable) {
        null
      }
      if (legacy != null && extractSignatureSha256Set(legacy).isNotEmpty()) {
        return legacy
      }
      return primary ?: legacy
    }

    return try {
      @Suppress("DEPRECATION")
      pm.getPackageInfo(packageName, PackageManager.GET_SIGNATURES)
    } catch (_: Throwable) {
      null
    }
  }

  private fun extractSignatureSha256Set(info: PackageInfo): Set<String> {
    val modernSigs = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      val signingInfo = info.signingInfo
      when {
        signingInfo == null -> null
        signingInfo.hasMultipleSigners() -> signingInfo.apkContentsSigners
        else -> signingInfo.apkContentsSigners?.takeIf { it.isNotEmpty() }
          ?: signingInfo.signingCertificateHistory
      }
    } else {
      null
    }

    val sigs = if (!modernSigs.isNullOrEmpty()) {
      modernSigs
    } else {
      @Suppress("DEPRECATION")
      info.signatures
    }

    if (sigs.isNullOrEmpty()) return emptySet()

    val md = MessageDigest.getInstance("SHA-256")
    return sigs.map { sig ->
      md.reset()
      md.digest(sig.toByteArray()).joinToString("") { "%02X".format(it) }
    }.toSet()
  }

  // ---------------------------------------------------------------------------
  // Module Definition
  // ---------------------------------------------------------------------------

  override fun definition() = ModuleDefinition {
    Name("NgaNativeTools")

    Events("onDownloadProgress", "onIncomingShare")

    OnStartObserving("onIncomingShare") {
      hasIncomingShareListener.set(true)
    }

    OnStopObserving("onIncomingShare") {
      hasIncomingShareListener.set(false)
    }

    OnNewIntent { intent ->
      val extracted = extractShareTextFromIntent(intent)
      if (!extracted.isNullOrBlank()) {
        val shareId = shareSeq.incrementAndGet().toString()
        if (hasIncomingShareListener.get()) {
          val delivered = try {
            sendEvent("onIncomingShare", mapOf("payload" to extracted, "shareId" to shareId))
            true
          } catch (_: Throwable) {
            false
          }
          if (!delivered) {
            synchronized(shareLock) {
              pendingIncomingShare = extracted
              pendingIncomingShareId = shareId
            }
          }
        } else {
          synchronized(shareLock) {
            pendingIncomingShare = extracted
            pendingIncomingShareId = shareId
          }
        }
      }
    }

    // --- Secure Vault (AndroidKeyStore AES-256-GCM) ---

    AsyncFunction("getSecureItemAsync") Coroutine { key: String ->
      withContext<String?>(Dispatchers.IO) {
        val ctx = appContext.reactContext ?: return@withContext null
        if (key.isBlank()) return@withContext null
        synchronized(secureLock) {
          try {
            val prefs = ctx.getSharedPreferences(SECURE_PREFS_NAME, Context.MODE_PRIVATE)
            val encoded = prefs.getString(key, null) ?: return@withContext null
            decryptWithKeyStore(encoded)
          } catch (_: Throwable) {
            null
          }
        }
      }
    }

    AsyncFunction("setSecureItemAsync") Coroutine { key: String, value: String ->
      withContext(Dispatchers.IO) {
        val ctx = appContext.reactContext ?: return@withContext false
        if (key.isBlank()) return@withContext false
        synchronized(secureLock) {
          try {
            val encoded = encryptWithKeyStore(value)
            val prefs = ctx.getSharedPreferences(SECURE_PREFS_NAME, Context.MODE_PRIVATE)
            prefs.edit().putString(key, encoded).commit()
          } catch (_: Throwable) {
            false
          }
        }
      }
    }

    AsyncFunction("deleteSecureItemAsync") Coroutine { key: String ->
      withContext(Dispatchers.IO) {
        val ctx = appContext.reactContext ?: return@withContext false
        if (key.isBlank()) return@withContext false
        synchronized(secureLock) {
          try {
            val prefs = ctx.getSharedPreferences(SECURE_PREFS_NAME, Context.MODE_PRIVATE)
            prefs.edit().remove(key).commit()
          } catch (_: Throwable) {
            false
          }
        }
      }
    }

    // --- WebView Cookie Cleanup ---

    AsyncFunction("clearWebViewCookiesAsync") Coroutine { ->
      withContext(Dispatchers.Main) {
        try {
          val cookieManager = CookieManager.getInstance()
          val finished = withTimeoutOrNull(5000L) {
            suspendCancellableCoroutine<Boolean> { cont ->
              cookieManager.removeAllCookies { _ ->
                try {
                  cookieManager.flush()
                } catch (_: Throwable) {
                }
                if (cont.isActive) {
                  cont.resume(true)
                }
              }
            }
          }
          if (finished == null) {
            try {
              cookieManager.flush()
            } catch (_: Throwable) {
            }
            false
          } else {
            true
          }
        } catch (_: Throwable) {
          false
        }
      }
    }

    // --- Brightness Controls ---

    AsyncFunction("setAppBrightnessAsync") { value: Double ->
      val activity = appContext.currentActivity ?: return@AsyncFunction false
      val params = activity.window.attributes
      params.screenBrightness = value.coerceIn(0.02, 1.0).toFloat()
      activity.window.attributes = params
      true
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("restoreSystemBrightnessAsync") {
      val activity = appContext.currentActivity ?: return@AsyncFunction false
      val params = activity.window.attributes
      params.screenBrightness = WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE
      activity.window.attributes = params
      true
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("getSystemBrightnessAsync") {
      val ctx = appContext.reactContext ?: return@AsyncFunction 0.5
      try {
        val raw = Settings.System.getInt(ctx.contentResolver, Settings.System.SCREEN_BRIGHTNESS, 128)
        if (raw <= 0) return@AsyncFunction 0.02
        val resourceMax = try {
          val resId = ctx.resources.getIdentifier(
            "config_screenBrightnessSettingMaximum",
            "integer",
            "android"
          )
          if (resId != 0) ctx.resources.getInteger(resId) else 0
        } catch (_: Throwable) {
          0
        }
        val maxVal = if (resourceMax in 255..65535 && raw <= resourceMax) {
          resourceMax.toDouble()
        } else {
          when {
            raw > 16383 -> 65535.0
            raw > 8191 -> 16383.0
            raw > 4095 -> 8191.0
            raw > 2047 -> 4095.0
            raw > 1023 -> 2047.0
            raw > 255 -> 1023.0
            else -> 255.0
          }
        }
        (raw.toDouble() / maxVal).coerceIn(0.02, 1.0)
      } catch (_: Throwable) {
        0.5
      }
    }

    // --- Clipboard (ANR-Free & Sensitive-Clip Respecting) ---

    AsyncFunction("copyToClipboardAsync") { text: String ->
      val ctx = appContext.reactContext ?: return@AsyncFunction false
      val clipboard = ctx.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
        ?: return@AsyncFunction false
      clipboard.setPrimaryClip(ClipData.newPlainText("nga", text))
      true
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("getClipboardTextAsync") {
      val ctx = appContext.reactContext ?: return@AsyncFunction ""
      try {
        val clipboard = ctx.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
          ?: return@AsyncFunction ""
        if (!clipboard.hasPrimaryClip()) return@AsyncFunction ""
        val desc = clipboard.primaryClipDescription ?: return@AsyncFunction ""
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
          if (desc.extras?.getBoolean(ClipDescription.EXTRA_IS_SENSITIVE, false) == true) {
            return@AsyncFunction ""
          }
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
          if (desc.extras?.getBoolean("android.content.extra.IS_SENSITIVE", false) == true) {
            return@AsyncFunction ""
          }
        }
        if (!desc.hasMimeType(ClipDescription.MIMETYPE_TEXT_PLAIN)) {
          return@AsyncFunction ""
        }
        val clip = clipboard.primaryClip ?: return@AsyncFunction ""
        if (clip.itemCount <= 0) return@AsyncFunction ""
        // Never invoke coerceToText(ctx) on Main thread to avoid ContentProvider/URI IPC ANRs
        val raw = clip.getItemAt(0)?.text?.toString()?.trim() ?: ""
        if (raw.length > 2048) raw.substring(0, 2048) else raw
      } catch (_: Throwable) {
        ""
      }
    }.runOnQueue(Queues.MAIN)

    // --- Incoming Share Consumption ---

    AsyncFunction("consumeIncomingShareAsync") {
      val queued = synchronized(shareLock) {
        val payload = pendingIncomingShare
        pendingIncomingShare = null
        pendingIncomingShareId = null
        payload
      }
      if (!queued.isNullOrBlank()) {
        return@AsyncFunction queued
      }
      val fromActivity = extractShareTextFromIntent(appContext.currentActivity?.intent)
      fromActivity ?: ""
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("clearPendingIncomingShareAsync") { shareId: String? ->
      synchronized(shareLock) {
        if (shareId.isNullOrBlank() || shareId == pendingIncomingShareId) {
          pendingIncomingShare = null
          pendingIncomingShareId = null
        }
      }
      true
    }

    // --- APK Download, Cancel, Cleanup, Verify, Export & Install ---

    AsyncFunction("cancelApkDownloadAsync") Coroutine { ->
      withContext(Dispatchers.IO) {
        val connToClose = synchronized(downloadStateLock) {
          if (downloadInProgress) {
            cancelledGeneration.set(downloadGeneration)
          }
          activeConnRef.getAndSet(null)
        }
        try {
          connToClose?.disconnect()
        } catch (_: Throwable) {
        }
        true
      }
    }

    AsyncFunction("downloadApkAsync") Coroutine { url: String, fileName: String ->
      withContext<Map<String, Any>>(Dispatchers.IO) {
        val ctx = appContext.reactContext
          ?: throw IllegalStateException("React context unavailable")

        val myGeneration = synchronized(downloadStateLock) {
          if (downloadInProgress) {
            throw IllegalStateException("已有下载任务正在进行中")
          }
          downloadInProgress = true
          downloadGeneration += 1L
          downloadGeneration
        }

        var partFile: File? = null
        var activeConn: HttpURLConnection? = null

        try {
          val safeName = sanitizeApkFileName(fileName)
          val canonicalCacheDir = getCanonicalApkCacheDir(ctx)

          // Remove stale APK/partial files inside cacheDir/apk-updates
          canonicalCacheDir.listFiles()?.forEach { f ->
            try {
              if (
                f.isFile &&
                f.canonicalFile.parentFile == canonicalCacheDir &&
                (f.name.endsWith(".apk", ignoreCase = true) || f.name.endsWith(".part", ignoreCase = true))
              ) {
                f.delete()
              }
            } catch (_: Throwable) {
            }
          }

          val nextPartFile = File(canonicalCacheDir, "$safeName.part")
          val outFile = File(canonicalCacheDir, safeName)
          if (
            nextPartFile.canonicalFile.parentFile != canonicalCacheDir ||
            outFile.canonicalFile.parentFile != canonicalCacheDir
          ) {
            throw SecurityException("非法安装包保存路径")
          }
          partFile = nextPartFile

          var currentUrl = url.trim()
          var redirects = 0

          while (true) {
            if (isDownloadCancelled(myGeneration)) {
              throw IllegalStateException("DOWNLOAD_CANCELLED")
            }

            val validatedUrl = validateHttpsDownloadUrl(currentUrl)
            if (isDownloadCancelled(myGeneration)) {
              throw IllegalStateException("DOWNLOAD_CANCELLED")
            }

            val candidate = (validatedUrl.openConnection() as HttpURLConnection).apply {
              instanceFollowRedirects = false
              connectTimeout = 15000
              readTimeout = 30000
              requestMethod = "GET"
              setRequestProperty("User-Agent", USER_AGENT)
              setRequestProperty("Accept", "*/*")
            }
            val cancelledBeforePublish = synchronized(downloadStateLock) {
              if (cancelledGeneration.get() >= myGeneration) {
                true
              } else {
                activeConnRef.set(candidate)
                false
              }
            }
            if (cancelledBeforePublish || isDownloadCancelled(myGeneration)) {
              activeConnRef.compareAndSet(candidate, null)
              try {
                candidate.disconnect()
              } catch (_: Throwable) {
              }
              throw IllegalStateException("DOWNLOAD_CANCELLED")
            }

            val status = candidate.responseCode
            if (isDownloadCancelled(myGeneration)) {
              activeConnRef.compareAndSet(candidate, null)
              try {
                candidate.disconnect()
              } catch (_: Throwable) {
              }
              throw IllegalStateException("DOWNLOAD_CANCELLED")
            }

            if (status in listOf(301, 302, 303, 307, 308)) {
              val location = candidate.getHeaderField("Location")
              activeConnRef.compareAndSet(candidate, null)
              candidate.disconnect()
              if (location.isNullOrBlank()) {
                throw IllegalStateException("重定向缺少 Location 头 ($status)")
              }
              if (redirects >= MAX_REDIRECTS) {
                throw IllegalStateException("重定向次数超过安全限制 ($MAX_REDIRECTS)")
              }
              currentUrl = URL(validatedUrl, location.trim()).toString()
              redirects += 1
              continue
            }

            if (status !in 200..299) {
              activeConnRef.compareAndSet(candidate, null)
              candidate.disconnect()
              throw IllegalStateException("HTTP $status")
            }

            activeConn = candidate
            break
          }

          val conn = activeConn ?: throw IllegalStateException("下载连接建立失败")
          val total = conn.contentLengthLong
          if (total > MAX_APK_BYTES) {
            throw IllegalStateException("安装包体积超过安全上限 (200 MB)")
          }

          val digest = MessageDigest.getInstance("SHA-256")
          var received = 0L
          var lastEmitMs = 0L

          BufferedInputStream(conn.inputStream, 32768).use { input ->
            FileOutputStream(nextPartFile).use { output ->
              val buf = ByteArray(32768)
              while (true) {
                if (isDownloadCancelled(myGeneration)) {
                  throw IllegalStateException("DOWNLOAD_CANCELLED")
                }
                val n = input.read(buf)
                if (n == -1) break
                received += n
                if (received > MAX_APK_BYTES) {
                  throw IllegalStateException("安装包体积超过安全上限 (200 MB)")
                }
                output.write(buf, 0, n)
                digest.update(buf, 0, n)

                val now = System.currentTimeMillis()
                if (now - lastEmitMs >= 120L) {
                  lastEmitMs = now
                  val pct = if (total > 0L) {
                    ((received * 100.0) / total).coerceIn(0.0, 100.0)
                  } else {
                    -1.0
                  }
                  sendEvent(
                    "onDownloadProgress",
                    mapOf(
                      "received" to received.toDouble(),
                      "total" to total.toDouble(),
                      "percent" to pct
                    )
                  )
                }
              }
              output.flush()
            }
          }

          if (isDownloadCancelled(myGeneration)) {
            throw IllegalStateException("DOWNLOAD_CANCELLED")
          }

          if (total > 0L && received != total) {
            throw IllegalStateException("安装包下载不完整，已被截断 ($received / $total B)")
          }

          if (received < MIN_APK_BYTES) {
            throw IllegalStateException("下载文件过小，可能镜像返回了错误页面 ($received B)")
          }

          if (outFile.exists()) outFile.delete()
          if (!nextPartFile.renameTo(outFile)) {
            nextPartFile.copyTo(outFile, overwrite = true)
            nextPartFile.delete()
          }

          sendEvent(
            "onDownloadProgress",
            mapOf(
              "received" to received.toDouble(),
              "total" to (if (total > 0L) total else received).toDouble(),
              "percent" to 100.0
            )
          )

          val shaHex = digest.digest().joinToString("") { "%02X".format(it) }
          mapOf(
            "filePath" to outFile.canonicalPath,
            "size" to received.toDouble(),
            "sha256" to shaHex
          )
        } catch (e: Throwable) {
          try {
            partFile?.let { if (it.exists()) it.delete() }
          } catch (_: Throwable) {
          }
          if (isDownloadCancelled(myGeneration)) {
            throw IllegalStateException("DOWNLOAD_CANCELLED")
          }
          throw e
        } finally {
          val connToClose = synchronized(downloadStateLock) {
            if (downloadGeneration == myGeneration) {
              downloadInProgress = false
            }
            activeConnRef.getAndSet(null)
          }
          try {
            connToClose?.disconnect()
          } catch (_: Throwable) {
          }
          try {
            activeConn?.let { conn ->
              if (conn !== connToClose) {
                conn.disconnect()
              }
            }
          } catch (_: Throwable) {
          }
        }
      }
    }

    AsyncFunction("deleteCachedApkAsync") Coroutine { filePath: String? ->
      withContext(Dispatchers.IO) {
        val ctx = appContext.reactContext ?: return@withContext false
        try {
          val canonicalCacheDir = getCanonicalApkCacheDir(ctx)
          if (filePath.isNullOrBlank()) {
            canonicalCacheDir.listFiles()?.forEach { f ->
              if (
                f.isFile &&
                f.canonicalFile.parentFile == canonicalCacheDir &&
                (f.name.endsWith(".apk", ignoreCase = true) || f.name.endsWith(".part", ignoreCase = true))
              ) {
                f.delete()
              }
            }
            return@withContext true
          }
          val target = File(filePath).canonicalFile
          if (target.parentFile != canonicalCacheDir) {
            return@withContext false
          }
          val partSibling = File(canonicalCacheDir, "${target.name}.part")
          if (partSibling.exists() && partSibling.canonicalFile.parentFile == canonicalCacheDir) {
            partSibling.delete()
          }
          if (target.exists()) target.delete() else true
        } catch (_: Throwable) {
          false
        }
      }
    }

    AsyncFunction("verifyApkArchiveAsync") Coroutine { filePath: String ->
      withContext<Map<String, Any?>>(Dispatchers.IO) {
        val ctx = appContext.reactContext
          ?: return@withContext mapOf(
            "ok" to false,
            "packageName" to null,
            "signatureMatches" to false,
            "error" to "应用上下文不可用"
          )

        val file = resolveVerifiedCachedApk(ctx, filePath)
          ?: return@withContext mapOf(
            "ok" to false,
            "packageName" to null,
            "signatureMatches" to false,
            "error" to "安装包路径非法或文件不存在"
          )

        try {
          val pm = ctx.packageManager
          val archiveInfo = getArchivePackageInfo(pm, file.absolutePath, withSignatures = true)
            ?: return@withContext mapOf(
              "ok" to false,
              "packageName" to null,
              "signatureMatches" to false,
              "error" to "无法解析 APK 文件，安装包可能已损坏"
            )

          val apkPkg = archiveInfo.packageName ?: ""
          if (apkPkg != ctx.packageName) {
            return@withContext mapOf(
              "ok" to false,
              "packageName" to apkPkg,
              "signatureMatches" to false,
              "error" to "安装包包名不匹配（期望 ${ctx.packageName}，实际 $apkPkg）"
            )
          }

          val archiveDigests = extractSignatureSha256Set(archiveInfo)
          if (archiveDigests.isEmpty()) {
            return@withContext mapOf(
              "ok" to false,
              "packageName" to apkPkg,
              "signatureMatches" to false,
              "error" to "未检测到有效的 APK 签名证书，已拦截安装"
            )
          }

          val installedInfo = getInstalledPackageInfoWithSignatures(pm, ctx.packageName)
          val installedDigests = installedInfo?.let { extractSignatureSha256Set(it) } ?: emptySet()
          val signatureMatches = installedDigests.isNotEmpty() && installedDigests == archiveDigests

          mapOf(
            "ok" to true,
            "packageName" to apkPkg,
            "signatureMatches" to signatureMatches,
            "error" to null
          )
        } catch (e: Throwable) {
          mapOf(
            "ok" to false,
            "packageName" to null,
            "signatureMatches" to false,
            "error" to (e.message ?: "APK 校验异常")
          )
        }
      }
    }

    AsyncFunction("exportApkToPublicDownloadsAsync") Coroutine { filePath: String, fileName: String ->
      withContext<Map<String, Any?>>(Dispatchers.IO) {
        val ctx = appContext.reactContext
          ?: return@withContext mapOf("ok" to false, "error" to "应用上下文不可用")

        val srcFile = resolveVerifiedCachedApk(ctx, filePath)
          ?: return@withContext mapOf("ok" to false, "error" to "缓存安装包不存在或路径无效")

        val safeName = sanitizeApkFileName(fileName)

        try {
          if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val resolver = ctx.contentResolver
            val values = ContentValues().apply {
              put(MediaStore.Downloads.DISPLAY_NAME, safeName)
              put(MediaStore.Downloads.MIME_TYPE, "application/vnd.android.package-archive")
              put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS)
              put(MediaStore.Downloads.IS_PENDING, 1)
            }
            val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
              ?: return@withContext mapOf("ok" to false, "error" to "无法在系统下载目录创建文件")

            try {
              resolver.openOutputStream(uri)?.use { outStream ->
                FileInputStream(srcFile).use { inStream ->
                  inStream.copyTo(outStream, 32768)
                }
                outStream.flush()
              } ?: throw IllegalStateException("无法打开下载目录输出流")

              val doneValues = ContentValues().apply {
                put(MediaStore.Downloads.IS_PENDING, 0)
              }
              resolver.update(uri, doneValues, null, null)

              mapOf(
                "ok" to true,
                "displayPath" to "${Environment.DIRECTORY_DOWNLOADS}/$safeName"
              )
            } catch (copyErr: Throwable) {
              try {
                resolver.delete(uri, null, null)
              } catch (_: Throwable) {
              }
              throw copyErr
            }
          } else {
            @Suppress("DEPRECATION")
            val downloadsDir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
            if (!downloadsDir.exists() && !downloadsDir.mkdirs()) {
              return@withContext mapOf("ok" to false, "error" to "无法创建系统下载目录")
            }
            val destFile = File(downloadsDir, safeName)
            if (destFile.canonicalFile.parentFile != downloadsDir.canonicalFile) {
              return@withContext mapOf("ok" to false, "error" to "非法导出目标文件名")
            }
            srcFile.copyTo(destFile, overwrite = true)
            mapOf(
              "ok" to true,
              "displayPath" to "${Environment.DIRECTORY_DOWNLOADS}/$safeName"
            )
          }
        } catch (e: Throwable) {
          mapOf(
            "ok" to false,
            "error" to (e.message ?: "导出安装包到下载目录失败")
          )
        }
      }
    }

    AsyncFunction("canRequestPackageInstallsAsync") {
      val ctx = appContext.reactContext ?: return@AsyncFunction true
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        ctx.packageManager.canRequestPackageInstalls()
      } else {
        true
      }
    }

    AsyncFunction("openUnknownSourcesSettingsAsync") {
      val ctx = appContext.reactContext ?: return@AsyncFunction false
      val activity = appContext.currentActivity
      val pkgUri = Uri.parse("package:${ctx.packageName}")

      fun launch(intent: Intent): Boolean {
        return if (activity != null) {
          activity.startActivity(intent)
          true
        } else {
          intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          ctx.startActivity(intent)
          true
        }
      }

      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        try {
          launch(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, pkgUri))
        } catch (_: ActivityNotFoundException) {
          try {
            launch(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, pkgUri))
          } catch (_: Throwable) {
            false
          }
        } catch (_: Throwable) {
          false
        }
      } else {
        true
      }
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("installApkAsync") { filePath: String ->
      val ctx = appContext.reactContext ?: return@AsyncFunction false
      try {
        val file = resolveVerifiedCachedApk(ctx, filePath) ?: return@AsyncFunction false
        val archiveInfo = getArchivePackageInfo(ctx.packageManager, file.absolutePath, withSignatures = false)
          ?: return@AsyncFunction false
        if (archiveInfo.packageName != ctx.packageName) {
          return@AsyncFunction false
        }
        val uri = FileProvider.getUriForFile(
          ctx,
          "${ctx.packageName}.ngaupdate.fileprovider",
          file
        )
        val intent = Intent(Intent.ACTION_VIEW).apply {
          setDataAndType(uri, "application/vnd.android.package-archive")
          addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        val activity = appContext.currentActivity
        if (activity != null) {
          activity.startActivity(intent)
        } else {
          intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          ctx.startActivity(intent)
        }
        true
      } catch (_: Throwable) {
        false
      }
    }.runOnQueue(Queues.MAIN)
  }
}
