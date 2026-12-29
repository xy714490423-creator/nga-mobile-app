import { Ionicons } from '@expo/vector-icons';
import { Stack, useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  Dimensions,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import type {
  AndroidWebViewProps,
  ShouldStartLoadRequest,
} from 'react-native-webview/lib/WebViewTypes';

import { CatgirlBackdrop } from '@/components/CatgirlBackdrop';
import { useApp } from '@/context/AppContext';
import { ngaAlert } from '@/services/ngaDialog';
import { parseCookieString } from '@/services/ngaJson';
import { clearWebViewCookiesNative } from '../../modules/nga-native-tools';

interface WebViewHandle {
  injectJavaScript: (script: string) => void;
  reload: () => void;
  goBack: () => void;
}

const NativeWebView = WebView as unknown as React.ComponentType<
  AndroidWebViewProps & { ref?: React.Ref<WebViewHandle | null> }
>;

type LoginEndpointKey = 'password' | 'sms' | 'qr' | 'mirror';

const LOGIN_ENDPOINTS: { key: LoginEndpointKey; label: string; url: string }[] = [
  {
    key: 'password',
    label: '密码登录',
    url: 'https://bbs.nga.cn/nuke.php?__lib=login&__act=account&login',
  },
  {
    key: 'sms',
    label: '短信登录',
    url: 'https://bbs.nga.cn/nuke.php?__lib=login&__act=account&smslogin',
  },
  {
    key: 'qr',
    label: '扫码登录',
    url: 'https://bbs.nga.cn/nuke.php?__lib=login&__act=account&qrlogin',
  },
  {
    key: 'mirror',
    label: '备用线路',
    url: 'https://ngabbs.com/nuke.php?__lib=login&__act=account&login',
  },
];

// Include lowercase "android" token so NGA account_copy.html detects Android WebView
// without "; wv)" restriction from Tencent Captcha / OAuth pages.
const ANDROID_MOBILE_UA =
  'Mozilla/5.0 (Linux; Android 14; android Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Mobile Safari/537.36';

function isTrustedNgaAuthHost(hostname: string): boolean {
  const host = (hostname || '').toLowerCase().replace(/\.$/, '');
  return (
    host === 'nga.cn' ||
    host.endsWith('.nga.cn') ||
    host === 'ngabbs.com' ||
    host.endsWith('.ngabbs.com') ||
    host === '178.com' ||
    host.endsWith('.178.com')
  );
}

function isTrustedNgaHttpsUrl(rawUrl?: string): boolean {
  if (!rawUrl) return false;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    return isTrustedNgaAuthHost(parsed.hostname);
  } catch {
    return false;
  }
}

const SAFE_LOGIN_AUX_SUFFIXES = [
  'qq.com',
  'gtimg.com',
  'gtimg.cn',
  'geetest.com',
  'qcloud.com',
  'myqcloud.com',
  'alicdn.com',
  'sina.com.cn',
  'weibo.com',
  'weibo.cn',
  'appleid.apple.com',
];

function isAllowedLoginNavigationUrl(rawUrl?: string): boolean {
  if (!rawUrl) return false;
  if (rawUrl === 'about:blank') return true;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
    if (isTrustedNgaAuthHost(host)) return true;
    return SAFE_LOGIN_AUX_SUFFIXES.some(
      (suffix) => host === suffix || host.endsWith(`.${suffix}`)
    );
  } catch {
    return false;
  }
}

