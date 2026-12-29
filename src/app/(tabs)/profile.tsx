import { Ionicons } from '@expo/vector-icons';
import { File, Paths } from 'expo-file-system';
import { Image as ExpoImage } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  LayoutAnimation,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  UIManager,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

import { getLocalAppVersionInfo, UpdateModal } from '@/components/UpdateModal';
import {
  clampCardOpacity,
  DEFAULT_CARD_OPACITY,
  DEFAULT_FONT_SCALE,
  FONT_SCALE_PRESETS,
  getCardShadow,
  getFontScaleLabel,
  getTextOutlineStyle,
  MAX_CARD_OPACITY,
  MIN_CARD_OPACITY,
  SOLID_WALLPAPER_PRESETS,
} from '@/constants/ngaTheme';
import { ANDROID_SAFE_TEXT_PROPS } from '@/constants/textSafety';
import { CATGIRL_WALLPAPER_PRESETS } from '@/constants/wallpapers';
import { useApp } from '@/context/AppContext';
import { useAiConfig } from '@/services/aiStorage';
import type { UpdateCheckResult } from '@/services/updater';
import type { ThemePreference } from '@/types/nga';
import { ngaAlert } from '@/services/ngaDialog';

const CUSTOM_WALLPAPER_FILENAME_RE = /^nga_custom_bg_\d+\.jpg$/;

function normalizeDirUri(uri: string): string {
  return uri.replace(/\/+$/, '');
}

