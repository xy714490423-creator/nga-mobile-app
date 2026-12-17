import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Dimensions,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  FlatList as GHFlatList,
  GestureDetector,
  RefreshControl as GHRefreshControl,
  usePanGesture,
} from 'react-native-gesture-handler';

import { AuthRequiredCard } from '@/components/AuthRequiredCard';
import { GlassSurface } from '@/components/GlassSurface';
import { ThreadRow } from '@/components/ThreadRow';
import { getCardShadow, getTextOutlineStyle } from '@/constants/ngaTheme';
import { ANDROID_SAFE_TEXT_PROPS } from '@/constants/textSafety';
import { useApp } from '@/context/AppContext';
import { computeHasMorePages, NgaApiError, ngaApi } from '@/services/ngaApi';
import { formatNgaTime, resolveCyclicSwipeIndex } from '@/services/ngaJson';
import type { NgaPmThread, NgaReplyNotification, NgaThreadItem } from '@/types/nga';
import { ngaAlert } from '@/services/ngaDialog';

type MsgTab = 'repliesToMe' | 'pms' | 'myReplies' | 'myThreads';

const SEG_TABS: Array<{ key: MsgTab; label: string }> = [
  { key: 'repliesToMe', label: '回复我' },
  { key: 'pms', label: '私信' },
  { key: 'myReplies', label: '我回复的' },
  { key: 'myThreads', label: '我发布的' },
];