const INJECTED_LOGIN_HOOK = `
(function() {
  function isNgaDomain(host) {
    host = String(host || '').toLowerCase().replace(/\\.$/, '');
    return (
      host === 'nga.cn' || host.endsWith('.nga.cn') ||
      host === 'ngabbs.com' || host.endsWith('.ngabbs.com') ||
      host === '178.com' || host.endsWith('.178.com')
    );
  }

  if (window.location.protocol !== 'https:' || !isNgaDomain(window.location.hostname)) {
    return true;
  }

  try {
    var iff = document.getElementById('iff');
    if (iff) {
      iff.style.width = '100%';
      iff.style.minHeight = '520px';
      iff.style.height = '100%';
      document.documentElement.style.height = '100%';
      document.body.style.height = '100%';
      document.body.style.width = '100%';
      document.body.style.margin = '0';
      document.body.style.background = '#ffffff';
    }
  } catch (e) {}

  if (window.__ngaHookInstalled) return true;
  window.__ngaHookInstalled = true;

  var timer = null;
  var emitted = false;

  function stopPolling() {
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
  }

  function emit(uid, cid) {
    if (emitted) return;
    if (window.location.protocol !== 'https:' || !isNgaDomain(window.location.hostname)) return;
    var u = String(uid || '').trim();
    var c = String(cid || '').trim();
    if (!u || !c) return;
    emitted = true;
    stopPolling();
    try {
      window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify({
        type: 'NGA_LOGIN_SUCCESS',
        uid: u,
        cid: c
      }));
    } catch (e) {}
  }

  function checkCookie() {
    try {
      if (window.location.protocol !== 'https:' || !isNgaDomain(window.location.hostname)) {
        stopPolling();
        return false;
      }
      var c = document.cookie || '';
      var uidM = c.match(/(?:^|;\\s*)ngaPassportUid=([^;]+)/);
      var cidM = c.match(/(?:^|;\\s*)ngaPassportCid=([^;]+)/);
      if (uidM && cidM && uidM[1] && cidM[1]) {
        emit(decodeURIComponent(uidM[1]), decodeURIComponent(cidM[1]));
        return true;
      }
    } catch (e) {}
    return false;
  }

  function hookApi() {
    try {
      if (window.__API && window.__API.get && !window.__API.__rnHooked) {
        var origGet = window.__API.get;
        window.__API.__rnHooked = true;
        window.__API.get = function(name, arg) {
          if (name === 'loginSuccess' && arg) {
            try {
              var parsed = typeof arg === 'string' ? JSON.parse(arg) : arg;
              if (parsed && parsed.uid && parsed.token) {
                emit(parsed.uid, parsed.token);
              }
            } catch (err) {}
          }
          return origGet.apply(this, arguments);
        };
      }
    } catch (e) {}
  }

  try {
    var origSubmit = HTMLFormElement.prototype.submit;
    HTMLFormElement.prototype.submit = function() {
      try {
        if (this.action && this.action.indexOf('login_set_cookie_quick') !== -1) {
          var u = this.querySelector('input[name="uid"]');
          var c = this.querySelector('input[name="cid"]');
          if (u && c && u.value && c.value) {
            emit(u.value, c.value);
          }
        }
      } catch (e) {}
      return origSubmit.apply(this, arguments);
    };
  } catch (e) {}

  hookApi();
  if (!checkCookie()) {
    timer = setInterval(function() {
      if (emitted || window.location.protocol !== 'https:' || !isNgaDomain(window.location.hostname)) {
        stopPolling();
        return;
      }
      hookApi();
      if (checkCookie()) {
        stopPolling();
      }
    }, 800);
  }
})();
true;
`;

const INJECTED_COOKIE_CHECK_SCRIPT = `
(function() {
  try {
    var host = String(window.location.hostname || '').toLowerCase().replace(/\\.$/, '');
    var isNga =
      host === 'nga.cn' || host.endsWith('.nga.cn') ||
      host === 'ngabbs.com' || host.endsWith('.ngabbs.com') ||
      host === '178.com' || host.endsWith('.178.com');
    if (window.location.protocol !== 'https:' || !isNga) return true;
    window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify({
      type: 'NGA_COOKIE_CHECK',
      cookie: document.cookie || ''
    }));
  } catch (e) {}
  return true;
})();
true;
`;