export default function ProfileScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const {
    session,
    profile,
    history,
    pinnedBoards,
    themePref,
    setThemePref,
    backgroundPref,
    setBackgroundPref,
    cardOpacity,
    setCardOpacity,
    fontScale,
    setFontScale,
    isDark,
    logout,
    refreshProfile,
    palette,
    autoCheckIn,
    setAutoCheckIn,
    checkInStat,
    lastCheckInRewardText,
    refreshCheckInStat,
    performCheckInNow,
    claimCheckInRewardsNow,
  } = useApp();

  const [pickingWallpaper, setPickingWallpaper] = useState(false);
  const pickingWallpaperRef = useRef(false);
  const mountedRef = useRef(true);
  const [themeExpanded, setThemeExpanded] = useState(false);
  const [updateModalVisible, setUpdateModalVisible] = useState(false);
  const [latestUpdateInfo, setLatestUpdateInfo] = useState<UpdateCheckResult | null>(null);
  const [previewOpacity, setPreviewOpacity] = useState(cardOpacity);
  const opacitySyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingOpacityRef = useRef<number | null>(null);
  const setCardOpacityRef = useRef(setCardOpacity);
  setCardOpacityRef.current = setCardOpacity;
  const localVersionInfo = getLocalAppVersionInfo();
  const { config: aiConfig, runtime: aiRuntime } = useAiConfig();

  useEffect(() => {
    setPreviewOpacity(cardOpacity);
  }, [cardOpacity]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (opacitySyncTimerRef.current) {
        clearTimeout(opacitySyncTimerRef.current);
        opacitySyncTimerRef.current = null;
      }
      if (pendingOpacityRef.current !== null) {
        const finalVal = pendingOpacityRef.current;
        pendingOpacityRef.current = null;
        setCardOpacityRef.current(finalVal).catch(() => undefined);
      }
    };
  }, []);

  const handleOpacityPreview = useCallback((next: number) => {
    const safe = clampCardOpacity(next);
    setPreviewOpacity(safe);
    pendingOpacityRef.current = safe;
    if (opacitySyncTimerRef.current) {
      clearTimeout(opacitySyncTimerRef.current);
    }
    opacitySyncTimerRef.current = setTimeout(() => {
      opacitySyncTimerRef.current = null;
      const target = pendingOpacityRef.current;
      pendingOpacityRef.current = null;
      if (target !== null) {
        setCardOpacityRef.current(target).catch(() => undefined);
      }
    }, 90);
  }, []);

  const handleOpacityCommit = useCallback((next: number) => {
    const safe = clampCardOpacity(next);
    if (opacitySyncTimerRef.current) {
      clearTimeout(opacitySyncTimerRef.current);
      opacitySyncTimerRef.current = null;
    }
    pendingOpacityRef.current = null;
    setPreviewOpacity(safe);
    setCardOpacityRef.current(safe).catch(() => undefined);
  }, []);

  const toggleThemeSection = () => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setThemeExpanded((prev) => !prev);
  };

  const currentWallpaperLabel =
    backgroundPref.kind === 'custom'
      ? '自定义壁纸'
      : CATGIRL_WALLPAPER_PRESETS.find((w) => w.id === backgroundPref.id)?.label ||
        SOLID_WALLPAPER_PRESETS.find((s) => s.id === backgroundPref.id)?.label ||
        '潮牌街头';

  const handlePickCustomWallpaper = async () => {
    if (pickingWallpaperRef.current) return;
    pickingWallpaperRef.current = true;
    const prevCustomUri =
      backgroundPref.kind === 'custom' ? backgroundPref.uri : null;
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        ngaAlert('需要相册权限', '请在系统设置中允许访问相册以选择自定义背景图片。');
        return;
      }
      if (mountedRef.current) setPickingWallpaper(true);
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [9, 16],
        quality: 0.88,
      });
      if (res.canceled || !res.assets?.[0]?.uri) return;

      let finalUri = res.assets[0].uri;
      let copiedNewFile = false;
      try {
        const src = new File(finalUri);
        const dest = new File(Paths.document, `nga_custom_bg_${Date.now()}.jpg`);
        await Promise.resolve(src.copy(dest));
        if (dest.exists) {
          finalUri = dest.uri;
          copiedNewFile = true;
        }
      } catch {
        // Fallback to original URI if copy fails on current platform
      }
      await setBackgroundPref({ kind: 'custom', uri: finalUri });

      // Remove previous copied custom wallpaper file to prevent app document storage leaks
      if (copiedNewFile && prevCustomUri && prevCustomUri !== finalUri) {
        try {
          const oldFile = new File(prevCustomUri);
          const docDirUri = normalizeDirUri(Paths.document.uri);
          const oldParentUri = normalizeDirUri(oldFile.parentDirectory.uri);
          const isOwnedCustomBg =
            Boolean(docDirUri) &&
            oldParentUri === docDirUri &&
            CUSTOM_WALLPAPER_FILENAME_RE.test(oldFile.name) &&
            oldFile.uri !== finalUri;
          if (isOwnedCustomBg && oldFile.exists) {
            oldFile.delete();
          }
        } catch {
          // ignore cleanup failure if old file was already removed or URI is invalid
        }
      }
    } catch (err) {
      if (mountedRef.current) {
        ngaAlert('设置背景失败', err instanceof Error ? err.message : '请稍后重试');
      }
    } finally {
      pickingWallpaperRef.current = false;
      if (mountedRef.current) setPickingWallpaper(false);
    }
  };

  const textOutline = getTextOutlineStyle(palette, 'normal');
  const subtleOutline = getTextOutlineStyle(palette, 'subtle');
  const [loadingCheckIn, setLoadingCheckIn] = useState(false);
  const [checkingIn, setCheckingIn] = useState(false);

  const loadCheckInStat = useCallback(async () => {
    if (!session) return;
    setLoadingCheckIn(true);
    try {
      await refreshCheckInStat();
    } catch {
      // ignore transient errors
    } finally {
      setLoadingCheckIn(false);
    }
  }, [session, refreshCheckInStat]);

  useFocusEffect(
    useCallback(() => {
      loadCheckInStat();
    }, [loadCheckInStat])
  );

  const handleCheckIn = async () => {
    if (!session) {
      ngaAlert('请先登录', '每日签到需要先登录 NGA 账号。', [
        { text: '取消', style: 'cancel' },
        { text: '去登录', onPress: () => router.push('/login') },
      ]);
      return;
    }
    setCheckingIn(true);
    try {
      if (checkInStat?.checkedInToday) {
        const res = await claimCheckInRewardsNow();
        if (res) {
          const detailLines = res.rewards.items
            .map((it) => `• ${it.label}：${it.claimed ? '已领取' : it.alreadyCompleted ? '已领过' : it.message}`)
            .join('\n');
          ngaAlert('签到任务奖励', `${res.rewards.summaryText}\n\n${detailLines}`);
        }
      } else {
        const res = await performCheckInNow();
        if (res) {
          ngaAlert(res.alreadyCheckedIn ? '今日已签到' : '签到成功', res.message);
        }
      }
    } catch (err) {
      ngaAlert('签到失败', err instanceof Error ? err.message : '请稍后重试');
    } finally {
      setCheckingIn(false);
    }
  };

  const rawCopper = Number(checkInStat?.moneyCopper ?? profile?.money ?? 0);
  const isNegativeCopper = Number.isFinite(rawCopper) && rawCopper < 0;
  const copperTotal = Number.isFinite(rawCopper) ? Math.abs(Math.trunc(rawCopper)) : 0;
  const goldCoins = Math.floor(copperTotal / 10000);
  const silverCoins = Math.floor((copperTotal % 10000) / 100);
  const copperCoins = copperTotal % 100;

  const handleLogout = () => {
    ngaAlert('退出登录', '确定要退出当前 NGA 账号吗？本地历史浏览记录仍会保留。', [
      { text: '取消', style: 'cancel' },
      {
        text: '退出',
        style: 'destructive',
        onPress: () => logout(),
      },
    ]);
  };

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: palette.background }]}
      contentContainerStyle={[
        styles.content,
        { paddingBottom: 96 + Math.max(0, insets.bottom) },
      ]}
    >
      {/* Account Card */}
      <View
        style={[
          styles.card,
          getCardShadow(palette, 'md'),
          { backgroundColor: palette.card, borderColor: palette.border },
        ]}
      >
        {session ? (
          <>
            <View style={styles.userRow}>
              <Pressable
                onPress={() =>
                  router.push({
                    pathname: '/user/[uid]',
                    params: {
                      uid: String(session.uid),
                      username: profile?.username || session.username || `UID:${session.uid}`,
                      avatar: profile?.avatar || session.avatar || '',
                    },
                  })
                }
                style={({ pressed }) => [
                  { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, opacity: pressed ? 0.72 : 1 },
                ]}
              >
                {profile?.avatar || session.avatar ? (
                  <ExpoImage
                    source={{ uri: profile?.avatar || session.avatar }}
                    style={[styles.avatar, { borderWidth: 2, borderColor: palette.accentSoft }]}
                    contentFit="cover"
                    cachePolicy="memory-disk"
                  />
                ) : (
                  <View style={[styles.avatarPlaceholder, { backgroundColor: palette.accentSoft }]}>
                    <Ionicons name="person" size={28} color={palette.accent} />
                  </View>
                )}
                <View style={styles.userInfo}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                    <Text style={[styles.userName, { color: palette.text }]} numberOfLines={1}>
                      {profile?.username || session.username || `UID ${session.uid}`}
                    </Text>
                    <Ionicons name="chevron-forward" size={16} color={palette.textMuted} />
                  </View>
                  <Text style={[styles.userSub, { color: palette.textSecondary }]}>
                    UID: {session.uid}
                    {profile?.group ? ` · ${profile.group}` : ''}
                    {profile?.ipLoc ? ` · IP属地: ${profile.ipLoc}` : ''}
                  </Text>
                </View>
              </Pressable>
              <Pressable onPress={refreshProfile} hitSlop={8}>
                <Ionicons name="refresh-outline" size={20} color={palette.textMuted} />
              </Pressable>
            </View>

            <View style={[styles.statsRow, { borderTopColor: palette.border }]}>
              <Pressable
                onPress={() =>
                  router.push({
                    pathname: '/user/[uid]',
                    params: {
                      uid: String(session.uid),
                      username: profile?.username || session.username || `UID:${session.uid}`,
                      avatar: profile?.avatar || session.avatar || '',
                      tab: 'threads',
                    },
                  })
                }
                style={({ pressed }) => [styles.statItem, { opacity: pressed ? 0.65 : 1 }]}
              >
                <Text style={[styles.statValue, { color: palette.text }]}>
                  {profile?.posts ?? '-'}
                </Text>
                <Text style={[styles.statLabel, { color: palette.textMuted }]}>发帖数</Text>
              </Pressable>
              <Pressable
                onPress={() =>
                  router.push({
                    pathname: '/user/[uid]',
                    params: {
                      uid: String(session.uid),
                      username: profile?.username || session.username || `UID:${session.uid}`,
                      avatar: profile?.avatar || session.avatar || '',
                    },
                  })
                }
                style={({ pressed }) => [styles.statItem, { opacity: pressed ? 0.65 : 1 }]}
              >
                <Text style={[styles.statValue, { color: palette.text }]}>
                  {profile?.rvrc !== undefined ? (profile.rvrc / 10).toFixed(1) : '-'}
                </Text>
                <Text style={[styles.statLabel, { color: palette.textMuted }]}>威望</Text>
              </Pressable>
              <Pressable
                onPress={() => router.navigate('/(tabs)/history')}
                style={({ pressed }) => [styles.statItem, { opacity: pressed ? 0.65 : 1 }]}
              >
                <Text style={[styles.statValue, { color: palette.text }]}>
                  {history.length}
                </Text>
                <Text style={[styles.statLabel, { color: palette.textMuted }]}>本地历史</Text>
              </Pressable>
              <Pressable
                onPress={() => router.navigate('/(tabs)')}
                style={({ pressed }) => [styles.statItem, { opacity: pressed ? 0.65 : 1 }]}
              >
                <Text style={[styles.statValue, { color: palette.text }]}>
                  {pinnedBoards.length}
                </Text>
                <Text style={[styles.statLabel, { color: palette.textMuted }]}>收藏版面</Text>
              </Pressable>
            </View>

            <View style={styles.accountBtns}>
              <Pressable
                onPress={() => router.push('/login')}
                style={[styles.outlineBtn, { borderColor: palette.border }]}
              >
                <Text style={[styles.outlineBtnText, { color: palette.text }]}>切换账号</Text>
              </Pressable>
              <Pressable
                onPress={handleLogout}
                style={[styles.outlineBtn, { borderColor: palette.danger }]}
              >
                <Text style={[styles.outlineBtnText, { color: palette.danger }]}>退出登录</Text>
              </Pressable>
            </View>
          </>
        ) : (
          <View style={styles.guestBox}>
            <View style={[styles.avatarPlaceholder, { backgroundColor: palette.accentSoft }]}>
              <Ionicons name="person-outline" size={28} color={palette.accent} />
            </View>
            <Text style={[styles.guestTitle, { color: palette.text }]}>当前为访客浏览模式</Text>
            <Text style={[styles.guestDesc, { color: palette.textSecondary }]}>
              登录 NGA 账号后可解锁：收藏夹同步、别人回复我的提醒、我回复的帖子、发帖与回复互动。
            </Text>
            <Pressable
              onPress={() => router.push('/login')}
              style={[styles.loginBtn, { backgroundColor: palette.accent }]}
            >
              <Ionicons name="log-in-outline" size={18} color={palette.accentText} />
              <Text style={[styles.loginBtnText, { color: palette.accentText }]}>
                登录 / 导入账号凭证
              </Text>
            </Pressable>
          </View>
        )}
      </View>

      {/* Daily Forum Check-In Card */}
      {session ? (
        <View
          style={[
            styles.card,
            getCardShadow(palette, 'sm'),
            { backgroundColor: palette.card, borderColor: palette.glassBorder },
          ]}
        >
          <View style={styles.checkInHeader}>
            <View style={styles.checkInInfo}>
              <View style={styles.checkInTitleRow}>
                <Ionicons name="calendar-outline" size={16} color={palette.accent} />
                <Text style={[styles.sectionTitle, textOutline, { color: palette.text }]}>
                  论坛每日签到
                </Text>
                <Pressable onPress={loadCheckInStat} hitSlop={8}>
                  {loadingCheckIn ? (
                    <ActivityIndicator size="small" color={palette.textMuted} />
                  ) : (
                    <Ionicons name="refresh-outline" size={15} color={palette.textMuted} />
                  )}
                </Pressable>
              </View>
              <Text style={[styles.checkInDays, subtleOutline, { color: palette.textSecondary }]}>
                {checkInStat
                  ? `累计签到 ${checkInStat.sum} 天 · 连续签到 ${checkInStat.continued} 天`
                  : '完成每日签到以解锁各分区发帖与回复权限'}
              </Text>
              <View style={styles.coinRow}>
                {isNegativeCopper ? (
                  <Text style={[styles.coinNum, subtleOutline, { color: palette.danger }]}>-</Text>
                ) : null}
                <View style={styles.coinItem}>
                  <Text style={[styles.coinNum, subtleOutline, { color: palette.text }]}>{goldCoins}</Text>
                  <View style={[styles.coinDot, { backgroundColor: '#F59E0B' }]} />
                </View>
                <View style={styles.coinItem}>
                  <Text style={[styles.coinNum, subtleOutline, { color: palette.text }]}>{silverCoins}</Text>
                  <View style={[styles.coinDot, { backgroundColor: '#9CA3AF' }]} />
                </View>
                <View style={styles.coinItem}>
                  <Text style={[styles.coinNum, subtleOutline, { color: palette.text }]}>{copperCoins}</Text>
                  <View style={[styles.coinDot, { backgroundColor: '#92400E' }]} />
                </View>
                {checkInStat?.moneyN !== undefined ? (
                  <View style={[styles.coinItem, { marginLeft: 8 }]}>
                    <Text style={[styles.coinNum, subtleOutline, { color: palette.text }]}>
                      N币: {checkInStat.moneyN}
                    </Text>
                    <View style={[styles.coinDot, { backgroundColor: '#7C3AED' }]} />
                  </View>
                ) : null}
              </View>
              {lastCheckInRewardText ? (
                <Text
                  {...ANDROID_SAFE_TEXT_PROPS}
                  style={[styles.autoCheckInSub, subtleOutline, { color: palette.accent, marginTop: 2 }]}
                  numberOfLines={2}
                >
                  {lastCheckInRewardText}
                </Text>
              ) : null}
            </View>

            <Pressable
              disabled={checkingIn}
              onPress={handleCheckIn}
              style={({ pressed }) => [
                styles.checkInBtn,
                {
                  backgroundColor: checkInStat?.checkedInToday
                    ? palette.surfaceAlt
                    : palette.accent,
                  borderColor: checkInStat?.checkedInToday
                    ? palette.glassBorder
                    : palette.accent,
                  opacity: pressed ? 0.85 : 1,
                },
              ]}
            >
              {checkingIn ? (
                <ActivityIndicator
                  size="small"
                  color={checkInStat?.checkedInToday ? palette.accent : palette.accentText}
                />
              ) : (
                <Text
                  style={[
                    styles.checkInBtnText,
                    {
                      color: checkInStat?.checkedInToday
                        ? palette.textSecondary
                        : palette.accentText,
                    },
                  ]}
                >
                  {checkInStat?.checkedInToday ? '补领奖励' : '签到'}
                </Text>
              )}
            </Pressable>
          </View>

          <View style={[styles.autoCheckInRow, { borderTopColor: palette.divider }]}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={[styles.autoCheckInTitle, subtleOutline, { color: palette.text }]}>
                打开 App 自动签到
              </Text>
              <Text style={[styles.autoCheckInSub, subtleOutline, { color: palette.textMuted }]}>
                每日首次进入或跨天切回前台时自动签到并领取铜币/N币任务奖励
              </Text>
            </View>
            <Switch
              value={autoCheckIn}
              onValueChange={(v) => setAutoCheckIn(v)}
              trackColor={{ false: palette.surfaceAlt, true: palette.accentSoft }}
              thumbColor={autoCheckIn ? palette.accent : palette.textMuted}
            />
          </View>
        </View>
      ) : null}

      {/* Theme, Wallpapers & Glass Opacity Studio (Collapsed by default to prevent accidental touches) */}
      <View
        style={[
          styles.card,
          getCardShadow(palette, 'sm'),
          { backgroundColor: palette.card, borderColor: palette.glassBorder },
        ]}
      >
        <Pressable
          onPress={toggleThemeSection}
          style={styles.collapsibleHeader}
          hitSlop={6}
        >
          <View style={styles.collapsibleTitleGroup}>
            <View style={[styles.themeIconBadge, { backgroundColor: palette.accentSoft }]}>
              <Ionicons name="color-palette-outline" size={16} color={palette.accent} />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={[styles.sectionTitle, textOutline, { color: palette.text }]}>
                主题、壁纸与字体
              </Text>
              <Text style={[styles.collapsibleSummary, subtleOutline, { color: palette.textMuted }]} numberOfLines={1}>
                当前：{currentWallpaperLabel} · {Math.round(previewOpacity * 100)}% · {getFontScaleLabel(fontScale)}字号
              </Text>
            </View>
          </View>
          <View style={[styles.expandBadge, { backgroundColor: palette.surfaceAlt, borderColor: palette.glassBorder }]}>
            <Text style={[styles.expandBadgeText, subtleOutline, { color: palette.textSecondary }]}>
              {themeExpanded ? '收起' : '展开'}
            </Text>
            <Ionicons
              name={themeExpanded ? 'chevron-up' : 'chevron-down'}
              size={14}
              color={palette.textSecondary}
            />
          </View>
        </Pressable>

        {themeExpanded ? (
          <>
        {/* Light / Dark / Auto */}
        <View style={styles.themeRow}>
          {(
            [
              { key: 'auto', label: '跟随系统', icon: 'phone-portrait-outline' },
              { key: 'light', label: '浅色模式', icon: 'sunny-outline' },
              { key: 'dark', label: '夜间模式', icon: 'moon-outline' },
            ] as { key: ThemePreference; label: string; icon: keyof typeof Ionicons.glyphMap }[]
          ).map((opt) => {
            const active = themePref === opt.key;
            return (
              <Pressable
                key={opt.key}
                onPress={() => setThemePref(opt.key)}
                style={[
                  styles.themeChip,
                  {
                    backgroundColor: active ? palette.accent : palette.surfaceAlt,
                    borderColor: active ? palette.accent : palette.border,
                  },
                ]}
              >
                <Ionicons
                  name={opt.icon}
                  size={15}
                  color={active ? palette.accentText : palette.textSecondary}
                />
                <Text
                  style={[
                    styles.themeChipText,
                    { color: active ? palette.accentText : palette.textSecondary },
                  ]}
                >
                  {opt.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* Catgirl Wallpapers + Custom Upload */}
        <View style={styles.subBlock}>
          <View style={styles.subHeaderRow}>
            <Text style={[styles.subLabel, subtleOutline, { color: palette.textSecondary }]}>
              猫娘立绘 & 自定义壁纸
            </Text>
            <Pressable
              disabled={pickingWallpaper}
              onPress={handlePickCustomWallpaper}
              style={[
                styles.uploadBgBtn,
                { backgroundColor: palette.accentSoft, borderColor: palette.accent },
              ]}
            >
              {pickingWallpaper ? (
                <ActivityIndicator size="small" color={palette.accent} />
              ) : (
                <Ionicons name="image-outline" size={13} color={palette.accent} />
              )}
              <Text style={[styles.uploadBgText, { color: palette.accent }]}>
                {backgroundPref.kind === 'custom' ? '更换自定义图' : '上传自定义图'}
              </Text>
            </Pressable>
          </View>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.wallpaperStrip}
          >
            {CATGIRL_WALLPAPER_PRESETS.map((wp) => {
              const selected =
                backgroundPref.kind === 'preset' && backgroundPref.id === wp.id;
              return (
                <Pressable
                  key={wp.id}
                  onPress={() => setBackgroundPref({ kind: 'preset', id: wp.id })}
                  style={styles.wallpaperItem}
                >
                  <View
                    style={[
                      styles.wallpaperThumbWrap,
                      {
                        borderColor: selected ? palette.accent : palette.glassBorder,
                        borderWidth: selected ? 2.5 : 1,
                      },
                    ]}
                  >
                    <ExpoImage
                      source={wp.source}
                      style={styles.wallpaperThumb}
                      contentFit="cover"
                      cachePolicy="memory-disk"
                    />
                    {selected ? (
                      <View style={[styles.wallpaperCheck, { backgroundColor: palette.accent }]}>
                        <Ionicons name="checkmark" size={11} color="#FFFFFF" />
                      </View>
                    ) : null}
                  </View>
                  <Text
                    {...ANDROID_SAFE_TEXT_PROPS}
                    style={[
                      styles.wallpaperName,
                      {
                        color: selected ? palette.accent : palette.textSecondary,
                        fontWeight: selected ? '700' : '400',
                      },
                    ]}
                    numberOfLines={1}
                  >
                    {wp.label}
                  </Text>
                </Pressable>
              );
            })}

            {backgroundPref.kind === 'custom' ? (
              <Pressable
                disabled={pickingWallpaper}
                onPress={handlePickCustomWallpaper}
                style={[styles.wallpaperItem, pickingWallpaper && { opacity: 0.6 }]}
              >
                <View
                  style={[
                    styles.wallpaperThumbWrap,
                    { borderColor: palette.accent, borderWidth: 2.5 },
                  ]}
                >
                  <ExpoImage
                    source={{ uri: backgroundPref.uri }}
                    style={styles.wallpaperThumb}
                    contentFit="cover"
                  />
                  <View style={[styles.wallpaperCheck, { backgroundColor: palette.accent }]}>
                    <Ionicons name="checkmark" size={11} color="#FFFFFF" />
                  </View>
                </View>
                <Text
                  {...ANDROID_SAFE_TEXT_PROPS}
                  style={[
                    styles.wallpaperName,
                    { color: palette.accent, fontWeight: '700' },
                  ]}
                  numberOfLines={1}
                >
                  自定义图
                </Text>
              </Pressable>
            ) : null}
          </ScrollView>
        </View>

        {/* Solid Color Backgrounds */}
        <View style={styles.subBlock}>
          <Text style={[styles.subLabel, subtleOutline, { color: palette.textSecondary }]}>
            默认纯色底图
          </Text>
          <View style={styles.solidRow}>
            {SOLID_WALLPAPER_PRESETS.map((solid) => {
              const selected =
                backgroundPref.kind === 'preset' && backgroundPref.id === solid.id;
              return (
                <Pressable
                  key={solid.id}
                  onPress={() => setBackgroundPref({ kind: 'preset', id: solid.id })}
                  style={[
                    styles.solidChip,
                    {
                      backgroundColor: palette.surfaceAlt,
                      borderColor: selected ? palette.accent : palette.glassBorder,
                      borderWidth: selected ? 1.8 : 1,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.solidSwatch,
                      {
                        backgroundColor: isDark ? solid.darkColor : solid.lightColor,
                        borderColor: palette.border,
                      },
                    ]}
                  />
                  <Text
                    {...ANDROID_SAFE_TEXT_PROPS}
                    style={[
                      styles.solidLabel,
                      {
                        color: selected ? palette.accent : palette.textSecondary,
                        fontWeight: selected ? '700' : '400',
                      },
                    ]}
                    numberOfLines={1}
                  >
                    {solid.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        {/* Interactive Liquid Glass Opacity Slider */}
        <View style={[styles.subBlock, styles.opacityBlock, { borderTopColor: palette.divider }]}>
          <View style={styles.subHeaderRow}>
            <Text style={[styles.subLabel, subtleOutline, { color: palette.textSecondary }]}>
              玻璃卡片不透明度（实时预览）
            </Text>
            <View style={styles.opacityValueRow}>
              <Text style={[styles.opacityPct, textOutline, { color: palette.accent }]}>
                {Math.round(previewOpacity * 100)}%
              </Text>
              {Math.abs(previewOpacity - DEFAULT_CARD_OPACITY) > 0.01 ? (
                <Pressable onPress={() => handleOpacityCommit(DEFAULT_CARD_OPACITY)} hitSlop={6}>
                  <Text style={[styles.resetLink, subtleOutline, { color: palette.textMuted }]}>
                    重置
                  </Text>
                </Pressable>
              ) : null}
            </View>
          </View>

          <GlassOpacitySlider
            value={previewOpacity}
            onPreview={handleOpacityPreview}
            onCommit={handleOpacityCommit}
          />

          <View style={styles.sliderHintRow}>
            <Text style={[styles.sliderHintText, subtleOutline, { color: palette.textMuted }]}>
              更通透 ({Math.round(MIN_CARD_OPACITY * 100)}%)
            </Text>
            <Text style={[styles.sliderHintText, subtleOutline, { color: palette.textMuted }]}>
              更清晰 ({Math.round(MAX_CARD_OPACITY * 100)}%)
            </Text>
          </View>
        </View>

        {/* Global Reading Font Scale Selector */}
        <View style={[styles.subBlock, styles.opacityBlock, { borderTopColor: palette.divider }]}>
          <View style={styles.subHeaderRow}>
            <Text style={[styles.subLabel, subtleOutline, { color: palette.textSecondary }]}>
              阅读字体大小（与看帖左下角同步）
            </Text>
            <View style={styles.opacityValueRow}>
              <Text style={[styles.opacityPct, textOutline, { color: palette.accent }]}>
                {getFontScaleLabel(fontScale)} ({Math.round(fontScale * 100)}%)
              </Text>
              {Math.abs(fontScale - DEFAULT_FONT_SCALE) > 0.01 ? (
                <Pressable onPress={() => setFontScale(DEFAULT_FONT_SCALE)} hitSlop={6}>
                  <Text style={[styles.resetLink, subtleOutline, { color: palette.textMuted }]}>
                    重置
                  </Text>
                </Pressable>
              ) : null}
            </View>
          </View>

          <View style={styles.fontPresetRow}>
            {FONT_SCALE_PRESETS.map((preset) => {
              const active = Math.abs(fontScale - preset.value) < 0.03;
              return (
                <Pressable
                  key={preset.label}
                  onPress={() => setFontScale(preset.value)}
                  style={[
                    styles.fontPresetChip,
                    {
                      backgroundColor: active ? palette.accent : palette.surfaceAlt,
                      borderColor: active ? palette.accent : palette.glassBorder,
                    },
                  ]}
                >
                  <Text
                    {...ANDROID_SAFE_TEXT_PROPS}
                    style={[
                      styles.fontPresetText,
                      {
                        color: active ? palette.accentText : palette.textSecondary,
                      },
                    ]}
                  >
                    {preset.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
          </>
        ) : null}
      </View>

      {/* Shortcuts */}
      <View
        style={[
          styles.card,
          getCardShadow(palette, 'sm'),
          { backgroundColor: palette.card, borderColor: palette.border },
        ]}
      >
        <Text style={[styles.sectionTitle, { color: palette.text }]}>常用功能</Text>

        <MenuRow
          icon="sparkles-outline"
          title="AI 助手设置"
          subtitle={
            !aiConfig.enabled
              ? '已关闭 · 点击重新启用（支持多厂商与自定义端口）'
              : aiRuntime.isConfigured
                ? `已就绪 · ${aiRuntime.shortLabel}`
                : '支持 Google / 火山方舟 / DeepSeek / OpenAI 自定义端口'
          }
          badgeText={aiConfig.enabled && aiRuntime.isConfigured ? 'ON' : undefined}
          onPress={() => router.push('/ai-settings' as any)}
        />
        <MenuRow
          icon="star-outline"
          title="我的收藏夹"
          subtitle="查看并管理收藏的主题"
          onPress={() => router.push('/(tabs)/favorites')}
        />
        <MenuRow
          icon="time-outline"
          title="历史浏览"
          subtitle={`本地已保存 ${history.length} 条记录`}
          onPress={() => router.push('/(tabs)/history')}
        />
        <MenuRow
          icon="chatbubbles-outline"
          title="别人回复我 / 我回复的帖子"
          subtitle="快速查看提醒通知与个人发言记录"
          onPress={() => router.push('/(tabs)/messages')}
        />
        <MenuRow
          icon="cloud-download-outline"
          title="检查应用更新"
          subtitle={
            latestUpdateInfo?.hasUpdate
              ? `发现新版本 v${latestUpdateInfo.latest.version} · 点击国内加速升级`
              : `当前版本 v${localVersionInfo.version} · 支持国内多线路在线更新`
          }
          badgeText={latestUpdateInfo?.hasUpdate ? 'NEW' : undefined}
          onPress={() => setUpdateModalVisible(true)}
        />
      </View>

      <UpdateModal
        visible={updateModalVisible}
        onClose={() => setUpdateModalVisible(false)}
        onChecked={(res) => setLatestUpdateInfo(res)}
      />
    </ScrollView>
  );
}

function GlassOpacitySlider({
  value,
  onPreview,
  onCommit,
}: {
  value: number;
  onPreview: (next: number) => void;
  onCommit: (next: number) => void;
}) {
  const { palette } = useApp();
  const trackRef = useRef<React.ComponentRef<typeof View> | null>(null);
  const trackMetricsRef = useRef<{ pageX: number; width: number }>({ pageX: 0, width: 0 });
  const latestValueRef = useRef(value);
  latestValueRef.current = value;
  const onPreviewRef = useRef(onPreview);
  onPreviewRef.current = onPreview;
  const onCommitRef = useRef(onCommit);
  onCommitRef.current = onCommit;

  const measureTrack = useCallback((cb?: () => void) => {
    trackRef.current?.measureInWindow((x: number, _y: number, width: number) => {
      if (width > 0) {
        trackMetricsRef.current = { pageX: x, width };
      }
      cb?.();
    });
  }, []);

  const computeFromPageX = useCallback((pageX: number): number | null => {
    const { pageX: trackLeft, width } = trackMetricsRef.current;
    if (width <= 0) return null;
    const clampedX = Math.max(trackLeft, Math.min(trackLeft + width, pageX));
    const ratio = (clampedX - trackLeft) / width;
    const raw = MIN_CARD_OPACITY + ratio * (MAX_CARD_OPACITY - MIN_CARD_OPACITY);
    return clampCardOpacity(raw);
  }, []);

  const updateFromPageX = useCallback(
    (pageX: number) => {
      const next = computeFromPageX(pageX);
      if (next === null) return;
      latestValueRef.current = next;
      onPreviewRef.current(next);
    },
    [computeFromPageX]
  );

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        const px = e.nativeEvent.pageX;
        measureTrack(() => updateFromPageX(px));
      },
      onPanResponderMove: (e) => {
        updateFromPageX(e.nativeEvent.pageX);
      },
      onPanResponderRelease: () => {
        onCommitRef.current(latestValueRef.current);
      },
      onPanResponderTerminate: () => {
        onCommitRef.current(latestValueRef.current);
      },
    })
  ).current;

  const progress = Math.max(
    0,
    Math.min(1, (value - MIN_CARD_OPACITY) / (MAX_CARD_OPACITY - MIN_CARD_OPACITY))
  );

  return (
    <View style={styles.sliderRow}>
      <Pressable
        onPress={() => onCommit(clampCardOpacity(value - 0.05))}
        hitSlop={8}
        style={[
          styles.sliderStepBtn,
          { backgroundColor: palette.surfaceAlt, borderColor: palette.glassBorder },
        ]}
      >
        <Ionicons name="remove" size={15} color={palette.textSecondary} />
      </Pressable>

      <View
        ref={trackRef}
        collapsable={false}
        style={styles.sliderTouchArea}
        onLayout={() => measureTrack()}
        {...panResponder.panHandlers}
      >
        <View pointerEvents="none" style={[styles.sliderTrack, { backgroundColor: palette.surfaceAlt }]}>
          <View
            pointerEvents="none"
            style={[
              styles.sliderFill,
              {
                width: `${Math.round(progress * 100)}%`,
                backgroundColor: palette.accent,
              },
            ]}
          />
        </View>
        <View
          pointerEvents="none"
          style={[
            styles.sliderThumb,
            {
              left: `${Math.round(progress * 100)}%`,
              backgroundColor: palette.accent,
              borderColor: '#FFFFFF',
            },
          ]}
        />
      </View>

      <Pressable
        onPress={() => onCommit(clampCardOpacity(value + 0.05))}
        hitSlop={8}
        style={[
          styles.sliderStepBtn,
          { backgroundColor: palette.surfaceAlt, borderColor: palette.glassBorder },
        ]}
      >
        <Ionicons name="add" size={15} color={palette.textSecondary} />
      </Pressable>
    </View>
  );
}

function MenuRow({
  icon,
  title,
  subtitle,
  badgeText,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  subtitle: string;
  badgeText?: string;
  onPress: () => void;
}) {
  const { palette } = useApp();
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.menuRow,
        {
          borderTopColor: palette.border,
          backgroundColor: pressed ? palette.surfaceAlt : 'transparent',
        },
      ]}
    >
      <View style={[styles.menuIconWrap, { backgroundColor: palette.accentSoft }]}>
        <Ionicons name={icon} size={18} color={palette.accent} />
      </View>
      <View style={styles.menuText}>
        <View style={styles.menuTitleRow}>
          <Text {...ANDROID_SAFE_TEXT_PROPS} style={[styles.menuTitle, { color: palette.text }]}>{title}</Text>
          {badgeText ? (
            <View style={[styles.menuBadge, { backgroundColor: palette.accent }]}>
              <Text style={[styles.menuBadgeText, { color: palette.accentText }]}>{badgeText}</Text>
            </View>
          ) : null}
        </View>
        <Text {...ANDROID_SAFE_TEXT_PROPS} style={[styles.menuSub, { color: palette.textMuted }]}>{subtitle}</Text>
      </View>
      <Ionicons name="chevron-forward" size={18} color={palette.textMuted} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: {
    padding: 12,
    paddingBottom: 96,
    gap: 12,
  },
  card: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 16,
    gap: 12,
  },
  userRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  avatar: {
    width: 54,
    height: 54,
    borderRadius: 27,
  },
  avatarPlaceholder: {
    width: 54,
    height: 54,
    borderRadius: 27,
    alignItems: 'center',
    justifyContent: 'center',
  },
  userInfo: {
    flex: 1,
    gap: 4,
  },
  userName: {
    fontSize: 17,
    fontWeight: '700',
  },
  userSub: {
    fontSize: 12,
  },
  statsRow: {
    flexDirection: 'row',
    borderTopWidth: 1,
    paddingTop: 12,
  },
  statItem: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
  },
  statValue: {
    fontSize: 16,
    fontWeight: '700',
  },
  statLabel: {
    fontSize: 11,
  },
  accountBtns: {
    flexDirection: 'row',
    gap: 10,
  },
  outlineBtn: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
  },
  outlineBtnText: {
    fontSize: 13,
    fontWeight: '600',
  },
  guestBox: {
    alignItems: 'center',
    gap: 10,
    paddingVertical: 6,
  },
  guestTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  guestDesc: {
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 20,
  },
  loginBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 20,
    paddingVertical: 11,
    borderRadius: 10,
    marginTop: 4,
  },
  loginBtnText: {
    fontSize: 14,
    fontWeight: '700',
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  checkInHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  checkInInfo: {
    flex: 1,
    gap: 5,
  },
  checkInTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  checkInDays: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  coinRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 2,
  },
  coinItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  coinNum: {
    fontSize: 12,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  coinDot: {
    width: 11,
    height: 11,
    borderRadius: 5.5,
  },
  checkInBtn: {
    minWidth: 74,
    height: 38,
    paddingHorizontal: 14,
    borderRadius: 19,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkInBtnText: {
    fontSize: 13.5,
    fontWeight: '800',
  },
  autoCheckInRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 10,
  },
  autoCheckInTitle: {
    fontSize: 13,
    fontWeight: '700',
  },
  autoCheckInSub: {
    fontSize: 11,
  },
  subBlock: {
    gap: 8,
    marginTop: 2,
  },
  collapsibleHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  collapsibleTitleGroup: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  themeIconBadge: {
    width: 34,
    height: 34,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  collapsibleSummary: {
    fontSize: 11.5,
    fontWeight: '500',
  },
  expandBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
    borderWidth: 1,
  },
  expandBadgeText: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  subHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  subLabel: {
    fontSize: 12.5,
    fontWeight: '700',
  },
  uploadBgBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    borderWidth: 1,
  },
  uploadBgText: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  wallpaperStrip: {
    gap: 10,
    paddingVertical: 2,
  },
  wallpaperItem: {
    width: 68,
    alignItems: 'center',
    gap: 4,
  },
  wallpaperThumbWrap: {
    width: 64,
    height: 98,
    borderRadius: 12,
    overflow: 'hidden',
    position: 'relative',
  },
  wallpaperThumb: {
    width: '100%',
    height: '100%',
  },
  wallpaperCheck: {
    position: 'absolute',
    right: 4,
    bottom: 4,
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  wallpaperName: {
    width: '100%',
    fontSize: 11,
    textAlign: 'center',
  },
  solidRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  solidChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 12,
  },
  solidSwatch: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 1,
  },
  solidLabel: {
    fontSize: 12,
    paddingRight: 2,
  },
  opacityBlock: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 10,
  },
  opacityValueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  opacityPct: {
    fontSize: 13.5,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  resetLink: {
    fontSize: 11.5,
    fontWeight: '500',
    textDecorationLine: 'underline',
  },
  sliderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  sliderStepBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sliderTouchArea: {
    flex: 1,
    height: 32,
    justifyContent: 'center',
    position: 'relative',
  },
  sliderTrack: {
    height: 6,
    borderRadius: 3,
    overflow: 'hidden',
  },
  sliderFill: {
    height: '100%',
    borderRadius: 3,
  },
  sliderThumb: {
    position: 'absolute',
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2.5,
    marginLeft: -10,
    top: 6,
  },
  sliderHintRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: -4,
  },
  sliderHintText: {
    fontSize: 10.5,
  },
  themeRow: {
    flexDirection: 'row',
    gap: 8,
  },
  themeChip: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
  },
  themeChipText: {
    fontSize: 12.5,
    fontWeight: '700',
  },
  menuIconWrap: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    borderTopWidth: 1,
  },
  menuText: {
    flex: 1,
    gap: 2,
  },
  menuTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  menuTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  menuBadge: {
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 6,
  },
  menuBadgeText: {
    fontSize: 10,
    fontWeight: '800',
  },
  menuSub: {
    fontSize: 12,
  },
  fontPresetRow: {
    flexDirection: 'row',
    gap: 7,
  },
  fontPresetChip: {
    flex: 1,
    height: 34,
    borderRadius: 11,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fontPresetText: {
    fontSize: 12.5,
    fontWeight: '700',
  },
});