export default function MessagesScreen() {
  const router = useRouter();
  const {
    session,
    palette,
    notiReadTs,
    markNotificationsRead,
    syncUnreadCountFromItems,
  } = useApp();
  const textOutline = getTextOutlineStyle(palette, 'normal');
  const subtleOutline = getTextOutlineStyle(palette, 'subtle');

  const [activeTab, setActiveTab] = useState<MsgTab>('repliesToMe');
  const [notifications, setNotifications] = useState<NgaReplyNotification[]>([]);
  const [pmThreads, setPmThreads] = useState<NgaPmThread[]>([]);
  const [myThreads, setMyThreads] = useState<NgaThreadItem[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [authExpired, setAuthExpired] = useState(false);

  // New PM modal state
  const [newPmVisible, setNewPmVisible] = useState(false);
  const [pmTo, setPmTo] = useState('');
  const [pmSubject, setPmSubject] = useState('');
  const [pmContent, setPmContent] = useState('');
  const [sendingPm, setSendingPm] = useState(false);

  // Spring animated segmented indicator + directional content transition + cyclic swipe
  const [trackWidth, setTrackWidth] = useState(0);
  const segX = useRef(new Animated.Value(0)).current;
  const segReadyRef = useRef(false);
  const contentAnim = useRef(new Animated.Value(1)).current;
  const slideDirRef = useRef<1 | -1>(1);
  const swipeOffsetAnim = useRef(new Animated.Value(0)).current;
  const swipeStartXRef = useRef(0);
  const [swipeHint, setSwipeHint] = useState<{
    direction: 1 | -1;
    targetLabel: string;
    ready: boolean;
  } | null>(null);
  const swipeHintRef = useRef<{
    direction: 1 | -1;
    targetLabel: string;
    ready: boolean;
  } | null>(null);

  const activeIdx = SEG_TABS.findIndex((t) => t.key === activeTab);
  const segWidth = trackWidth > 6 ? (trackWidth - 6) / SEG_TABS.length : 0;

  useEffect(() => {
    if (segWidth <= 0) return;
    const targetX = activeIdx * segWidth;
    if (!segReadyRef.current) {
      segReadyRef.current = true;
      segX.setValue(targetX);
    } else {
      Animated.spring(segX, {
        toValue: targetX,
        stiffness: 300,
        damping: 26,
        mass: 0.7,
        useNativeDriver: true,
      }).start();
    }
  }, [activeIdx, segWidth, segX]);

  const animateContentSwitch = useCallback(() => {
    contentAnim.setValue(0);
    Animated.timing(contentAnim, {
      toValue: 1,
      duration: 210,
      useNativeDriver: true,
    }).start();
  }, [contentAnim]);

  const loadData = useCallback(
    async (tab: MsgTab, targetPage = 1, append = false) => {
      if (!session) return;
      if (!append) setLoading(true);
      setErrorMsg(null);
      setAuthExpired(false);

      try {
        if (tab === 'repliesToMe') {
          const res = await ngaApi.fetchNotifications(session);
          const merged = [...res.replies, ...res.approbations, ...res.pms].sort(
            (a, b) => b.timestamp - a.timestamp
          );
          setNotifications(merged);
          syncUnreadCountFromItems(merged.map((m) => m.timestamp));
          setHasMore(false);
        } else if (tab === 'pms') {
          const res = await ngaApi.fetchPmList(session, targetPage);
          setPage(targetPage);
          setHasMore(res.hasNextPage);
          setPmThreads((prev) => {
            if (!append) return res.threads;
            const seen = new Set(prev.map((x) => x.mid));
            return [...prev, ...res.threads.filter((x) => !seen.has(x.mid))];
          });
        } else if (tab === 'myReplies') {
          const res = await ngaApi.fetchMyReplies(session, targetPage);
          setPage(targetPage);
          setHasMore(computeHasMorePages(res.threads.length, res.perPage, targetPage, res.totalRows));
          setMyThreads((prev) => {
            if (!append) return res.threads;
            const seen = new Set(prev.map((x) => `${x.tid}_${x.replySnippet?.pid || 0}`));
            return [
              ...prev,
              ...res.threads.filter((x) => !seen.has(`${x.tid}_${x.replySnippet?.pid || 0}`)),
            ];
          });
        } else {
          const res = await ngaApi.fetchMyThreads(session, targetPage);
          setPage(targetPage);
          setHasMore(computeHasMorePages(res.threads.length, res.perPage, targetPage, res.totalRows));
          setMyThreads((prev) => {
            if (!append) return res.threads;
            const seen = new Set(prev.map((x) => x.tid));
            return [...prev, ...res.threads.filter((x) => !seen.has(x.tid))];
          });
        }
      } catch (err) {
        if (err instanceof NgaApiError && err.isAuthError) {
          setAuthExpired(true);
        }
        setErrorMsg(err instanceof Error ? err.message : '加载消息失败');
      } finally {
        setLoading(false);
      }
    },
    [session, syncUnreadCountFromItems]
  );

  const handleSwitchTab = useCallback(
    (nextTab: MsgTab, nextIdx: number, explicitDir?: 1 | -1) => {
      if (nextTab === activeTab) return;
      slideDirRef.current = explicitDir ?? (nextIdx >= activeIdx ? 1 : -1);
      setActiveTab(nextTab);
      animateContentSwitch();
      loadData(nextTab, 1, false);
    },
    [activeTab, activeIdx, animateContentSwitch, loadData]
  );

  const swipeStateRef = useRef({
    activeIdx,
    handleSwitchTab,
  });
  swipeStateRef.current = { activeIdx, handleSwitchTab };

  const resetSwipeVisual = useCallback(() => {
    if (swipeHintRef.current !== null) {
      swipeHintRef.current = null;
      setSwipeHint(null);
    }
    Animated.spring(swipeOffsetAnim, {
      toValue: 0,
      useNativeDriver: true,
      speed: 24,
      bounciness: 4,
    }).start();
  }, [swipeOffsetAnim]);

  const handleSwipeBegin = useCallback((e: { absoluteX: number }) => {
    swipeStartXRef.current = e.absoluteX;
  }, []);

  const handleSwipeUpdate = useCallback(
    (e: { translationX: number }) => {
      const screenW = Dimensions.get('window').width;
      if (swipeStartXRef.current < 18 || swipeStartXRef.current > screenW - 18) return;
      const dx = e.translationX;
      const clamped = Math.max(-42, Math.min(42, dx * 0.32));
      swipeOffsetAnim.setValue(clamped);

      if (Math.abs(dx) < 16) return;
      const cur = swipeStateRef.current.activeIdx;
      const direction: 1 | -1 = dx < 0 ? 1 : -1;
      const nextIdx =
        direction === 1
          ? (cur + 1) % SEG_TABS.length
          : (cur - 1 + SEG_TABS.length) % SEG_TABS.length;
      const targetLabel = SEG_TABS[nextIdx].label;
      const ready = Math.abs(dx) >= 52;
      const prev = swipeHintRef.current;
      if (
        !prev ||
        prev.direction !== direction ||
        prev.targetLabel !== targetLabel ||
        prev.ready !== ready
      ) {
        const nextHint = { direction, targetLabel, ready };
        swipeHintRef.current = nextHint;
        setSwipeHint(nextHint);
      }
    },
    [swipeOffsetAnim]
  );

  const handleSwipeDeactivate = useCallback(
    (e: { translationX: number; velocityX: number; canceled: boolean }) => {
      resetSwipeVisual();
      if (e.canceled) return;
      const screenW = Dimensions.get('window').width;
      if (swipeStartXRef.current < 18 || swipeStartXRef.current > screenW - 18) return;
      const { activeIdx: cur, handleSwitchTab: switchTab } = swipeStateRef.current;
      const resolved = resolveCyclicSwipeIndex(
        e.translationX,
        e.velocityX / 1000,
        cur,
        SEG_TABS.length
      );
      if (resolved) {
        const target = SEG_TABS[resolved.nextIndex];
        switchTab(target.key, resolved.nextIndex, resolved.direction);
      }
    },
    [resetSwipeVisual]
  );

  const swipePanConfig = useMemo(
    () => ({
      disableReanimated: true as const,
      runOnJS: true,
      activeOffsetX: [-18, 18] as [number, number],
      failOffsetY: [-18, 18] as [number, number],
      onBegin: handleSwipeBegin,
      onUpdate: handleSwipeUpdate,
      onDeactivate: handleSwipeDeactivate,
      onFinalize: resetSwipeVisual,
    }),
    [handleSwipeBegin, handleSwipeUpdate, handleSwipeDeactivate, resetSwipeVisual]
  );

  const swipeGesture = usePanGesture(swipePanConfig);

  useFocusEffect(
    useCallback(() => {
      if (session) {
        loadData(activeTab, 1, false);
      }
    }, [session, activeTab, loadData])
  );

  if (!session) {
    return (
      <AuthRequiredCard
        title="登录后查看回复与私信"
        description="登录 NGA 账号后，可在此集中查看「回复通知」、「站内私信（短消息）」以及「我回复的 / 发布的主题」。"
        iconName="chatbubbles-outline"
      />
    );
  }

  if (authExpired) {
    return (
      <AuthRequiredCard
        title="登录凭证已失效"
        description={errorMsg || '请重新登录 NGA 账号以同步最新回复与私信。'}
        iconName="refresh-circle-outline"
      />
    );
  }

  const handleMarkAllRead = () => {
    markNotificationsRead();
  };

  const handleClearServerNoti = () => {
    ngaAlert('清空服务器提醒', '确定要清空 NGA 服务器上的未读提醒列表吗？', [
      { text: '取消', style: 'cancel' },
      {
        text: '清空',
        style: 'destructive',
        onPress: async () => {
          try {
            await ngaApi.clearNotifications(session);
            setNotifications([]);
            markNotificationsRead();
          } catch (err) {
            ngaAlert('操作失败', err instanceof Error ? err.message : '清空失败');
          }
        },
      },
    ]);
  };

  const handleSendNewPm = async () => {
    if (!pmTo.trim() || !pmSubject.trim() || !pmContent.trim()) {
      ngaAlert('请填写完整', '收件人（UID或用户名）、标题和内容均不能为空。');
      return;
    }
    setSendingPm(true);
    try {
      const msg = await ngaApi.sendNewPm({
        session,
        to: pmTo,
        subject: pmSubject,
        content: pmContent,
      });
      setNewPmVisible(false);
      setPmTo('');
      setPmSubject('');
      setPmContent('');
      ngaAlert('发送成功', msg);
      loadData('pms', 1, false);
    } catch (err) {
      ngaAlert('发送私信失败', err instanceof Error ? err.message : '请稍后重试');
    } finally {
      setSendingPm(false);
    }
  };

  const slideDir = slideDirRef.current;
  const unreadPmCount = pmThreads.filter((p) => p.isUnread).length;

  return (
    <View style={[styles.container, { backgroundColor: palette.background }]}>
      {/* Spring-Animated Liquid Glass Segmented Tabs */}
      <View
        style={[
          styles.tabBar,
          { backgroundColor: palette.surface, borderBottomColor: palette.divider },
        ]}
      >
        <View
          style={[styles.segTrack, { backgroundColor: palette.surfaceAlt }]}
          onLayout={(e) => {
            const w = e.nativeEvent.layout.width;
            if (w > 0 && Math.abs(w - trackWidth) > 1) setTrackWidth(w);
          }}
        >
          {segWidth > 0 ? (
            <Animated.View
              pointerEvents="none"
              style={[
                styles.segSlider,
                getCardShadow(palette, 'sm'),
                {
                  width: segWidth,
                  backgroundColor: palette.card,
                  borderColor: palette.glassBorder,
                  transform: [{ translateX: segX }],
                },
              ]}
            />
          ) : null}

          {SEG_TABS.map((tab, idx) => {
            const active = activeTab === tab.key;
            return (
              <Pressable
                key={tab.key}
                onPress={() => handleSwitchTab(tab.key, idx)}
                style={styles.segBtn}
              >
                <View style={styles.segLabelRow}>
                  <Text
                    {...ANDROID_SAFE_TEXT_PROPS}
                    style={[
                      styles.segText,
                      {
                        color: active ? palette.accent : palette.textSecondary,
                        fontWeight: active ? '700' : '500',
                      },
                    ]}
                    numberOfLines={1}
                  >
                    {tab.label}
                  </Text>
                  {tab.key === 'pms' && unreadPmCount > 0 ? (
                    <View style={styles.miniDot} />
                  ) : null}
                </View>
              </Pressable>
            );
          })}
        </View>
      </View>

      {/* Contextual Action Bar */}
      {activeTab === 'repliesToMe' && notifications.length > 0 ? (
        <View style={[styles.notiActions, { backgroundColor: palette.glassBg, borderBottomColor: palette.divider }]}>
          <Pressable onPress={handleMarkAllRead} style={styles.notiActionBtn}>
            <Ionicons name="checkmark-done-outline" size={16} color={palette.accent} />
            <Text style={[styles.notiActionText, subtleOutline, { color: palette.accent }]}>全部标为已读</Text>
          </Pressable>
          <Pressable onPress={handleClearServerNoti} style={styles.notiActionBtn}>
            <Ionicons name="trash-outline" size={15} color={palette.textMuted} />
            <Text style={[styles.notiActionText, subtleOutline, { color: palette.textMuted }]}>清空通知</Text>
          </Pressable>
        </View>
      ) : activeTab === 'pms' ? (
        <View style={[styles.notiActions, { backgroundColor: palette.glassBg, borderBottomColor: palette.divider }]}>
          <Text style={[styles.pmHintText, subtleOutline, { color: palette.textSecondary }]}>
            站内短消息会话 ({pmThreads.length})
          </Text>
          <Pressable
            onPress={() => setNewPmVisible(true)}
            style={[styles.newPmBtn, { backgroundColor: palette.accent }]}
          >
            <Ionicons name="create-outline" size={14} color={palette.accentText} />
            <Text style={[styles.newPmBtnText, { color: palette.accentText }]}>发私信</Text>
          </Pressable>
        </View>
      ) : null}

      {/* Animated Tab Body with Cyclic Left/Right Swipe */}
      <GestureDetector gesture={swipeGesture}>
      <Animated.View
        style={[
          styles.animatedBody,
          {
            opacity: contentAnim,
            transform: [
              {
                translateX: Animated.add(
                  contentAnim.interpolate({
                    inputRange: [0, 1],
                    outputRange: [slideDir * 22, 0],
                  }),
                  swipeOffsetAnim
                ),
              },
            ],
          },
        ]}
      >
        {loading &&
        (activeTab === 'repliesToMe'
          ? notifications.length === 0
          : activeTab === 'pms'
            ? pmThreads.length === 0
            : myThreads.length === 0) ? (
          <View style={styles.center}>
            <View style={[styles.emptyPill, { backgroundColor: palette.card, borderColor: palette.glassBorder }]}>
              <ActivityIndicator size="large" color={palette.accent} />
              <Text {...ANDROID_SAFE_TEXT_PROPS} style={[styles.hintText, subtleOutline, { color: palette.textSecondary }]}>
                正在加载…
              </Text>
            </View>
          </View>
        ) : activeTab === 'repliesToMe' ? (
          <GHFlatList
            data={notifications}
            keyExtractor={(item) => item.id}
            contentContainerStyle={notifications.length === 0 ? styles.emptyList : styles.listContent}
            refreshControl={
              <GHRefreshControl
                refreshing={refreshing}
                onRefresh={async () => {
                  setRefreshing(true);
                  await loadData('repliesToMe', 1, false);
                  setRefreshing(false);
                }}
                colors={[palette.accent]}
                progressBackgroundColor={palette.surface}
                tintColor={palette.accent}
              />
            }
            renderItem={({ item }) => {
              const isUnread = item.timestamp > notiReadTs;
              const kindLabel =
                item.kind === 'reply'
                  ? '回复了你'
                  : item.kind === 'approbation'
                    ? '赞了你的发言'
                    : '发送了私信';
              return (
                <Pressable
                  onPress={() => {
                    if (item.timestamp > notiReadTs) {
                      markNotificationsRead(item.timestamp);
                    }
                    if (item.kind === 'pm' && item.tid > 0) {
                      router.push({
                        pathname: '/pm/[mid]',
                        params: { mid: String(item.tid), subject: item.threadSubject },
                      });
                    } else if (item.tid > 0) {
                      router.push({
                        pathname: '/thread/[tid]',
                        params: {
                          tid: String(item.tid),
                          pid: item.replyPid ? String(item.replyPid) : '',
                          page: String(item.page || 1),
                          subject: item.threadSubject,
                        },
                      });
                    }
                  }}
                  style={({ pressed }) => [
                    styles.notiCard,
                    getCardShadow(palette, 'sm'),
                    {
                      backgroundColor: pressed ? palette.surfaceAlt : palette.card,
                      borderColor: isUnread ? palette.accent : palette.glassBorder,
                    },
                  ]}
                >
                  <View style={styles.notiTop}>
                    <View style={styles.notiAuthorRow}>
                      {isUnread ? (
                        <View style={[styles.unreadDot, { backgroundColor: palette.accent }]} />
                      ) : null}
                      <Pressable
                        disabled={item.kind === 'approbation' || !item.authorId || item.authorId <= 0}
                        onPress={(e) => {
                          e.stopPropagation();
                          if (item.authorId > 0 && item.kind !== 'approbation') {
                            router.push({
                              pathname: '/user/[uid]',
                              params: {
                                uid: String(item.authorId),
                                username: item.authorName,
                              },
                            });
                          }
                        }}
                        hitSlop={6}
                      >
                        <Text style={[styles.notiAuthor, subtleOutline, { color: palette.accent }]}>
                          {item.kind === 'approbation' ? '有坛友' : item.authorName}
                        </Text>
                      </Pressable>
                      <Text style={[styles.notiVerb, subtleOutline, { color: palette.textSecondary }]}>
                        {kindLabel}
                      </Text>
                    </View>
                    <Text style={[styles.notiTime, subtleOutline, { color: palette.textMuted }]}>
                      {formatNgaTime(item.timestamp)}
                    </Text>
                  </View>

                  <Text style={[styles.notiSubject, textOutline, { color: palette.text }]} numberOfLines={2}>
                    {item.threadSubject}
                  </Text>

                  {item.kind === 'pm' ? (
                    <Text style={[styles.notiFoot, subtleOutline, { color: palette.accent }]}>
                      点击进入私信对话
                    </Text>
                  ) : item.page > 1 || item.replyPid > 0 ? (
                    <Text style={[styles.notiFoot, subtleOutline, { color: palette.textMuted }]}>
                      点击直达第 {item.page} 页 {item.replyPid ? `#${item.replyPid}` : ''}
                    </Text>
                  ) : null}
                </Pressable>
              );
            }}
            ListEmptyComponent={
              <View style={styles.center}>
                <View style={[styles.emptyPill, { backgroundColor: palette.card, borderColor: palette.glassBorder }]}>
                  <Ionicons name="notifications-off-outline" size={34} color={palette.textSecondary} />
                  <Text style={[styles.hintText, textOutline, { color: palette.text }]}>
                    {errorMsg || '暂时没有收到新的回复通知'}
                  </Text>
                </View>
              </View>
            }
          />
        ) : activeTab === 'pms' ? (
          <GHFlatList
            data={pmThreads}
            keyExtractor={(item) => `pm_${item.mid}`}
            contentContainerStyle={pmThreads.length === 0 ? styles.emptyList : styles.listContent}
            refreshControl={
              <GHRefreshControl
                refreshing={refreshing}
                onRefresh={async () => {
                  setRefreshing(true);
                  await loadData('pms', 1, false);
                  setRefreshing(false);
                }}
                colors={[palette.accent]}
                progressBackgroundColor={palette.surface}
                tintColor={palette.accent}
              />
            }
            renderItem={({ item }) => (
              <Pressable
                onPress={() =>
                  router.push({
                    pathname: '/pm/[mid]',
                    params: { mid: String(item.mid), subject: item.subject },
                  })
                }
                style={({ pressed }) => [
                  styles.notiCard,
                  getCardShadow(palette, 'sm'),
                  {
                    backgroundColor: pressed ? palette.surfaceAlt : palette.card,
                    borderColor: item.isUnread ? palette.accent : palette.glassBorder,
                  },
                ]}
              >
                <View style={styles.notiTop}>
                  <View style={styles.notiAuthorRow}>
                    {item.isUnread ? (
                      <View style={[styles.unreadDot, { backgroundColor: '#F03E2F' }]} />
                    ) : null}
                    <Ionicons name="mail-outline" size={14} color={palette.accent} />
                    <Pressable
                      disabled={(item.lastFromUid || item.fromUid) <= 0}
                      onPress={(e) => {
                        e.stopPropagation();
                        const targetUid = item.lastFromUid > 0 ? item.lastFromUid : item.fromUid;
                        if (targetUid > 0) {
                          router.push({
                            pathname: '/user/[uid]',
                            params: {
                              uid: String(targetUid),
                              username: item.lastFromUsername || item.fromUsername,
                            },
                          });
                        }
                      }}
                      hitSlop={6}
                      style={{ flexShrink: 1 }}
                    >
                      <Text style={[styles.notiAuthor, subtleOutline, { color: palette.accent }]} numberOfLines={1}>
                        {item.lastFromUsername}
                      </Text>
                    </Pressable>
                  </View>
                  <Text style={[styles.notiTime, subtleOutline, { color: palette.textMuted }]}>
                    {formatNgaTime(item.lastModify)}
                  </Text>
                </View>

                <Text style={[styles.notiSubject, textOutline, { color: palette.text }]} numberOfLines={2}>
                  {item.subject}
                </Text>

                <View style={styles.pmMetaRow}>
                  <Text style={[styles.notiFoot, subtleOutline, { color: palette.textMuted }]} numberOfLines={1}>
                    {item.participants.length > 0
                      ? `参与：${item.participants.slice(0, 3).join('、')}`
                      : `发起人：${item.fromUsername}`}
                  </Text>
                  <Text style={[styles.pmCountTag, subtleOutline, { color: palette.textSecondary }]}>
                    {item.postsCount} 条消息
                  </Text>
                </View>
              </Pressable>
            )}
            ListEmptyComponent={
              <View style={styles.center}>
                <View style={[styles.emptyPill, { backgroundColor: palette.card, borderColor: palette.glassBorder }]}>
                  <Ionicons name="mail-open-outline" size={34} color={palette.textSecondary} />
                  <Text style={[styles.hintText, textOutline, { color: palette.text }]}>
                    {errorMsg || '暂无站内私信会话'}
                  </Text>
                </View>
              </View>
            }
            ListFooterComponent={
              hasMore ? (
                <Pressable
                  onPress={() => loadData('pms', page + 1, true)}
                  style={[styles.loadMoreBtn, { backgroundColor: palette.card, borderColor: palette.glassBorder }]}
                >
                  <Text style={[styles.loadMoreText, subtleOutline, { color: palette.accent }]}>
                    加载更多私信
                  </Text>
                </Pressable>
              ) : undefined
            }
          />
        ) : (
          <GHFlatList
            data={myThreads}
            keyExtractor={(item, idx) => `${item.tid}_${item.replySnippet?.pid || 0}_${idx}`}
            contentContainerStyle={myThreads.length === 0 ? styles.emptyList : styles.listContent}
            refreshControl={
              <GHRefreshControl
                refreshing={refreshing}
                onRefresh={async () => {
                  setRefreshing(true);
                  await loadData(activeTab, 1, false);
                  setRefreshing(false);
                }}
                colors={[palette.accent]}
                progressBackgroundColor={palette.surface}
                tintColor={palette.accent}
              />
            }
            renderItem={({ item }) => (
              <ThreadRow
                item={item}
                onPress={() =>
                  router.push({
                    pathname: '/thread/[tid]',
                    params: {
                      tid: String(item.tid),
                      pid: item.replySnippet?.pid ? String(item.replySnippet.pid) : '',
                      subject: item.subject,
                    },
                  })
                }
              />
            )}
            ListEmptyComponent={
              <View style={styles.center}>
                <View style={[styles.emptyPill, { backgroundColor: palette.card, borderColor: palette.glassBorder }]}>
                  <Ionicons name="document-text-outline" size={34} color={palette.textSecondary} />
                  <Text style={[styles.hintText, textOutline, { color: palette.text }]}>
                    {errorMsg ||
                      (activeTab === 'myReplies' ? '还没有回复过任何帖子' : '还没有发布过主题')}
                  </Text>
                </View>
              </View>
            }
            ListFooterComponent={
              hasMore ? (
                <Pressable
                  onPress={() => loadData(activeTab, page + 1, true)}
                  style={[styles.loadMoreBtn, { backgroundColor: palette.card, borderColor: palette.glassBorder }]}
                >
                  <Text style={[styles.loadMoreText, subtleOutline, { color: palette.accent }]}>
                    加载下一页
                  </Text>
                </Pressable>
              ) : undefined
            }
          />
        )}
      </Animated.View>
      </GestureDetector>

      {/* Cyclic Swipe Target Feedback Pill */}
      {swipeHint ? (
        <View pointerEvents="none" style={styles.swipeHintOverlay}>
          <View
            style={[
              styles.swipeHintPill,
              getCardShadow(palette, 'glass'),
              {
                backgroundColor: palette.glassStrongBg,
                borderColor: swipeHint.ready ? palette.accent : palette.glassBorder,
              },
            ]}
          >
            {swipeHint.direction === -1 ? (
              <Ionicons
                name="chevron-back"
                size={16}
                color={swipeHint.ready ? palette.accent : palette.textSecondary}
              />
            ) : null}
            <Text
              {...ANDROID_SAFE_TEXT_PROPS}
              style={[
                styles.swipeHintText,
                { color: swipeHint.ready ? palette.accent : palette.text },
              ]}
            >
              {swipeHint.ready ? `松手切到「${swipeHint.targetLabel}」` : `继续滑动 → ${swipeHint.targetLabel}`}
            </Text>
            {swipeHint.direction === 1 ? (
              <Ionicons
                name="chevron-forward"
                size={16}
                color={swipeHint.ready ? palette.accent : palette.textSecondary}
              />
            ) : null}
          </View>
        </View>
      ) : null}

      {/* Compose New PM Modal */}
      <Modal
        visible={newPmVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setNewPmVisible(false)}
      >
        <Pressable style={styles.modalBackdrop} onPress={() => setNewPmVisible(false)}>
          <Pressable onPress={() => undefined} style={styles.modalHost}>
            <GlassSurface variant="floating" borderRadius={24} contentStyle={styles.modalInner}>
              <View style={styles.modalHeader}>
                <Text style={[styles.modalTitle, textOutline, { color: palette.text }]}>发起新私信</Text>
                <Pressable onPress={() => setNewPmVisible(false)} hitSlop={8}>
                  <Ionicons name="close" size={20} color={palette.textSecondary} />
                </Pressable>
              </View>

              <TextInput
                value={pmTo}
                onChangeText={setPmTo}
                placeholder="收件人 UID 或用户名（多人用空格分隔）"
                placeholderTextColor={palette.textMuted}
                style={[
                  styles.modalInput,
                  { backgroundColor: palette.glassBg, borderColor: palette.glassBorder, color: palette.text },
                ]}
              />
              <TextInput
                value={pmSubject}
                onChangeText={setPmSubject}
                placeholder="私信标题"
                placeholderTextColor={palette.textMuted}
                style={[
                  styles.modalInput,
                  { backgroundColor: palette.glassBg, borderColor: palette.glassBorder, color: palette.text },
                ]}
              />
              <TextInput
                value={pmContent}
                onChangeText={setPmContent}
                placeholder="输入私信正文内容…"
                placeholderTextColor={palette.textMuted}
                multiline
                textAlignVertical="top"
                style={[
                  styles.modalTextarea,
                  { backgroundColor: palette.glassBg, borderColor: palette.glassBorder, color: palette.text },
                ]}
              />

              <Pressable
                disabled={sendingPm}
                onPress={handleSendNewPm}
                style={[
                  styles.modalSendBtn,
                  { backgroundColor: palette.accent, opacity: sendingPm ? 0.6 : 1 },
                ]}
              >
                {sendingPm ? (
                  <ActivityIndicator size="small" color={palette.accentText} />
                ) : (
                  <Text style={[styles.modalSendText, { color: palette.accentText }]}>发送私信</Text>
                )}
              </Pressable>
            </GlassSurface>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  tabBar: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  segTrack: {
    flexDirection: 'row',
    borderRadius: 14,
    padding: 3,
    position: 'relative',
  },
  segSlider: {
    position: 'absolute',
    top: 3,
    bottom: 3,
    left: 3,
    borderRadius: 11,
    borderWidth: StyleSheet.hairlineWidth,
  },
  segBtn: {
    flex: 1,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  },
  segLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  segText: {
    fontSize: 12.5,
    paddingHorizontal: 2,
  },
  miniDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#F03E2F',
  },
  notiActions: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  notiActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  notiActionText: {
    fontSize: 12,
    fontWeight: '700',
  },
  pmHintText: {
    fontSize: 12,
    fontWeight: '700',
  },
  newPmBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 14,
  },
  newPmBtnText: {
    fontSize: 12,
    fontWeight: '700',
  },
  animatedBody: {
    flex: 1,
  },
  listContent: {
    paddingVertical: 6,
    paddingBottom: 94,
  },
  emptyList: {
    flexGrow: 1,
    paddingBottom: 94,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 28,
    gap: 10,
  },
  emptyPill: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    paddingVertical: 18,
    borderRadius: 20,
    borderWidth: 1,
    gap: 8,
  },
  hintText: {
    fontSize: 14,
    textAlign: 'center',
    fontWeight: '500',
  },
  swipeHintOverlay: {
    position: 'absolute',
    top: '44%',
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: 25,
  },
  swipeHintPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 15,
    paddingVertical: 9,
    borderRadius: 20,
    borderWidth: 1.2,
  },
  swipeHintText: {
    fontSize: 12.5,
    fontWeight: '700',
    paddingHorizontal: 2,
  },
  notiCard: {
    marginHorizontal: 12,
    marginVertical: 5,
    borderRadius: 18,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 6,
  },
  notiTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  notiAuthorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 1,
  },
  unreadDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  notiAuthor: {
    fontSize: 13,
    fontWeight: '700',
    flexShrink: 1,
  },
  notiVerb: {
    fontSize: 12,
  },
  notiTime: {
    fontSize: 11,
  },
  notiSubject: {
    fontSize: 14.5,
    fontWeight: '700',
    lineHeight: 20,
  },
  notiFoot: {
    fontSize: 11.5,
    flexShrink: 1,
  },
  pmMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  pmCountTag: {
    fontSize: 11,
    fontWeight: '700',
  },
  loadMoreBtn: {
    margin: 14,
    paddingVertical: 12,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: 'center',
  },
  loadMoreText: {
    fontSize: 14,
    fontWeight: '700',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(8, 7, 12, 0.48)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  modalHost: {
    width: '100%',
    maxWidth: 360,
  },
  modalInner: {
    padding: 18,
    gap: 11,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: '800',
  },
  modalInput: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 14,
  },
  modalTextarea: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    minHeight: 110,
  },
  modalSendBtn: {
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  modalSendText: {
    fontSize: 14,
    fontWeight: '800',
  },
});
