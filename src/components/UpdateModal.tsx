import { Ionicons } from '@expo/vector-icons';
import Constants from 'expo-constants';
import * as WebBrowser from 'expo-web-browser';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import {
  canRequestPackageInstalls,
  cancelApkDownloadNative,
  deleteCachedApkNative,
  downloadApkNative,
  exportApkToPublicDownloadsNative,
  installApkNative,
  isNativeToolsAvailable,
  openUnknownSourcesSettings,
  subscribeApkDownloadProgress,
  verifyApkArchiveNative,
  type ApkDownloadProgress,
} from '../../modules/nga-native-tools';
import { getTextOutlineStyle } from '../constants/ngaTheme';
import { ANDROID_SAFE_TEXT_PROPS } from '../constants/textSafety';
import { useApp } from '../context/AppContext';
import { ngaStorage } from '../services/storage';
import {
  buildAcceleratedUrl,
  checkForAppUpdate,
  formatBytes,
  isValidHttpsUrl,
  isValidSha256,
  normalizeMirrorPrefix,
  UPDATE_DOWNLOAD_ROUTES,
  type UpdateCheckResult,
  type UpdateRouteId,
} from '../services/updater';
import { GlassSurface } from './GlassSurface';

interface UpdateModalProps {
  visible: boolean;
  onClose: () => void;
  onChecked?: (result: UpdateCheckResult) => void;
}

interface InlineNotice {
  tone: 'info' | 'success' | 'warning' | 'danger';
  title: string;
  message: string;
}

export function getLocalAppVersionInfo(): { version: string; versionCode: number } {
  const version = String(Constants.expoConfig?.version || '1.5.0');
  const versionCode = Number(Constants.expoConfig?.android?.versionCode || 29) || 29;
  return { version, versionCode };
}

