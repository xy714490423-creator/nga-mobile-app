import { Ionicons } from '@expo/vector-icons';
import { Image as ExpoImage } from 'expo-image';
import { useFocusEffect, useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { getCardShadow, getTextOutlineStyle } from '@/constants/ngaTheme';
import { useApp } from '@/context/AppContext';
import { ngaApi, type NgaCheckInStat } from '@/services/ngaApi';
import type { ThemePreference } from '@/types/nga';

export default function ProfileScreen() {
  const router = useRouter();
  const {
    session,
    profile,
    history,
    pinnedBoards,
    themePref,
    setThemePref,
    logout,
    refreshProfile,
    palette,
  } = useApp();

  const textOutline = getTextOutlineStyle(palette, 'normal');
  const subtleOutline = getTextOutlineStyle(palette, 'subtle');
  const [checkInStat, setCheckInStat] = useState<NgaCheckInStat | null>(null);
  const [loadingCheckIn, setLoadingCheckIn] = useState(false);
  const [checkingIn, setCheckingIn] = useState(false);

  const loadCheckInStat = useCallback(async () => {
    if (!session) {
      setCheckInStat(null);
      return;
    }
    setLoadingCheckIn(true);
    try {
      const stat = await ngaApi.fetchCheckInStat(session);
      setCheckInStat(stat);
    } catch {
      // ignore transient errors
    } finally {
      setLoadingCheckIn(false);
    }
  }, [session]);

  useFocusEffect(
    useCallback(() => {
      loadCheckInStat();
    }, [loadCheckInStat])
  );

  const handleCheckIn = async () => {
    if (!session) {
      Alert.alert('请先登录', '每日签到需要先登录 NGA 账号。', [
        { text: '取消', style: 'cancel' },
        { text: '去登录', onPress: () => router.push('/login') },
      ]);
      return;
    }
    setCheckingIn(true);
    try {
      const res = await ngaApi.performCheckIn(session);
      if (res.stat) {
        setCheckInStat(res.stat);
      } else {
        setCheckInStat((prev) =>
          prev
            ? {
                ...prev,
                checkedInToday: true,
                sum: res.alreadyCheckedIn ? prev.sum : prev.sum + 1,
                continued: res.alreadyCheckedIn ? prev.continued : prev.continued + 1,
              }
            : { continued: 1, sum: 1, lastTime: Math.floor(Date.now() / 1000), checkedInToday: true }
        );
      }
      Alert.alert(res.alreadyCheckedIn ? '今日已签到' : '签到成功', res.message);
    } catch (err) {
      Alert.alert('签到失败', err instanceof Error ? err.message : '请稍后重试');
    } finally {
      setCheckingIn(false);
    }
  };

  const copperTotal = checkInStat?.moneyCopper ?? profile?.money ?? 0;
  const goldCoins = Math.floor(copperTotal / 10000);
  const silverCoins = Math.floor((copperTotal % 10000) / 100);
  const copperCoins = copperTotal % 100;

  const handleLogout = () => {
    Alert.alert('退出登录', '确定要退出当前 NGA 账号吗？本地历史浏览记录仍会保留。', [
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
      contentContainerStyle={styles.content}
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
                <Text style={[styles.userName, { color: palette.text }]}>
                  {profile?.username || session.username || `UID ${session.uid}`}
                </Text>
                <Text style={[styles.userSub, { color: palette.textSecondary }]}>
                  UID: {session.uid}
                  {profile?.group ? ` · ${profile.group}` : ''}
                  {profile?.ipLoc ? ` · IP属地: ${profile.ipLoc}` : ''}
                </Text>
              </View>
              <Pressable onPress={refreshProfile} hitSlop={8}>
                <Ionicons name="refresh-outline" size={20} color={palette.textMuted} />
              </Pressable>
            </View>

            <View style={[styles.statsRow, { borderTopColor: palette.border }]}>
              <View style={styles.statItem}>
                <Text style={[styles.statValue, { color: palette.text }]}>
                  {profile?.posts ?? '-'}
                </Text>
                <Text style={[styles.statLabel, { color: palette.textMuted }]}>发帖数</Text>
              </View>
              <View style={styles.statItem}>
                <Text style={[styles.statValue, { color: palette.text }]}>
                  {profile?.rvrc !== undefined ? (profile.rvrc / 10).toFixed(1) : '-'}
                </Text>
                <Text style={[styles.statLabel, { color: palette.textMuted }]}>威望</Text>
              </View>
              <View style={styles.statItem}>
                <Text style={[styles.statValue, { color: palette.text }]}>
                  {history.length}
                </Text>
                <Text style={[styles.statLabel, { color: palette.textMuted }]}>本地历史</Text>
              </View>
              <View style={styles.statItem}>
                <Text style={[styles.statValue, { color: palette.text }]}>
                  {pinnedBoards.length}
                </Text>
                <Text style={[styles.statLabel, { color: palette.textMuted }]}>收藏版面</Text>
              </View>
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
            </View>

            <Pressable
              disabled={checkingIn || Boolean(checkInStat?.checkedInToday)}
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
                <ActivityIndicator size="small" color={palette.accentText} />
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
                  {checkInStat?.checkedInToday ? '已签到' : '签到'}
                </Text>
              )}
            </Pressable>
          </View>
        </View>
      ) : null}

      {/* Theme Selector */}
      <View
        style={[
          styles.card,
          getCardShadow(palette, 'sm'),
          { backgroundColor: palette.card, borderColor: palette.glassBorder },
        ]}
      >
        <Text style={[styles.sectionTitle, textOutline, { color: palette.text }]}>阅读配色主题</Text>
        <View style={styles.themeRow}>
          {(
            [
              { key: 'auto', label: '跟随系统', icon: 'phone-portrait-outline' },
              { key: 'light', label: '浅色猫娘', icon: 'sunny-outline' },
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
          icon="globe-outline"
          title="打开 NGA 网页原站"
          subtitle="https://bbs.nga.cn · 客户端 v1.0.9"
          onPress={() => WebBrowser.openBrowserAsync('https://bbs.nga.cn').catch(() => undefined)}
        />
      </View>
    </ScrollView>
  );
}

function MenuRow({
  icon,
  title,
  subtitle,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  subtitle: string;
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
        <Text style={[styles.menuTitle, getTextOutlineStyle(palette, 'subtle'), { color: palette.text }]}>{title}</Text>
        <Text style={[styles.menuSub, getTextOutlineStyle(palette, 'subtle'), { color: palette.textMuted }]}>{subtitle}</Text>
      </View>
      <Ionicons name="chevron-forward" size={18} color={palette.textMuted} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: {
    padding: 12,
    paddingBottom: 102,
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
    fontWeight: '600',
  },
  menuSub: {
    fontSize: 12,
  },
});