export default function LoginScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { palette, loginWithCredentials } = useApp();
  const webViewRef = useRef<WebViewHandle | null>(null);

  const win = Dimensions.get('window');
  const [webSize, setWebSize] = useState({
    width: Math.floor(win.width),
    height: Math.max(420, Math.floor(win.height - 200)),
  });

  const [mode, setMode] = useState<'webview' | 'cookie'>(
    Platform.OS === 'web' ? 'cookie' : 'webview'
  );
  const [endpointKey, setEndpointKey] = useState<LoginEndpointKey>('password');
  const [cookieInput, setCookieInput] = useState('');
  const [uidInput, setUidInput] = useState('');
  const [cidInput, setCidInput] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [cookiesReady, setCookiesReady] = useState(Platform.OS === 'web');
  const [webInstanceKey, setWebInstanceKey] = useState(0);
  const [webLoading, setWebLoading] = useState(true);
  const [loadProgress, setLoadProgress] = useState(0);
  const [webError, setWebError] = useState<string | null>(null);
  const [canGoBack, setCanGoBack] = useState(false);

  const handledRef = useRef(false);
  const verifyingRef = useRef(false);
  const mountedRef = useRef(true);
  const canGoBackRef = useRef(false);
  const renderCrashTimestampsRef = useRef<number[]>([]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Clear residual WebView cookies on entry (logout / switch-account) BEFORE mounting WebView
  // so old cookies never trigger an 800ms auto-relogin to the previous account.
  useEffect(() => {
    if (Platform.OS === 'web') return;
    let active = true;
    clearWebViewCookiesNative()
      .catch(() => undefined)
      .finally(() => {
        if (active && mountedRef.current) {
          setCookiesReady(true);
        }
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (mode === 'webview' && !webError && canGoBackRef.current && webViewRef.current) {
        webViewRef.current.goBack();
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [mode, webError]);

  const currentUrl =
    LOGIN_ENDPOINTS.find((e) => e.key === endpointKey)?.url || LOGIN_ENDPOINTS[0].url;

  const switchMode = useCallback((nextMode: 'webview' | 'cookie') => {
    handledRef.current = false;
    canGoBackRef.current = false;
    setCanGoBack(false);
    setMode(nextMode);
  }, []);

  const selectEndpoint = useCallback((nextKey: LoginEndpointKey) => {
    handledRef.current = false;
    renderCrashTimestampsRef.current = [];
    canGoBackRef.current = false;
    setCanGoBack(false);
    setWebError(null);
    setWebLoading(true);
    setLoadProgress(0);
    setEndpointKey(nextKey);
  }, []);

  const completeLogin = useCallback(
    async (uid: string, cid: string, extraCookie?: string) => {
      if (verifyingRef.current) return;
      verifyingRef.current = true;
      if (mountedRef.current) setVerifying(true);
      try {
        const profile = await loginWithCredentials(uid, cid, extraCookie);
        if (!mountedRef.current) return;
        let navigatedBack = false;
        const goBackOnce = () => {
          if (navigatedBack) return;
          navigatedBack = true;
          if (mountedRef.current) {
            router.back();
          }
        };
        ngaAlert(
          '登录成功',
          `欢迎回来，${profile?.username || `UID ${uid}`}！`,
          [
            {
              text: '确定',
              onPress: goBackOnce,
            },
          ],
          {
            cancelable: false,
            onDismiss: goBackOnce,
          }
        );
      } catch (err) {
        handledRef.current = false;
        if (!mountedRef.current) return;
        ngaAlert(
          '登录验证失败',
          err instanceof Error
            ? err.message
            : '未能通过 NGA 登录状态校验，请检查 Cookie 或重新登录。'
        );
      } finally {
        verifyingRef.current = false;
        if (mountedRef.current) {
          setVerifying(false);
        }
      }
    },
    [loginWithCredentials, router]
  );

  const handleShouldStartLoad = useCallback((request: ShouldStartLoadRequest) => {
    return isAllowedLoginNavigationUrl(request?.url);
  }, []);

  const handleWebViewMessage = useCallback(
    (event: WebViewMessageEvent) => {
      // Strictly reject messages from non-HTTPS or non-NGA origins
      if (!isTrustedNgaHttpsUrl(event.nativeEvent.url)) {
        return;
      }
      try {
        const payload = JSON.parse(event.nativeEvent.data);
        if (payload?.type === 'NGA_LOGIN_SUCCESS') {
          const uid = typeof payload.uid === 'string' ? payload.uid.trim() : String(payload.uid || '').trim();
          const cid = typeof payload.cid === 'string' ? payload.cid.trim() : String(payload.cid || '').trim();
          if (!uid || !cid) return;
          if (handledRef.current || verifyingRef.current) return;
          handledRef.current = true;
          completeLogin(uid, cid);
        } else if (payload?.type === 'NGA_COOKIE_CHECK') {
          if (handledRef.current || verifyingRef.current) return;
          const parsed = parseCookieString(
            typeof payload.cookie === 'string' ? payload.cookie : ''
          );
          if (parsed) {
            handledRef.current = true;
            completeLogin(parsed.uid, parsed.cid, parsed.extraCookie);
          } else {
            ngaAlert(
              '未检测到登录凭证',
              '请先在网页内完成登录操作；如果页面一直打不开，可切换“备用线路”或改用“Cookie / UID+CID 导入”。'
            );
          }
        }
      } catch {
        // ignore non-JSON WebView messages
      }
    },
    [completeLogin]
  );

  const handleRenderProcessGone = useCallback(() => {
    if (!mountedRef.current) return;
    const now = Date.now();
    renderCrashTimestampsRef.current = renderCrashTimestampsRef.current.filter(
      (ts) => now - ts < 10_000
    );
    renderCrashTimestampsRef.current.push(now);

    handledRef.current = false;
    canGoBackRef.current = false;
    setCanGoBack(false);

    if (renderCrashTimestampsRef.current.length > 3) {
      setWebLoading(false);
      setWebError('网页渲染进程多次异常退出，请刷新重试或改用 Cookie / UID+CID 导入');
      return;
    }

    setWebError(null);
    setWebLoading(true);
    setLoadProgress(0);
    setWebInstanceKey((k) => k + 1);
  }, []);

  const handleManualImport = () => {
    if (cookieInput.trim()) {
      const parsed = parseCookieString(cookieInput);
      if (!parsed) {
        ngaAlert(
          'Cookie 格式不完整',
          '未能识别到 ngaPassportUid 和 ngaPassportCid，请粘贴完整 Cookie 或在下方分别填写 UID 与 CID。'
        );
        return;
      }
      completeLogin(parsed.uid, parsed.cid, parsed.extraCookie);
      return;
    }

    if (!uidInput.trim() || !cidInput.trim()) {
      ngaAlert('请填写凭证', '请粘贴完整 Cookie，或者分别输入 ngaPassportUid 和 ngaPassportCid。');
      return;
    }
    completeLogin(uidInput.trim(), cidInput.trim());
  };

  return (
    <View style={[styles.container, { backgroundColor: 'transparent' }]}>
      <CatgirlBackdrop />
      <Stack.Screen options={{ title: '登录 NGA 账号' }} />

      {/* Mode Switch */}
      <View
        style={[
          styles.modeBar,
          { backgroundColor: palette.surface, borderBottomColor: palette.border },
        ]}
      >
        {Platform.OS !== 'web' ? (
          <Pressable
            onPress={() => switchMode('webview')}
            style={[
              styles.modeBtn,
              {
                backgroundColor: mode === 'webview' ? palette.accent : palette.surfaceAlt,
              },
            ]}
          >
            <Text
              style={[
                styles.modeText,
                { color: mode === 'webview' ? palette.accentText : palette.textSecondary },
              ]}
            >
              网页登录 (推荐)
            </Text>
          </Pressable>
        ) : null}
        <Pressable
          onPress={() => switchMode('cookie')}
          style={[
            styles.modeBtn,
            {
              backgroundColor: mode === 'cookie' ? palette.accent : palette.surfaceAlt,
            },
          ]}
        >
          <Text
            style={[
              styles.modeText,
              { color: mode === 'cookie' ? palette.accentText : palette.textSecondary },
            ]}
          >
            Cookie / UID+CID 导入
          </Text>
        </Pressable>
      </View>

      {verifying ? (
        <View style={[styles.verifyingBanner, { backgroundColor: palette.accentSoft }]}>
          <ActivityIndicator size="small" color={palette.accent} />
          <Text style={[styles.verifyingText, { color: palette.accent }]}>
            正在验证 NGA 登录凭证…
          </Text>
        </View>
      ) : null}

      {mode === 'webview' && Platform.OS !== 'web' ? (
        <View style={[styles.webWrap, { paddingBottom: Math.max(0, insets.bottom) }]}>
          {/* Endpoint & Refresh Toolbar */}
          <View
            style={[
              styles.webToolbar,
              { backgroundColor: palette.surfaceAlt, borderBottomColor: palette.border },
            ]}
          >
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.endpointRow}
            >
              {LOGIN_ENDPOINTS.map((ep) => {
                const active = ep.key === endpointKey;
                return (
                  <Pressable
                    key={ep.key}
                    onPress={() => selectEndpoint(ep.key)}
                    style={[
                      styles.epChip,
                      {
                        backgroundColor: active ? palette.accent : palette.card,
                        borderColor: active ? palette.accent : palette.border,
                      },
                    ]}
                  >
                    <Text
                      style={{
                        fontSize: 12,
                        fontWeight: '600',
                        color: active ? palette.accentText : palette.textSecondary,
                      }}
                    >
                      {ep.label}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            {canGoBack ? (
              <Pressable
                onPress={() => webViewRef.current?.goBack()}
                style={[
                  styles.iconActionBtn,
                  { borderColor: palette.border, backgroundColor: palette.card },
                ]}
                hitSlop={6}
              >
                <Ionicons name="chevron-back" size={16} color={palette.text} />
              </Pressable>
            ) : null}

            <Pressable
              onPress={() => {
                handledRef.current = false;
                setWebError(null);
                setWebLoading(true);
                setLoadProgress(0);
                webViewRef.current?.reload();
              }}
              style={[
                styles.iconActionBtn,
                { borderColor: palette.border, backgroundColor: palette.card },
              ]}
              hitSlop={6}
            >
              <Ionicons name="refresh" size={16} color={palette.text} />
            </Pressable>

            <Pressable
              disabled={!cookiesReady || verifying}
              onPress={() => {
                webViewRef.current?.injectJavaScript(INJECTED_COOKIE_CHECK_SCRIPT);
              }}
              style={[
                styles.extractBtn,
                { backgroundColor: palette.accent, opacity: !cookiesReady || verifying ? 0.6 : 1 },
              ]}
            >
              <Text style={{ color: palette.accentText, fontSize: 12, fontWeight: '700' }}>
                提取凭证
              </Text>
            </Pressable>
          </View>

          {webLoading || !cookiesReady ? (
            <View style={[styles.webLoader, { backgroundColor: palette.surface }]}>
              <ActivityIndicator size="small" color={palette.accent} />
              <Text style={{ color: palette.textMuted, fontSize: 12 }}>
                {cookiesReady
                  ? `正在打开 NGA 通行证 (${Math.round(loadProgress * 100)}%)…`
                  : '正在清理旧登录会话…'}
              </Text>
            </View>
          ) : null}

          <View
            style={styles.webStage}
            onLayout={(e) => {
              const { width, height } = e.nativeEvent.layout;
              if (width > 0 && height > 0) {
                setWebSize({ width: Math.floor(width), height: Math.floor(height) });
              }
            }}
          >
            {!cookiesReady ? (
              <View style={styles.webErrorBox}>
                <ActivityIndicator size="large" color={palette.accent} />
              </View>
            ) : webError ? (
              <View style={styles.webErrorBox}>
                <Ionicons name="cloud-offline-outline" size={36} color={palette.danger} />
                <Text style={[styles.webErrorTitle, { color: palette.text }]}>
                  登录页加载失败
                </Text>
                <Text style={[styles.webErrorDesc, { color: palette.textSecondary }]}>
                  {webError}
                </Text>
                <View style={styles.webErrorActions}>
                  <Pressable
                    onPress={() => {
                      handledRef.current = false;
                      renderCrashTimestampsRef.current = [];
                      setWebError(null);
                      setWebLoading(true);
                      setLoadProgress(0);
                      setWebInstanceKey((k) => k + 1);
                    }}
                    style={[styles.retryBtn, { backgroundColor: palette.accent }]}
                  >
                    <Text style={{ color: palette.accentText, fontWeight: '700', fontSize: 13 }}>
                      刷新重试
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => selectEndpoint('mirror')}
                    style={[styles.retryBtn, { backgroundColor: palette.surfaceAlt }]}
                  >
                    <Text style={{ color: palette.text, fontWeight: '600', fontSize: 13 }}>
                      切换 ngabbs 线路
                    </Text>
                  </Pressable>
                </View>
                <Pressable
                  onPress={() => switchMode('cookie')}
                  style={[styles.retryBtn, { backgroundColor: palette.card, borderWidth: 1, borderColor: palette.border }]}
                >
                  <Text style={{ color: palette.link, fontWeight: '600', fontSize: 13 }}>
                    改用 Cookie / UID+CID 导入
                  </Text>
                </Pressable>
              </View>
            ) : (
              <NativeWebView
                key={`${endpointKey}_${webInstanceKey}`}
                ref={webViewRef}
                source={{ uri: currentUrl }}
                userAgent={ANDROID_MOBILE_UA}
                javaScriptEnabled
                domStorageEnabled
                thirdPartyCookiesEnabled={true}
                mixedContentMode="never"
                originWhitelist={['*']}
                allowFileAccess={false}
                allowFileAccessFromFileURLs={false}
                allowUniversalAccessFromFileURLs={false}
                javaScriptCanOpenWindowsAutomatically={false}
                setSupportMultipleWindows={false}
                onShouldStartLoadWithRequest={handleShouldStartLoad}
                onNavigationStateChange={(navState) => {
                  const nextBack = Boolean(navState.canGoBack);
                  canGoBackRef.current = nextBack;
                  setCanGoBack(nextBack);
                }}
                onRenderProcessGone={handleRenderProcessGone}
                injectedJavaScript={INJECTED_LOGIN_HOOK}
                onMessage={handleWebViewMessage}
                onLoadProgress={(e) => setLoadProgress(e.nativeEvent.progress)}
                onLoadStart={() => {
                  setWebLoading(true);
                  setWebError(null);
                }}
                onLoadEnd={() => {
                  setWebLoading(false);
                  setLoadProgress(1);
                  webViewRef.current?.injectJavaScript(INJECTED_LOGIN_HOOK);
                }}
                onError={(e) => {
                  setWebLoading(false);
                  setWebError(
                    e.nativeEvent.description || '网络连接失败，请检查网络或切换备用线路'
                  );
                }}
                onHttpError={(e) => {
                  if (e.nativeEvent.statusCode >= 400) {
                    setWebLoading(false);
                    setWebError(
                      `服务器返回 HTTP ${e.nativeEvent.statusCode}，请切换备用线路或重试`
                    );
                  }
                }}
                containerStyle={{
                  width: webSize.width,
                  height: webSize.height,
                  backgroundColor: '#ffffff',
                }}
                style={{
                  width: webSize.width,
                  height: webSize.height,
                  backgroundColor: '#ffffff',
                }}
              />
            )}
          </View>
        </View>
      ) : (
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <ScrollView
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            contentContainerStyle={[
              styles.cookieContainer,
              { paddingBottom: 24 + Math.max(0, insets.bottom) },
            ]}
          >
          <View
            style={[
              styles.card,
              { backgroundColor: palette.card, borderColor: palette.border },
            ]}
          >
            <Text style={[styles.cardTitle, { color: palette.text }]}>
              方式一：粘贴完整 Cookie（100% 稳定可用）
            </Text>
            <Text style={[styles.cardDesc, { color: palette.textSecondary }]}>
              如果在系统浏览器（手机 Via/Chrome/电脑浏览器）登录 NGA，可复制包含 ngaPassportUid 与 ngaPassportCid 的 Cookie 粘贴到此处。
            </Text>
            <Pressable
              onPress={() =>
                WebBrowser.openBrowserAsync(
                  'https://bbs.nga.cn/nuke.php?__lib=login&__act=account&login'
                ).catch(() => undefined)
              }
              style={[
                styles.browserOpenBtn,
                { backgroundColor: palette.surfaceAlt, borderColor: palette.border },
              ]}
            >
              <Ionicons name="open-outline" size={16} color={palette.link} />
              <Text style={{ color: palette.link, fontSize: 13, fontWeight: '600' }}>
                在系统浏览器打开 NGA 登录页
              </Text>
            </Pressable>
            <TextInput
              value={cookieInput}
              onChangeText={setCookieInput}
              placeholder="例如: ngaPassportUid=123456; ngaPassportCid=X8a..."
              placeholderTextColor={palette.textMuted}
              multiline
              numberOfLines={4}
              style={[
                styles.textarea,
                {
                  color: palette.text,
                  borderColor: palette.border,
                  backgroundColor: palette.background,
                },
              ]}
            />
          </View>

          <View
            style={[
              styles.card,
              { backgroundColor: palette.card, borderColor: palette.border },
            ]}
          >
            <Text style={[styles.cardTitle, { color: palette.text }]}>
              方式二：分别填写 UID 与 CID
            </Text>
            <TextInput
              value={uidInput}
              onChangeText={setUidInput}
              placeholder="ngaPassportUid（纯数字 UID）"
              placeholderTextColor={palette.textMuted}
              keyboardType="number-pad"
              style={[
                styles.input,
                {
                  color: palette.text,
                  borderColor: palette.border,
                  backgroundColor: palette.background,
                },
              ]}
            />
            <TextInput
              value={cidInput}
              onChangeText={setCidInput}
              placeholder="ngaPassportCid（登录 Token）"
              placeholderTextColor={palette.textMuted}
              autoCapitalize="none"
              style={[
                styles.input,
                {
                  color: palette.text,
                  borderColor: palette.border,
                  backgroundColor: palette.background,
                },
              ]}
            />
          </View>

          <Pressable
            disabled={verifying}
            onPress={handleManualImport}
            style={[
              styles.submitBtn,
              { backgroundColor: palette.accent, opacity: verifying ? 0.6 : 1 },
            ]}
          >
            <Ionicons name="checkmark-circle-outline" size={18} color={palette.accentText} />
            <Text style={[styles.submitText, { color: palette.accentText }]}>
              验证并登录
            </Text>
          </Pressable>
        </ScrollView>
        </KeyboardAvoidingView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  modeBar: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  modeBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 10,
    alignItems: 'center',
  },
  modeText: {
    fontSize: 13,
    fontWeight: '700',
  },
  verifyingBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 10,
  },
  verifyingText: {
    fontSize: 13,
    fontWeight: '700',
  },
  webWrap: { flex: 1 },
  webToolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderBottomWidth: 1,
  },
  endpointRow: {
    gap: 6,
    paddingRight: 4,
  },
  epChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
    borderWidth: 1,
  },
  iconActionBtn: {
    padding: 6,
    borderRadius: 8,
    borderWidth: 1,
  },
  extractBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  webLoader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 8,
  },
  webStage: {
    flex: 1,
    width: '100%',
    backgroundColor: '#ffffff',
  },
  webErrorBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    gap: 10,
  },
  webErrorTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  webErrorDesc: {
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 19,
  },
  webErrorActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 6,
  },
  retryBtn: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 10,
  },
  cookieContainer: {
    padding: 14,
    gap: 14,
  },
  card: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 14,
    gap: 10,
  },
  cardTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  cardDesc: {
    fontSize: 12,
    lineHeight: 18,
  },
  browserOpenBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    borderRadius: 8,
    borderWidth: 1,
  },
  textarea: {
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
    fontSize: 13,
    minHeight: 90,
    textAlignVertical: 'top',
  },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  submitBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 13,
    borderRadius: 12,
  },
  submitText: {
    fontSize: 15,
    fontWeight: '700',
  },
});