export function UpdateModal({ visible, onClose, onChecked }: UpdateModalProps) {
  const { palette } = useApp();
  const textOutline = getTextOutlineStyle(palette, 'normal');
  const subtleOutline = getTextOutlineStyle(palette, 'subtle');
  const { version: currentVersion, versionCode: currentVersionCode } = getLocalAppVersionInfo();

  const [checking, setChecking] = useState(false);
  const [checkResult, setCheckResult] = useState<UpdateCheckResult | null>(null);
  const [checkError, setCheckError] = useState<string | null>(null);

  const [selectedRoute, setSelectedRoute] = useState<UpdateRouteId>('ghproxy_org');
  const [routesExpanded, setRoutesExpanded] = useState(false);
  const [customMirror, setCustomMirror] = useState('');
  const [downloading, setDownloading] = useState(false);
  const [progress, setProgress] = useState<ApkDownloadProgress | null>(null);
  const [downloadedPath, setDownloadedPath] = useState<string | null>(null);
  const [verifiedSha, setVerifiedSha] = useState(false);
  const [signatureMismatch, setSignatureMismatch] = useState(false);
  const [exportingApk, setExportingApk] = useState(false);
  const [exportedDisplayPath, setExportedDisplayPath] = useState<string | null>(null);
  const [needsUnknownSourcesPerm, setNeedsUnknownSourcesPerm] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [inlineNotice, setInlineNotice] = useState<InlineNotice | null>(null);

  const onCheckedRef = useRef(onChecked);
  onCheckedRef.current = onChecked;
  const wasVisibleRef = useRef(false);
  const mountedRef = useRef(true);
  const checkReqIdRef = useRef(0);
  const downloadingRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (downloadingRef.current) {
        cancelApkDownloadNative().catch(() => undefined);
      }
    };
  }, []);

  const resetDownloadArtifacts = useCallback(() => {
    setDownloadedPath(null);
    setVerifiedSha(false);
    setSignatureMismatch(false);
    setExportedDisplayPath(null);
    setNeedsUnknownSourcesPerm(false);
    setDownloadError(null);
    setProgress(null);
  }, []);

  const runCheck = useCallback(
    async (mirrorOverride?: string) => {
      const reqId = ++checkReqIdRef.current;
      setChecking(true);
      setCheckError(null);
      setInlineNotice(null);
      resetDownloadArtifacts();
      try {
        const savedMirror =
          mirrorOverride !== undefined
            ? mirrorOverride
            : await ngaStorage.loadCustomUpdateMirror();
        if (!mountedRef.current || reqId !== checkReqIdRef.current) return;
        if (mirrorOverride === undefined) {
          setCustomMirror(savedMirror);
        }
        const res = await checkForAppUpdate({
          currentVersion,
          currentVersionCode,
          customMirror: savedMirror,
        });
        if (!mountedRef.current || reqId !== checkReqIdRef.current) return;
        setCheckResult(res);
        onCheckedRef.current?.(res);
      } catch (err) {
        if (!mountedRef.current || reqId !== checkReqIdRef.current) return;
        setCheckError(err instanceof Error ? err.message : '检查更新失败');
      } finally {
        if (mountedRef.current && reqId === checkReqIdRef.current) {
          setChecking(false);
        }
      }
    },
    [currentVersion, currentVersionCode, resetDownloadArtifacts]
  );

  useEffect(() => {
    const opening = visible && !wasVisibleRef.current;
    wasVisibleRef.current = visible;
    if (!opening) return;
    resetDownloadArtifacts();
    setInlineNotice(null);
    runCheck();
  }, [visible, resetDownloadArtifacts, runCheck]);

  useEffect(() => {
    if (!downloading) return;
    return subscribeApkDownloadProgress((p) => {
      if (mountedRef.current) {
        setProgress(p);
      }
    });
  }, [downloading]);

  const handleSaveCustomMirror = async () => {
    const raw = customMirror.trim();
    if (!raw) {
      await ngaStorage.saveCustomUpdateMirror('');
      if (!mountedRef.current) return;
      setCustomMirror('');
      setInlineNotice({
        tone: 'info',
        title: '已清空自定义镜像',
        message: '已恢复使用内置国内加速节点。',
      });
      return;
    }

    const normalized = normalizeMirrorPrefix(raw);
    if (!normalized) {
      setInlineNotice({
        tone: 'danger',
        title: '自定义镜像地址无效',
        message: '仅支持有效的 https:// 加速前缀（禁止 http:// 或本地地址）。',
      });
      return;
    }

    await ngaStorage.saveCustomUpdateMirror(normalized);
    if (!mountedRef.current) return;
    setCustomMirror(normalized);
    setSelectedRoute('custom');
    setInlineNotice({
      tone: 'success',
      title: '自定义镜像已保存',
      message: `当前前缀：${normalized}`,
    });
  };

  const triggerInstall = async (filePath: string) => {
    setDownloadError(null);
    const allowed = await canRequestPackageInstalls();
    if (!mountedRef.current) return;
    if (!allowed) {
      setNeedsUnknownSourcesPerm(true);
      setInlineNotice({
        tone: 'warning',
        title: '需要开启「安装未知应用」权限',
        message:
          '安装包已通过 SHA-256 与签名校验！请先点击下方按钮前往系统设置允许「NGA玩家社区」安装未知应用，返回后再点「立即安装新版本」。',
      });
      return;
    }

    setNeedsUnknownSourcesPerm(false);
    const ok = await installApkNative(filePath);
    if (!mountedRef.current) return;
    if (!ok) {
      setDownloadError('拉起系统安装器失败，可点击下方「浏览器下载」手动安装。');
    }
  };

  const handleExportToDownloads = async () => {
    if (!downloadedPath || !checkResult?.latest || exportingApk) return;
    setExportingApk(true);
    setDownloadError(null);
    try {
      const res = await exportApkToPublicDownloadsNative(
        downloadedPath,
        checkResult.latest.apkName
      );
      if (!mountedRef.current) return;
      if (res.ok) {
        setExportedDisplayPath(res.displayPath || `Download/${checkResult.latest.apkName}`);
        setInlineNotice({
          tone: 'success',
          title: '安装包已保存到手机下载目录',
          message: `路径：${res.displayPath || `Download/${checkResult.latest.apkName}`}。请先卸载当前旧版应用，再在手机「文件管理 -> Download」中点击该安装包完成全新安装。`,
        });
      } else {
        setDownloadError(
          res.error || '保存到手机下载目录失败，请使用下方「浏览器下载」直接保存安装包。'
        );
      }
    } finally {
      if (mountedRef.current) {
        setExportingApk(false);
      }
    }
  };

  const handleDownloadAndInstall = async () => {
    if (downloadingRef.current || !checkResult?.latest) return;

    const latest = checkResult.latest;
    setInlineNotice(null);
    setDownloadError(null);

    if (selectedRoute === 'custom') {
      const normalizedCustom = normalizeMirrorPrefix(customMirror);
      if (!normalizedCustom) {
        setRoutesExpanded(true);
        setDownloadError('请填写有效的 https:// 自定义镜像前缀，或切换其它内置加速线路。');
        return;
      }
    }

    const targetUrl = buildAcceleratedUrl(latest.githubUrl, selectedRoute, customMirror);
    if (!isValidHttpsUrl(targetUrl)) {
      setDownloadError('下载地址未通过 HTTPS 安全校验，已阻止访问。');
      return;
    }

    if (!isNativeToolsAvailable) {
      await WebBrowser.openBrowserAsync(targetUrl).catch(() => undefined);
      return;
    }

    // Enforce mandatory 64-char SHA-256 integrity hash before allowing in-app download/install
    if (!isValidSha256(latest.sha256)) {
      setDownloadError(
        '该版本清单缺少有效的 64 位 SHA-256 校验值，为保障安全已禁止应用内直装，请点击下方「浏览器下载」手动核验安装。'
      );
      return;
    }

    downloadingRef.current = true;
    setDownloading(true);
    resetDownloadArtifacts();
    setProgress({ received: 0, total: latest.apkSize || 0, percent: 0 });

    try {
      const res = await downloadApkNative(targetUrl, latest.apkName);
      if (!mountedRef.current) {
        deleteCachedApkNative(res.filePath).catch(() => undefined);
        return;
      }

      const expectedSha = latest.sha256!.trim().toUpperCase();
      if (res.sha256.trim().toUpperCase() !== expectedSha) {
        await deleteCachedApkNative(res.filePath).catch(() => undefined);
        if (!mountedRef.current) return;
        setDownloadError(
          '安装包 SHA-256 校验未通过（可能该加速节点缓存异常或文件被篡改），已自动删除坏包并拦截安装，请切换另一条线路重试。'
        );
        setRoutesExpanded(true);
        return;
      }

      const verify = await verifyApkArchiveNative(res.filePath);
      if (!mountedRef.current) {
        deleteCachedApkNative(res.filePath).catch(() => undefined);
        return;
      }

      if (!verify.ok) {
        await deleteCachedApkNative(res.filePath).catch(() => undefined);
        if (!mountedRef.current) return;
        setDownloadError(
          verify.error || '安装包完整性或包名校验未通过，已自动删除文件并拦截安装。'
        );
        setRoutesExpanded(true);
        return;
      }

      setVerifiedSha(true);
      setDownloadedPath(res.filePath);

      if (verify.signatureMatches === false) {
        setSignatureMismatch(true);
        return;
      }

      setSignatureMismatch(false);
      await triggerInstall(res.filePath);
    } catch (err) {
      if (!mountedRef.current) return;
      const msg = err instanceof Error ? err.message : '下载失败';
      if (msg.includes('DOWNLOAD_CANCELLED')) {
        setDownloadError('已取消下载');
      } else {
        setDownloadError(`当前线路下载失败（${msg}），建议切换下方加速线路重试`);
        setRoutesExpanded(true);
      }
    } finally {
      downloadingRef.current = false;
      if (mountedRef.current) {
        setDownloading(false);
      }
    }
  };

  const handleCancelDownload = () => {
    cancelApkDownloadNative().catch(() => undefined);
  };

  const handleOpenInBrowser = () => {
    if (!checkResult?.latest) return;
    const url = buildAcceleratedUrl(checkResult.latest.githubUrl, selectedRoute, customMirror);
    if (!isValidHttpsUrl(url)) {
      setDownloadError('浏览器下载地址未通过 HTTPS 安全校验，请检查自定义镜像设置。');
      return;
    }
    WebBrowser.openBrowserAsync(url).catch(() => undefined);
  };

  const pctValue =
    progress && progress.percent >= 0 ? Math.min(100, Math.round(progress.percent)) : null;

  const hasValidSha = Boolean(checkResult?.latest && isValidSha256(checkResult.latest.sha256));

  const getNoticeColors = (tone: InlineNotice['tone']) => {
    if (tone === 'success') {
      return { bg: palette.successSoft, border: palette.success, fg: palette.success, icon: 'checkmark-circle' as const };
    }
    if (tone === 'danger') {
      return { bg: palette.dangerSoft, border: palette.danger, fg: palette.danger, icon: 'alert-circle' as const };
    }
    if (tone === 'warning') {
      return { bg: palette.goldSoft, border: palette.gold, fg: palette.gold, icon: 'warning-outline' as const };
    }
    return { bg: palette.accentSoft, border: palette.accent, fg: palette.accent, icon: 'information-circle-outline' as const };
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={() => {
        if (!downloading) onClose();
      }}
    >
      <Pressable
        style={styles.backdrop}
        onPress={() => {
          if (!downloading) onClose();
        }}
      >
        <Pressable onPress={() => undefined} style={styles.dialogHost}>
          <GlassSurface
            variant="floating"
            borderRadius={24}
            contentStyle={[
              styles.dialogInner,
              {
                backgroundColor: palette.isDark
                  ? 'rgba(26, 23, 32, 0.94)'
                  : 'rgba(255, 252, 245, 0.95)',
              },
            ]}
          >
            {/* Header */}
            <View style={styles.headerRow}>
              <View style={styles.headerLeft}>
                <View style={[styles.iconBadge, { backgroundColor: palette.accentSoft }]}>
                  <Ionicons name="cloud-download-outline" size={18} color={palette.accent} />
                </View>
                <View>
                  <Text {...ANDROID_SAFE_TEXT_PROPS} style={[styles.title, textOutline, { color: palette.text }]}>
                    应用在线更新
                  </Text>
                  <Text {...ANDROID_SAFE_TEXT_PROPS} style={[styles.subtitle, subtleOutline, { color: palette.textMuted }]}>
                    当前版本 v{currentVersion} (Build {currentVersionCode})
                  </Text>
                </View>
              </View>
              <Pressable
                disabled={downloading}
                onPress={onClose}
                hitSlop={10}
                style={{ opacity: downloading ? 0.35 : 1 }}
              >
                <Ionicons name="close" size={21} color={palette.textSecondary} />
              </Pressable>
            </View>

            <ScrollView
              style={styles.scrollBody}
              contentContainerStyle={styles.scrollBodyContent}
              showsVerticalScrollIndicator
            >
              {/* Status Area */}
              {checking ? (
                <View style={styles.statusBox}>
                  <ActivityIndicator size="small" color={palette.accent} />
                  <Text {...ANDROID_SAFE_TEXT_PROPS} style={[styles.statusText, { color: palette.textSecondary }]}>
                    正在通过官方源与多线路安全检测最新版本…
                  </Text>
                </View>
              ) : checkError ? (
                <View
                  style={[
                    styles.infoCard,
                    { backgroundColor: palette.dangerSoft, borderColor: palette.danger },
                  ]}
                >
                  <Text {...ANDROID_SAFE_TEXT_PROPS} style={[styles.errorText, { color: palette.danger }]}>
                    {checkError}
                  </Text>
                  <Pressable
                    onPress={() => runCheck()}
                    style={[styles.smallBtn, { borderColor: palette.accent, backgroundColor: palette.card }]}
                  >
                    <Text style={{ color: palette.accent, fontWeight: '700', fontSize: 12.5 }}>
                      重新检测
                    </Text>
                  </Pressable>
                </View>
              ) : checkResult ? (
                <View
                  style={[
                    styles.infoCard,
                    {
                      backgroundColor: palette.surfaceAlt,
                      borderColor: checkResult.hasUpdate ? palette.accent : palette.glassBorder,
                    },
                  ]}
                >
                  <View style={styles.versionTopRow}>
                    <View
                      style={[
                        styles.statePill,
                        {
                          backgroundColor: checkResult.hasUpdate
                            ? palette.accent
                            : palette.successSoft,
                        },
                      ]}
                    >
                      <Text
                        {...ANDROID_SAFE_TEXT_PROPS}
                        style={[
                          styles.statePillText,
                          {
                            color: checkResult.hasUpdate
                              ? palette.accentText
                              : palette.success,
                          },
                        ]}
                      >
                        {checkResult.hasUpdate ? '发现新版本' : '已是最新版'}
                      </Text>
                    </View>
                    <Text {...ANDROID_SAFE_TEXT_PROPS} style={[styles.latestVer, textOutline, { color: palette.text }]}>
                      v{checkResult.latest.version}
                    </Text>
                    {checkResult.latest.apkSize ? (
                      <Text {...ANDROID_SAFE_TEXT_PROPS} style={[styles.sizeTag, { color: palette.textMuted }]}>
                        {formatBytes(checkResult.latest.apkSize)}
                      </Text>
                    ) : null}
                  </View>

                  <Text {...ANDROID_SAFE_TEXT_PROPS} style={[styles.sourceText, { color: palette.textMuted }]}>
                    检测来源：{checkResult.sourceLabel}
                    {hasValidSha ? ' · 强制 64 位 SHA-256 校验' : ' · 缺少 SHA-256（仅限浏览器下载）'}
                  </Text>

                  {checkResult.latest.notes ? (
                    <View style={[styles.notesBox, { borderTopColor: palette.divider }]}>
                      <Text {...ANDROID_SAFE_TEXT_PROPS} style={[styles.notesHeader, { color: palette.text }]}>
                        更新内容
                      </Text>
                      <Text {...ANDROID_SAFE_TEXT_PROPS} style={[styles.notesText, { color: palette.textSecondary }]}>
                        {checkResult.latest.notes}
                      </Text>
                    </View>
                  ) : null}
                </View>
              ) : null}

              {/* Collapsible Download Route Selector */}
              <View style={styles.sectionBlock}>
                <Pressable
                  disabled={downloading}
                  onPress={() => setRoutesExpanded((prev) => !prev)}
                  style={({ pressed }) => [
                    styles.routeSummaryBar,
                    {
                      backgroundColor: palette.surfaceAlt,
                      borderColor: routesExpanded ? palette.accent : palette.glassBorder,
                      opacity: pressed ? 0.78 : 1,
                    },
                  ]}
                >
                  <View style={styles.routeSummaryLeft}>
                    <Ionicons name="git-network-outline" size={15} color={palette.accent} />
                    <Text
                      {...ANDROID_SAFE_TEXT_PROPS}
                      numberOfLines={1}
                      style={[styles.routeSummaryText, { color: palette.text }]}
                    >
                      下载线路：
                      {UPDATE_DOWNLOAD_ROUTES.find((r) => r.id === selectedRoute)?.label || '国内加速 1'}
                    </Text>
                  </View>
                  <View style={styles.routeSummaryRight}>
                    <Text style={{ fontSize: 12, fontWeight: '700', color: palette.accent }}>
                      {routesExpanded ? '收起' : '切换线路'}
                    </Text>
                    <Ionicons
                      name={routesExpanded ? 'chevron-up' : 'chevron-down'}
                      size={14}
                      color={palette.accent}
                    />
                  </View>
                </Pressable>

                {routesExpanded ? (
                  <>
                    <View style={styles.routeGrid}>
                      {UPDATE_DOWNLOAD_ROUTES.map((route) => {
                        const active = selectedRoute === route.id;
                        return (
                          <Pressable
                            key={route.id}
                            disabled={downloading}
                            onPress={() => {
                              setSelectedRoute(route.id);
                              if (route.id !== 'custom') {
                                setRoutesExpanded(false);
                              }
                            }}
                            style={[
                              styles.routeChip,
                              {
                                backgroundColor: active ? palette.accentSoft : palette.surfaceAlt,
                                borderColor: active ? palette.accent : palette.glassBorder,
                              },
                            ]}
                          >
                            <Text
                              {...ANDROID_SAFE_TEXT_PROPS}
                              style={[
                                styles.routeTitle,
                                { color: active ? palette.accent : palette.text },
                              ]}
                            >
                              {route.label}
                            </Text>
                            <Text
                              {...ANDROID_SAFE_TEXT_PROPS}
                              style={[styles.routeHint, { color: palette.textMuted }]}
                              numberOfLines={1}
                            >
                              {route.hint}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>

                    {selectedRoute === 'custom' ? (
                      <View style={styles.customRow}>
                        <TextInput
                          value={customMirror}
                          onChangeText={setCustomMirror}
                          placeholder="仅支持 https:// 例如 https://gh-proxy.org/"
                          placeholderTextColor={palette.textMuted}
                          autoCapitalize="none"
                          autoCorrect={false}
                          style={[
                            styles.customInput,
                            {
                              backgroundColor: palette.surfaceAlt,
                              borderColor: palette.glassBorder,
                              color: palette.text,
                            },
                          ]}
                        />
                        <Pressable
                          onPress={handleSaveCustomMirror}
                          style={[styles.saveMirrorBtn, { backgroundColor: palette.accent }]}
                        >
                          <Text style={{ color: palette.accentText, fontWeight: '700', fontSize: 12.5 }}>
                            保存
                          </Text>
                        </Pressable>
                      </View>
                    ) : null}
                  </>
                ) : null}
              </View>

              {/* Progress */}
              {downloading ? (
                <View
                  style={[
                    styles.progressCard,
                    { backgroundColor: palette.surfaceAlt, borderColor: palette.glassBorder },
                  ]}
                >
                  <View style={styles.progressHeader}>
                    <Text {...ANDROID_SAFE_TEXT_PROPS} style={[styles.progressLabel, { color: palette.text }]}>
                      正在下载安装包… {pctValue !== null ? `${pctValue}%` : ''}
                    </Text>
                    <Text {...ANDROID_SAFE_TEXT_PROPS} style={[styles.progressBytes, { color: palette.textMuted }]}>
                      {formatBytes(progress?.received)}
                      {progress?.total ? ` / ${formatBytes(progress.total)}` : ''}
                    </Text>
                  </View>
                  <View style={[styles.progressTrack, { backgroundColor: palette.divider }]}>
                    <View
                      style={[
                        styles.progressFill,
                        {
                          width: `${pctValue ?? 18}%`,
                          backgroundColor: palette.accent,
                        },
                      ]}
                    />
                  </View>
                </View>
              ) : null}

              {/* Inline Notice / Permission Guidance (avoids nested Modal deadlock) */}
              {inlineNotice ? (() => {
                const colors = getNoticeColors(inlineNotice.tone);
                return (
                  <View
                    style={[
                      styles.noticeCard,
                      { backgroundColor: colors.bg, borderColor: colors.border },
                    ]}
                  >
                    <View style={styles.noticeHeaderRow}>
                      <Ionicons name={colors.icon} size={16} color={colors.fg} />
                      <Text {...ANDROID_SAFE_TEXT_PROPS} style={[styles.noticeTitle, { color: colors.fg }]}>
                        {inlineNotice.title}
                      </Text>
                    </View>
                    <Text {...ANDROID_SAFE_TEXT_PROPS} style={[styles.noticeBody, { color: palette.textSecondary }]}>
                      {inlineNotice.message}
                    </Text>
                    {needsUnknownSourcesPerm ? (
                      <View style={styles.noticeActionRow}>
                        <Pressable
                          onPress={() => {
                            openUnknownSourcesSettings().catch(() => undefined);
                          }}
                          style={[styles.smallBtn, { borderColor: palette.accent, backgroundColor: palette.accent }]}
                        >
                          <Text style={{ color: palette.accentText, fontWeight: '700', fontSize: 12.5 }}>
                            去开启安装权限
                          </Text>
                        </Pressable>
                        {downloadedPath ? (
                          <Pressable
                            onPress={() => triggerInstall(downloadedPath)}
                            style={[styles.smallBtn, { borderColor: palette.accent, backgroundColor: palette.card }]}
                          >
                            <Text style={{ color: palette.accent, fontWeight: '700', fontSize: 12.5 }}>
                              已开启，重试安装
                            </Text>
                          </Pressable>
                        ) : null}
                      </View>
                    ) : null}
                  </View>
                );
              })() : null}

              {/* Download Error */}
              {downloadError ? (
                <Text {...ANDROID_SAFE_TEXT_PROPS} style={[styles.downloadErr, { color: palette.danger }]}>
                  {downloadError}
                </Text>
              ) : null}

              {/* Signature Upgrade Migration Banner */}
              {downloadedPath && !downloading && signatureMismatch ? (
                <View
                  style={[
                    styles.noticeCard,
                    { backgroundColor: palette.goldSoft, borderColor: palette.gold },
                  ]}
                >
                  <View style={styles.noticeHeaderRow}>
                    <Ionicons name="key-outline" size={16} color={palette.gold} />
                    <Text {...ANDROID_SAFE_TEXT_PROPS} style={[styles.noticeTitle, { color: palette.gold }]}>
                      检测到正式签名升级（无法直接覆盖旧版）
                    </Text>
                  </View>
                  <Text {...ANDROID_SAFE_TEXT_PROPS} style={[styles.noticeBody, { color: palette.textSecondary }]}>
                    新版本已通过 SHA-256 与包名校验，但使用了全新正式发布签名，Android 系统不允许直接覆盖安装。
                    {exportedDisplayPath
                      ? `\n\n已导出至：${exportedDisplayPath}\n请卸载当前旧版应用，再打开手机「文件管理 -> Download」点击安装。`
                      : '\n\n请先点击下方按钮将安装包保存到手机「Download」目录，再卸载当前旧版并安装（也可通过「浏览器下载」获取）。'}
                  </Text>
                </View>
              ) : null}

              {/* Ready Banner (matching signature) */}
              {downloadedPath && !downloading && !signatureMismatch ? (
                <View
                  style={[
                    styles.readyBanner,
                    { backgroundColor: palette.successSoft, borderColor: palette.success },
                  ]}
                >
                  <Ionicons name="shield-checkmark" size={16} color={palette.success} />
                  <Text {...ANDROID_SAFE_TEXT_PROPS} style={[styles.readyText, { color: palette.success }]}>
                    {verifiedSha
                      ? '安装包 SHA-256、包名与签名校验全部通过，可安全覆盖安装'
                      : '安装包已就绪，点击下方按钮安装'}
                  </Text>
                </View>
              ) : null}
            </ScrollView>

            {/* Footer Action Buttons */}
            <View style={styles.footerActions}>
              {downloading ? (
                <Pressable
                  onPress={handleCancelDownload}
                  style={[
                    styles.primaryBtn,
                    { backgroundColor: palette.surfaceAlt, borderColor: palette.danger, borderWidth: 1 },
                  ]}
                >
                  <Text style={{ color: palette.danger, fontWeight: '800', fontSize: 14 }}>
                    取消下载
                  </Text>
                </Pressable>
              ) : downloadedPath && signatureMismatch ? (
                <Pressable
                  disabled={exportingApk}
                  onPress={handleExportToDownloads}
                  style={[
                    styles.primaryBtn,
                    { backgroundColor: palette.accent, opacity: exportingApk ? 0.7 : 1 },
                  ]}
                >
                  {exportingApk ? (
                    <ActivityIndicator size="small" color={palette.accentText} />
                  ) : (
                    <Ionicons name="folder-open-outline" size={17} color={palette.accentText} />
                  )}
                  <Text style={{ color: palette.accentText, fontWeight: '800', fontSize: 13.5 }}>
                    {exportedDisplayPath
                      ? '重新保存到手机下载目录'
                      : '保存到手机下载目录（再卸载旧版安装）'}
                  </Text>
                </Pressable>
              ) : downloadedPath ? (
                <Pressable
                  onPress={() => triggerInstall(downloadedPath)}
                  style={[styles.primaryBtn, { backgroundColor: palette.accent }]}
                >
                  <Ionicons name="checkmark-circle-outline" size={17} color={palette.accentText} />
                  <Text style={{ color: palette.accentText, fontWeight: '800', fontSize: 14 }}>
                    立即安装新版本
                  </Text>
                </Pressable>
              ) : checkResult && !hasValidSha && isNativeToolsAvailable ? (
                <Pressable
                  onPress={handleOpenInBrowser}
                  style={[styles.primaryBtn, { backgroundColor: palette.accent }]}
                >
                  <Ionicons name="open-outline" size={17} color={palette.accentText} />
                  <Text style={{ color: palette.accentText, fontWeight: '800', fontSize: 14 }}>
                    通过浏览器安全下载
                  </Text>
                </Pressable>
              ) : (
                <Pressable
                  disabled={checking || !checkResult}
                  onPress={handleDownloadAndInstall}
                  style={[
                    styles.primaryBtn,
                    {
                      backgroundColor:
                        checking || !checkResult ? palette.surfaceAlt : palette.accent,
                      opacity: checking || !checkResult ? 0.6 : 1,
                    },
                  ]}
                >
                  <Ionicons
                    name="download-outline"
                    size={17}
                    color={checking || !checkResult ? palette.textMuted : palette.accentText}
                  />
                  <Text
                    style={{
                      color: checking || !checkResult ? palette.textMuted : palette.accentText,
                      fontWeight: '800',
                      fontSize: 14,
                    }}
                  >
                    {checkResult?.hasUpdate ? '立即下载并更新' : '重新下载当前最新版'}
                  </Text>
                </Pressable>
              )}

              {checkResult && !downloading ? (
                <View style={styles.secondaryRow}>
                  <Pressable onPress={() => runCheck()} style={styles.linkBtn}>
                    <Ionicons name="refresh-outline" size={14} color={palette.textSecondary} />
                    <Text style={[styles.linkText, { color: palette.textSecondary }]}>重新检测</Text>
                  </Pressable>
                  <Pressable onPress={handleOpenInBrowser} style={styles.linkBtn}>
                    <Ionicons name="open-outline" size={14} color={palette.textSecondary} />
                    <Text style={[styles.linkText, { color: palette.textSecondary }]}>浏览器下载</Text>
                  </Pressable>
                </View>
              ) : null}
            </View>
          </GlassSurface>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.42)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  dialogHost: {
    width: '100%',
    maxWidth: 420,
    maxHeight: '86%',
  },
  dialogInner: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 14,
    gap: 12,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  iconBadge: {
    width: 36,
    height: 36,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 16,
    fontWeight: '800',
  },
  subtitle: {
    fontSize: 12,
    marginTop: 2,
  },
  scrollBody: {
    maxHeight: 450,
  },
  scrollBodyContent: {
    paddingBottom: 4,
  },
  statusBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingVertical: 18,
  },
  statusText: {
    fontSize: 13,
  },
  infoCard: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    gap: 7,
  },
  versionTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  statePill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  statePillText: {
    fontSize: 11.5,
    fontWeight: '800',
  },
  latestVer: {
    fontSize: 15.5,
    fontWeight: '800',
  },
  sizeTag: {
    fontSize: 12,
    marginLeft: 'auto',
  },
  sourceText: {
    fontSize: 11.5,
  },
  notesBox: {
    marginTop: 4,
    paddingTop: 9,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 5,
  },
  notesHeader: {
    fontSize: 12.5,
    fontWeight: '800',
  },
  notesText: {
    fontSize: 13,
    lineHeight: 20.5,
  },
  routeSummaryBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 8,
  },
  routeSummaryLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
  },
  routeSummaryText: {
    fontSize: 12.5,
    fontWeight: '700',
    flexShrink: 1,
  },
  routeSummaryRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  errorText: {
    fontSize: 12.5,
    lineHeight: 18,
  },
  smallBtn: {
    alignSelf: 'flex-start',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
  },
  sectionBlock: {
    marginTop: 12,
    gap: 8,
  },
  routeGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  routeChip: {
    width: '48.2%',
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 2,
  },
  routeTitle: {
    fontSize: 13,
    fontWeight: '700',
  },
  routeHint: {
    fontSize: 10.5,
  },
  customRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 2,
  },
  customInput: {
    flex: 1,
    height: 38,
    borderRadius: 11,
    borderWidth: 1,
    paddingHorizontal: 10,
    fontSize: 12.5,
  },
  saveMirrorBtn: {
    height: 38,
    paddingHorizontal: 14,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  progressCard: {
    marginTop: 12,
    borderRadius: 12,
    borderWidth: 1,
    padding: 11,
    gap: 8,
  },
  progressHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  progressLabel: {
    fontSize: 12.5,
    fontWeight: '700',
  },
  progressBytes: {
    fontSize: 11.5,
    fontVariant: ['tabular-nums'],
  },
  progressTrack: {
    height: 6,
    borderRadius: 3,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 3,
  },
  noticeCard: {
    marginTop: 10,
    borderRadius: 12,
    borderWidth: 1,
    padding: 11,
    gap: 6,
  },
  noticeHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  noticeTitle: {
    fontSize: 12.5,
    fontWeight: '800',
    flex: 1,
  },
  noticeBody: {
    fontSize: 12,
    lineHeight: 18,
  },
  noticeActionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 4,
  },
  downloadErr: {
    marginTop: 10,
    fontSize: 12,
    lineHeight: 17,
  },
  readyBanner: {
    marginTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 11,
    borderWidth: 1,
  },
  readyText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '700',
  },
  footerActions: {
    gap: 8,
    paddingTop: 2,
  },
  primaryBtn: {
    height: 44,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingHorizontal: 12,
  },
  secondaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-evenly',
    paddingTop: 2,
  },
  linkBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 4,
    paddingHorizontal: 8,
  },
  linkText: {
    fontSize: 12.5,
    fontWeight: '600',
  },
});
