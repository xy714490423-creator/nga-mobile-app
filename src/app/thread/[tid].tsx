import { Ionicons } from '@expo/vector-icons';
import { Image as ExpoImage } from 'expo-image';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Dimensions,
  type FlatList as RNFlatList,
  Modal,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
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
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BBCodeRenderer } from '@/components/BBCodeRenderer';
import { ImageViewerModal } from '@/components/ImageViewerModal';
import { getCardShadow } from '@/constants/ngaTheme';
import { useApp } from '@/context/AppContext';
import { extractImagesFromBbNodes, parseBbCode } from '@/services/bbcodeParser';
import { ngaApi } from '@/services/ngaApi';
import { formatNgaTime, resolveSwipePageTarget } from '@/services/ngaJson';
import type { NgaPostItem, NgaThreadDetailResult } from '@/types/nga';

function formatClientLabel(raw?: string): string {
  if (!raw) return '';
  const trimmed = raw.trim();
  if (!trimmed || /^\d+\s*\/?$/.test(trimmed)) return '';
  return trimmed.replace(/^\d+\s+/, '').trim();
}

function cleanHonorLabel(raw?: string): string {
  if (!raw) return '';
  return raw.replace(/^\d{6,}\s+/, '').trim();
}

export default function ThreadDetailScreen() {
  const params = useLocalSearchParams<{
    tid: string;
    pid?: string;
    page?: string;
    subject?: string;
    forumName?: string;
  }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { session, palette, recordHistory } = useApp();

  const tid = Number(params.tid || 0);
  const initialPid = params.pid ? Number(params.pid) : undefined;
  const initialPage = params.page ? Math.max(1, Number(params.page) || 1) : 1;

  const listRef = useRef<RNFlatList<NgaPostItem>>(null);
  const [detail, setDetail] = useState<NgaThreadDetailResult | null>(null);
  const [page, setPage] = useState(initialPage);
  const [onlyOp, setOnlyOp] = useState(false);
  const [isFavorited, setIsFavorited] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [targetPid, setTargetPid] = useState<number | undefined>(initialPid);

  const [jumpModalVisible, setJumpModalVisible] = useState(false);
  const [jumpInput, setJumpInput] = useState('');
  const [viewerVisible, setViewerVisible] = useState(false);
  const [viewerIndex, setViewerIndex] = useState(0);
  const [voteDeltas, setVoteDeltas] = useState<Record<number, number>>({});

  // Auto-hiding floating HUD state
  const hudAnim = useRef(new Animated.Value(1)).current;
  const hudVisibleRef = useRef(true);
  const [hudVisible, setHudVisible] = useState(true);
  const lastScrollYRef = useRef(0);
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const jumpModalOpenRef = useRef(false);

  // Horizontal swipe pagination indicator
  const [swipeHint, setSwipeHint] = useState<{
    direction: 'next' | 'prev';
    ready: boolean;
    atBoundary: boolean;
  } | null>(null);
  const swipeHintRef = useRef<{
    direction: 'next' | 'prev';
    ready: boolean;
    atBoundary: boolean;
  } | null>(null);

  const clearIdleTimer = useCallback(() => {
    if (idleTimerRef.current) {
      clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
  }, []);

  const hideHud = useCallback(() => {
    clearIdleTimer();
    if (!hudVisibleRef.current) return;
    hudVisibleRef.current = false;
    setHudVisible(false);
    Animated.timing(hudAnim, {
      toValue: 0,
      duration: 210,
      useNativeDriver: true,
    }).start();
  }, [clearIdleTimer, hudAnim]);

  const scheduleIdleHide = useCallback(
    (delayMs = 2200) => {
      clearIdleTimer();
      if (jumpModalOpenRef.current) return;
      idleTimerRef.current = setTimeout(() => {
        hideHud();
      }, delayMs);
    },
    [clearIdleTimer, hideHud]
  );

  const showHud = useCallback(
    (autoHide = true) => {
      if (!hudVisibleRef.current) {
        hudVisibleRef.current = true;
        setHudVisible(true);
        Animated.timing(hudAnim, {
          toValue: 1,
          duration: 190,
          useNativeDriver: true,
        }).start();
      }
      if (autoHide) {
        scheduleIdleHide(2200);
      } else {
        clearIdleTimer();
      }
    },
    [clearIdleTimer, hudAnim, scheduleIdleHide]
  );

  useEffect(() => {
    jumpModalOpenRef.current = jumpModalVisible;
    if (jumpModalVisible) {
      showHud(false);
    } else if (hudVisibleRef.current) {
      scheduleIdleHide(2000);
    }
  }, [jumpModalVisible, scheduleIdleHide, showHud]);

  useEffect(() => {
    scheduleIdleHide(2400);
    return () => clearIdleTimer();
  }, [clearIdleTimer, scheduleIdleHide]);

  const loadThread = useCallback(
    async (opts: { targetPage?: number | 'e'; pidQuery?: number; opFilter?: boolean }) => {
      setLoading(true);
      setErrorMsg(null);
      try {
        const res = await ngaApi.fetchThreadDetail({
          tid,
          pid: opts.pidQuery,
          page: opts.pidQuery ? undefined : opts.targetPage ?? 1,
          authorid: opts.opFilter && detail?.authorid ? detail.authorid : undefined,
          session,
        });
        setDetail(res);
        setPage(res.currentPage);

        if (res.tid > 0 && res.subject) {
          recordHistory({
            tid: res.tid,
            fid: res.fid,
            forumName: res.forumName || params.forumName || 'NGA论坛',
            subject: res.subject,
            author: res.author,
            authorid: res.authorid,
            replies: res.replies,
            lastReadPage: res.currentPage,
            visitedAt: Date.now(),
          });
        }

        if (opts.pidQuery) {
          const idx = res.posts.findIndex((p) => p.pid === opts.pidQuery);
          if (idx >= 0) {
            setTimeout(() => {
              listRef.current?.scrollToIndex({ index: idx, animated: true, viewPosition: 0.1 });
            }, 250);
          }
        } else {
          lastScrollYRef.current = 0;
          listRef.current?.scrollToOffset({ offset: 0, animated: false });
        }
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : '加载帖子失败');
      } finally {
        setLoading(false);
      }
    },
    [tid, session, detail?.authorid, params.forumName, recordHistory]
  );

  useEffect(() => {
    if (initialPid && !params.page) {
      loadThread({ pidQuery: initialPid });
    } else {
      loadThread({ targetPage: initialPage });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tid, initialPid]);

  // Collect all images across current page posts for smooth gallery modal navigation
  const allPageImages = useMemo(() => {
    if (!detail) return [];
    const urls: string[] = [];
    const seen = new Set<string>();
    for (const post of detail.posts) {
      const parsed = parseBbCode(post.content, detail.attachBaseUrl);
      for (const u of extractImagesFromBbNodes(parsed)) {
        if (!seen.has(u)) {
          seen.add(u);
          urls.push(u);
        }
      }
      for (const a of post.attachs) {
        if (a.type === 'img' && !seen.has(a.url)) {
          seen.add(a.url);
          urls.push(a.url);
        }
      }
    }
    return urls;
  }, [detail]);

  const handleImagePress = useCallback(
    (url: string) => {
      const idx = allPageImages.indexOf(url);
      setViewerIndex(idx >= 0 ? idx : 0);
      setViewerVisible(true);
    },
    [allPageImages]
  );

  const handleToggleFavorite = async () => {
    if (!session) {
      Alert.alert('需要登录', '收藏帖子需要先登录 NGA 账号，是否前往登录？', [
        { text: '取消', style: 'cancel' },
        { text: '去登录', onPress: () => router.push('/login') },
      ]);
      return;
    }
    try {
      if (isFavorited) {
        await ngaApi.removeFavoriteThread(session, tid, 0, 1);
        setIsFavorited(false);
        Alert.alert('已取消收藏', '已从默认收藏夹移除该帖。');
      } else {
        await ngaApi.addFavoriteThread(session, tid, 0, '1');
        setIsFavorited(true);
        Alert.alert('收藏成功', '已添加到默认收藏夹。');
      }
    } catch (err) {
      Alert.alert('操作失败', err instanceof Error ? err.message : '收藏操作失败');
    }
  };

  const handleToggleOnlyOp = () => {
    if (!detail?.authorid) return;
    const next = !onlyOp;
    setOnlyOp(next);
    setTargetPid(undefined);
    loadThread({ targetPage: 1, opFilter: next });
  };

  const handleVote = async (post: NgaPostItem, value: 1 | -1) => {
    if (!session) {
      Alert.alert('需要登录', '点赞/点踩需要登录 NGA 账号。');
      return;
    }
    try {
      const delta = await ngaApi.votePost(session, post.tid, post.pid, value);
      setVoteDeltas((prev) => ({
        ...prev,
        [post.pid]: (prev[post.pid] || 0) + (delta || value),
      }));
    } catch (err) {
      Alert.alert('评分失败', err instanceof Error ? err.message : '操作失败');
    }
  };

  const handleReplyFloor = (post?: NgaPostItem) => {
    if (!session) {
      Alert.alert('需要登录', '回复帖子需要先登录 NGA 账号，是否前往登录？', [
        { text: '取消', style: 'cancel' },
        { text: '去登录', onPress: () => router.push('/login') },
      ]);
      return;
    }
    router.push({
      pathname: '/compose',
      params: {
        action: post && post.pid > 0 ? 'quote' : 'reply',
        tid: String(tid),
        pid: post && post.pid > 0 ? String(post.pid) : '',
        fid: String(detail?.fid || 0),
        subject: detail?.subject || params.subject || '',
        quoteAuthor: post?.author || '',
        quoteContent: post?.content || '',
      },
    });
  };

  const goPage = useCallback(
    (nextPage: number | 'e') => {
      setTargetPid(undefined);
      showHud(true);
      loadThread({ targetPage: nextPage, opFilter: onlyOp });
    },
    [loadThread, onlyOp, showHud]
  );

  const totalPages = detail?.totalPages || 1;

  const pagerRef = useRef({ page, totalPages, loading, goPage });
  pagerRef.current = { page, totalPages, loading, goPage };

  const swipeOffsetAnim = useRef(new Animated.Value(0)).current;
  const swipeStartXRef = useRef(0);

  const resetSwipeVisual = useCallback(() => {
    swipeHintRef.current = null;
    setSwipeHint(null);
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
      const clamped = Math.max(-44, Math.min(44, dx * 0.35));
      swipeOffsetAnim.setValue(clamped);

      if (Math.abs(dx) < 16) return;
      const { page: cur, totalPages: total } = pagerRef.current;
      const direction: 'next' | 'prev' = dx < 0 ? 'next' : 'prev';
      const atBoundary = direction === 'next' ? cur >= total : cur <= 1;
      const ready = !atBoundary && Math.abs(dx) >= 56;
      const prev = swipeHintRef.current;
      if (
        !prev ||
        prev.direction !== direction ||
        prev.ready !== ready ||
        prev.atBoundary !== atBoundary
      ) {
        const nextHint = { direction, ready, atBoundary };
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
      const { page: cur, totalPages: total, loading: busy, goPage: navigate } = pagerRef.current;
      if (busy) return;
      const target = resolveSwipePageTarget(e.translationX, e.velocityX / 1000, cur, total);
      if (target !== null) {
        navigate(target);
      }
    },
    [resetSwipeVisual]
  );

  const swipePanConfig = useMemo(
    () => ({
      disableReanimated: true as const,
      runOnJS: true,
      activeOffsetX: [-16, 16] as [number, number],
      failOffsetY: [-18, 18] as [number, number],
      onBegin: handleSwipeBegin,
      onUpdate: handleSwipeUpdate,
      onDeactivate: handleSwipeDeactivate,
      onFinalize: resetSwipeVisual,
    }),
    [handleSwipeBegin, handleSwipeUpdate, handleSwipeDeactivate, resetSwipeVisual]
  );

  const swipeGesture = usePanGesture(swipePanConfig);

  const handleListScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      const y = e.nativeEvent.contentOffset.y;
      const dy = y - lastScrollYRef.current;
      lastScrollYRef.current = y;
      if (Math.abs(dy) < 4) return;
      if (dy > 6 && y > 24) {
        hideHud();
      } else if (dy < -6) {
        showHud(true);
      }
    },
    [hideHud, showHud]
  );

  const handleScrollSettle = useCallback(() => {
    if (hudVisibleRef.current) {
      scheduleIdleHide(2000);
    }
  }, [scheduleIdleHide]);

  return (
    <View style={[styles.container, { backgroundColor: palette.background }]}>
      <Stack.Screen
        options={{
          title: detail?.forumName || params.forumName || `帖子 #${tid}`,
          headerRight: () => (
            <View style={styles.headerActions}>
              <Pressable onPress={handleToggleOnlyOp} hitSlop={8}>
                <View
                  style={[
                    styles.headerTagBtn,
                    {
                      backgroundColor: onlyOp ? palette.accent : palette.surfaceAlt,
                      borderColor: onlyOp ? palette.accent : palette.border,
                    },
                  ]}
                >
                  <Text
                    style={{
                      fontSize: 11,
                      fontWeight: '700',
                      color: onlyOp ? palette.accentText : palette.textSecondary,
                    }}
                  >
                    只看楼主
                  </Text>
                </View>
              </Pressable>

              <Pressable onPress={handleToggleFavorite} hitSlop={8}>
                <Ionicons
                  name={isFavorited ? 'star' : 'star-outline'}
                  size={21}
                  color={isFavorited ? palette.gold : palette.text}
                />
              </Pressable>

              <Pressable
                onPress={() =>
                  WebBrowser.openBrowserAsync(
                    `https://bbs.nga.cn/read.php?tid=${tid}&page=${page}`
                  ).catch(() => undefined)
                }
                hitSlop={8}
              >
                <Ionicons name="open-outline" size={20} color={palette.text} />
              </Pressable>
            </View>
          ),
        }}
      />

      {loading && !detail ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={palette.accent} />
          <Text style={[styles.hintText, { color: palette.textMuted }]}>正在加载帖子内容…</Text>
        </View>
      ) : errorMsg && !detail ? (
        <View style={styles.center}>
          <Ionicons name="alert-circle-outline" size={42} color={palette.danger} />
          <Text style={[styles.hintText, { color: palette.textSecondary }]}>{errorMsg}</Text>
          <Pressable
            onPress={() => loadThread({ targetPage: page, opFilter: onlyOp })}
            style={[styles.retryBtn, { borderColor: palette.accent }]}
          >
            <Text style={{ color: palette.accent, fontWeight: '600' }}>重试</Text>
          </Pressable>
        </View>
      ) : (
        <GestureDetector gesture={swipeGesture}>
          <Animated.View
            style={[
              styles.container,
              { transform: [{ translateX: swipeOffsetAnim }] },
            ]}
          >
            <GHFlatList
              ref={listRef}
              simultaneousWith={swipeGesture}
              data={detail?.posts || []}
              keyExtractor={(item, idx) => `${item.pid}_${item.lou}_${idx}`}
              contentContainerStyle={[
                styles.listContent,
                { paddingBottom: Math.max(88, insets.bottom + 72) },
              ]}
              scrollEventThrottle={16}
              onScroll={handleListScroll}
              onScrollEndDrag={handleScrollSettle}
              onMomentumScrollEnd={handleScrollSettle}
              onScrollToIndexFailed={() => undefined}
              refreshControl={
                <GHRefreshControl
                  refreshing={refreshing}
                  onRefresh={async () => {
                    setRefreshing(true);
                    await loadThread({ targetPage: page, opFilter: onlyOp });
                    setRefreshing(false);
                  }}
                  tintColor={palette.accent}
                />
              }
          ListHeaderComponent={
            detail ? (
              <Pressable
                onPress={() => showHud(true)}
                style={[
                  styles.threadHeader,
                  { backgroundColor: palette.surface, borderBottomColor: palette.divider },
                ]}
              >
                <Text selectable style={[styles.threadTitle, { color: palette.text }]}>
                  {detail.subject}
                </Text>
                <View style={styles.threadMetaRow}>
                  <Text style={[styles.threadMeta, { color: palette.textSecondary }]}>
                    楼主: {detail.author} · {detail.replies} 回复 · TID {detail.tid}
                  </Text>
                  {onlyOp ? (
                    <Text style={[styles.opFilterTag, { color: palette.accent }]}>
                      已开启只看楼主
                    </Text>
                  ) : null}
                </View>
              </Pressable>
            ) : undefined
          }
          renderItem={({ item }) => {
            const isOp = detail ? item.authorid === detail.authorid : item.lou === 0;
            const isHighlighted = targetPid !== undefined && item.pid === targetPid;
            const inlineImgs = new Set(
              extractImagesFromBbNodes(parseBbCode(item.content, detail?.attachBaseUrl))
            );
            const extraImgs = item.attachs.filter(
              (a) => a.type === 'img' && !inlineImgs.has(a.url)
            );
            const totalRecommend = item.recommend + (voteDeltas[item.pid] || 0);

            return (
              <View
                style={[
                  styles.floorCard,
                  getCardShadow(palette, 'sm'),
                  {
                    backgroundColor: palette.card,
                    borderColor: isHighlighted ? palette.accent : palette.border,
                    borderWidth: isHighlighted ? 2 : StyleSheet.hairlineWidth,
                  },
                ]}
              >
                {/* Floor Header */}
                <View style={styles.floorHeader}>
                  {item.avatar ? (
                    <ExpoImage
                      source={{ uri: item.avatar, headers: { Referer: 'https://bbs.nga.cn/' } }}
                      style={styles.avatar}
                      contentFit="cover"
                      cachePolicy="memory-disk"
                    />
                  ) : (
                    <View
                      style={[styles.avatarFallback, { backgroundColor: palette.surfaceAlt }]}
                    >
                      <Text style={{ color: palette.textSecondary, fontWeight: '700', fontSize: 13 }}>
                        {item.author.slice(0, 1).toUpperCase()}
                      </Text>
                    </View>
                  )}

                  <View style={styles.floorAuthorBox}>
                    <View style={styles.authorNameLine}>
                      <Text style={[styles.authorName, { color: palette.text }]} numberOfLines={1}>
                        {item.author}
                      </Text>
                      {isOp ? (
                        <View style={[styles.opBadge, { backgroundColor: palette.badgeOp }]}>
                          <Text style={styles.opBadgeText}>楼主</Text>
                        </View>
                      ) : null}
                      {cleanHonorLabel(item.authorGroup) ? (
                        <Text style={[styles.groupTag, { color: palette.textMuted }]} numberOfLines={1}>
                          {cleanHonorLabel(item.authorGroup)}
                        </Text>
                      ) : null}
                    </View>
                    <Text style={[styles.floorSub, { color: palette.textMuted }]}>
                      {item.postdate || formatNgaTime(item.postTimestamp)}
                      {formatClientLabel(item.fromClient)
                        ? ` · ${formatClientLabel(item.fromClient)}`
                        : ''}
                    </Text>
                  </View>

                  <View style={[styles.louPill, { backgroundColor: palette.surfaceAlt }]}>
                    <Text style={[styles.louText, { color: palette.textSecondary }]}>
                      {item.lou === 0 ? '主楼' : `#${item.lou}`}
                    </Text>
                  </View>
                </View>

                {/* Floor Body */}
                <View style={styles.floorBody}>
                  {item.content ? (
                    <BBCodeRenderer
                      content={item.content}
                      attachBaseUrl={detail?.attachBaseUrl}
                      onImagePress={handleImagePress}
                      onThreadPress={(nextTid, nextPid) => {
                        router.push({
                          pathname: '/thread/[tid]',
                          params: {
                            tid: String(nextTid),
                            pid: nextPid ? String(nextPid) : '',
                          },
                        });
                      }}
                    />
                  ) : (
                    <Text style={[styles.emptyContent, { color: palette.textMuted }]}>
                      (该楼层正文为空或仅包含贴条)
                    </Text>
                  )}

                  {/* Un-inlined Attachments */}
                  {extraImgs.map((att, ai) => (
                    <Pressable
                      key={`att_${item.pid}_${ai}`}
                      onPress={() => handleImagePress(att.url)}
                      style={[
                        styles.extraImgWrap,
                        {
                          borderColor: palette.border,
                          backgroundColor: palette.isDark ? '#2B2621' : 'rgba(0,0,0,0.03)',
                        },
                      ]}
                    >
                      <ExpoImage
                        source={{ uri: att.url, headers: { Referer: 'https://bbs.nga.cn/' } }}
                        style={styles.extraImg}
                        contentFit="contain"
                        cachePolicy="memory-disk"
                        transition={120}
                      />
                    </Pressable>
                  ))}

                  {/* Edit / Moderation info */}
                  {item.alterinfo ? (
                    <Text style={[styles.alterText, { color: palette.textMuted }]}>
                      {item.alterinfo}
                    </Text>
                  ) : null}
                </View>

                {/* Floor Comments (贴条) */}
                {item.comments.length > 0 ? (
                  <View
                    style={[
                      styles.commentsBox,
                      { backgroundColor: palette.surfaceAlt, borderColor: palette.border },
                    ]}
                  >
                    <Text style={[styles.commentsTitle, { color: palette.textSecondary }]}>
                      贴条评论 ({item.comments.length})
                    </Text>
                    {item.comments.map((cm, ci) => (
                      <View
                        key={`cm_${cm.pid}_${ci}`}
                        style={[styles.commentRow, { borderTopColor: palette.border }]}
                      >
                        <Text style={[styles.commentAuthor, { color: palette.accent }]}>
                          {cm.author} · {cm.postdate}
                        </Text>
                        <BBCodeRenderer
                          content={cm.content}
                          attachBaseUrl={detail?.attachBaseUrl}
                          onImagePress={handleImagePress}
                          compact
                        />
                      </View>
                    ))}
                  </View>
                ) : null}

                {/* Floor Actions */}
                <View style={[styles.floorFooter, { borderTopColor: palette.border }]}>
                  <View style={styles.voteGroup}>
                    <Pressable
                      onPress={() => handleVote(item, 1)}
                      style={[styles.floorActionBtn, { backgroundColor: palette.surfaceAlt }]}
                    >
                      <Ionicons name="thumbs-up-outline" size={14} color={palette.textSecondary} />
                      <Text style={[styles.floorActionText, { color: palette.textSecondary }]}>
                        {totalRecommend}
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() => handleVote(item, -1)}
                      style={[styles.floorActionBtn, { backgroundColor: palette.surfaceAlt }]}
                    >
                      <Ionicons name="thumbs-down-outline" size={14} color={palette.textMuted} />
                    </Pressable>
                  </View>

                  <Pressable
                    onPress={() => handleReplyFloor(item)}
                    style={[styles.floorActionBtn, { backgroundColor: palette.accentSoft }]}
                  >
                    <Ionicons name="chatbox-ellipses-outline" size={14} color={palette.accent} />
                    <Text style={[styles.floorActionText, { color: palette.accent }]}>
                      {item.lou === 0 ? '回复主题' : `回复 #${item.lou}`}
                    </Text>
                  </Pressable>
                </View>
              </View>
            );
          }}
        />
          </Animated.View>
        </GestureDetector>
      )}

      {/* Live Horizontal Swipe Paging Feedback Pill */}
      {swipeHint ? (
        <View pointerEvents="none" style={styles.swipeHintOverlay}>
          <View
            style={[
              styles.swipeHintPill,
              getCardShadow(palette, 'md'),
              {
                backgroundColor: swipeHint.ready
                  ? palette.accent
                  : palette.isDark
                    ? 'rgba(34, 29, 25, 0.94)'
                    : 'rgba(255, 251, 241, 0.96)',
                borderColor: swipeHint.ready ? palette.accent : palette.border,
              },
            ]}
          >
            <Ionicons
              name={
                swipeHint.atBoundary
                  ? 'ban-outline'
                  : swipeHint.direction === 'next'
                    ? 'chevron-forward-circle-outline'
                    : 'chevron-back-circle-outline'
              }
              size={16}
              color={swipeHint.ready ? palette.accentText : palette.textSecondary}
            />
            <Text
              style={[
                styles.swipeHintText,
                { color: swipeHint.ready ? palette.accentText : palette.text },
              ]}
            >
              {swipeHint.atBoundary
                ? swipeHint.direction === 'next'
                  ? '已经是最后一页'
                  : '已经是第 1 页'
                : swipeHint.direction === 'next'
                  ? swipeHint.ready
                    ? `松手进入第 ${page + 1} 页`
                    : `左滑翻至第 ${page + 1} 页`
                  : swipeHint.ready
                    ? `松手返回第 ${page - 1} 页`
                    : `右滑返回第 ${page - 1} 页`}
            </Text>
          </View>
        </View>
      ) : null}

      {/* Auto-Hiding Floating Pagination Capsule & Reply FAB */}
      <Animated.View
        pointerEvents={hudVisible ? 'box-none' : 'none'}
        style={[
          styles.floatingHudWrap,
          {
            bottom: Math.max(16, insets.bottom + 12),
            opacity: hudAnim,
            transform: [
              {
                translateY: hudAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [30, 0],
                }),
              },
              {
                scale: hudAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [0.95, 1],
                }),
              },
            ],
          },
        ]}
      >
        <View
          style={[
            styles.floatingCapsule,
            {
              backgroundColor: palette.isDark
                ? 'rgba(36, 31, 27, 0.95)'
                : 'rgba(255, 251, 241, 0.96)',
              borderColor: palette.border,
              shadowColor: palette.shadowColor,
            },
          ]}
        >
          <Pressable
            disabled={page <= 1 || loading}
            onPress={() => goPage(page - 1)}
            hitSlop={6}
            style={({ pressed }) => [
              styles.capsuleArrowBtn,
              {
                backgroundColor: pressed ? palette.surfaceAlt : 'transparent',
                opacity: page <= 1 ? 0.28 : 1,
              },
            ]}
          >
            <Ionicons name="chevron-back" size={18} color={palette.text} />
          </Pressable>

          <View style={[styles.capsuleDivider, { backgroundColor: palette.divider }]} />

          <Pressable
            onPress={() => {
              setJumpInput(String(page));
              setJumpModalVisible(true);
            }}
            style={({ pressed }) => [
              styles.capsulePageBtn,
              { backgroundColor: pressed ? palette.surfaceAlt : 'transparent' },
            ]}
          >
            {loading && detail ? (
              <ActivityIndicator size="small" color={palette.accent} />
            ) : (
              <View style={styles.capsulePageRow}>
                <Text style={[styles.capsulePageCurrent, { color: palette.accent }]}>{page}</Text>
                <Text style={[styles.capsulePageSep, { color: palette.textMuted }]}>/</Text>
                <Text style={[styles.capsulePageTotal, { color: palette.textSecondary }]}>
                  {totalPages}
                </Text>
              </View>
            )}
          </Pressable>

          <View style={[styles.capsuleDivider, { backgroundColor: palette.divider }]} />

          <Pressable
            disabled={page >= totalPages || loading}
            onPress={() => goPage(page + 1)}
            hitSlop={6}
            style={({ pressed }) => [
              styles.capsuleArrowBtn,
              {
                backgroundColor: pressed ? palette.surfaceAlt : 'transparent',
                opacity: page >= totalPages ? 0.28 : 1,
              },
            ]}
          >
            <Ionicons name="chevron-forward" size={18} color={palette.text} />
          </Pressable>
        </View>

        <Pressable
          onPress={() => {
            showHud(true);
            handleReplyFloor(undefined);
          }}
          style={({ pressed }) => [
            styles.floatingReplyFab,
            {
              backgroundColor: palette.accent,
              borderColor: palette.isDark
                ? 'rgba(255, 255, 255, 0.14)'
                : 'rgba(255, 251, 241, 0.85)',
              shadowColor: palette.shadowColor,
              transform: [{ scale: pressed ? 0.94 : 1 }],
            },
          ]}
        >
          <Ionicons name="create-outline" size={20} color={palette.accentText} />
        </Pressable>
      </Animated.View>

      {/* Jump To Page Modal */}
      <Modal
        visible={jumpModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setJumpModalVisible(false)}
      >
        <Pressable style={styles.modalOverlay} onPress={() => setJumpModalVisible(false)}>
          <Pressable
            onPress={() => undefined}
            style={[
              styles.modalCard,
              { backgroundColor: palette.card, borderColor: palette.border },
            ]}
          >
            <Text style={[styles.modalTitle, { color: palette.text }]}>
              跳转到指定页 (1 - {totalPages})
            </Text>
            <TextInput
              value={jumpInput}
              onChangeText={setJumpInput}
              keyboardType="number-pad"
              autoFocus
              style={[
                styles.modalInput,
                { color: palette.text, borderColor: palette.border, backgroundColor: palette.background },
              ]}
            />
            <View style={styles.modalActions}>
              <Pressable
                onPress={() => {
                  setJumpModalVisible(false);
                  goPage(1);
                }}
                style={[styles.modalChip, { backgroundColor: palette.surfaceAlt }]}
              >
                <Text style={{ color: palette.textSecondary, fontWeight: '600' }}>首页</Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  setJumpModalVisible(false);
                  goPage('e');
                }}
                style={[styles.modalChip, { backgroundColor: palette.surfaceAlt }]}
              >
                <Text style={{ color: palette.textSecondary, fontWeight: '600' }}>末页</Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  const n = Math.max(1, Math.min(totalPages, Number(jumpInput) || 1));
                  setJumpModalVisible(false);
                  goPage(n);
                }}
                style={[styles.modalChip, { backgroundColor: palette.accent }]}
              >
                <Text style={{ color: palette.accentText, fontWeight: '700' }}>跳转</Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      <ImageViewerModal
        visible={viewerVisible}
        images={allPageImages}
        currentIndex={viewerIndex}
        onChangeIndex={setViewerIndex}
        onClose={() => setViewerVisible(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  headerTagBtn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
    gap: 12,
  },
  hintText: {
    fontSize: 14,
    textAlign: 'center',
  },
  retryBtn: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 18,
    paddingVertical: 8,
  },
  listContent: {
    paddingBottom: 24,
  },
  threadHeader: {
    paddingHorizontal: 14,
    paddingVertical: 14,
    borderBottomWidth: 1,
    marginBottom: 6,
    gap: 6,
  },
  threadTitle: {
    fontSize: 18,
    fontWeight: '800',
    lineHeight: 26,
  },
  threadMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  threadMeta: {
    fontSize: 12,
  },
  opFilterTag: {
    fontSize: 11,
    fontWeight: '700',
  },
  floorCard: {
    marginHorizontal: 10,
    marginVertical: 5,
    borderRadius: 14,
    padding: 13,
    gap: 10,
  },
  floorHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  avatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
  },
  avatarFallback: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  floorAuthorBox: {
    flex: 1,
    gap: 2,
  },
  authorNameLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  authorName: {
    fontSize: 14,
    fontWeight: '700',
    flexShrink: 1,
  },
  opBadge: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 4,
  },
  opBadgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '700',
  },
  groupTag: {
    fontSize: 11,
    flexShrink: 1,
  },
  floorSub: {
    fontSize: 11,
  },
  louPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  louText: {
    fontSize: 11,
    fontWeight: '700',
  },
  floorBody: {
    gap: 8,
  },
  emptyContent: {
    fontSize: 13,
    fontStyle: 'italic',
  },
  extraImgWrap: {
    borderRadius: 8,
    borderWidth: 1,
    overflow: 'hidden',
  },
  extraImg: {
    width: '100%',
    height: 220,
  },
  alterText: {
    fontSize: 11,
    fontStyle: 'italic',
  },
  commentsBox: {
    borderRadius: 10,
    borderWidth: 1,
    padding: 10,
    gap: 6,
  },
  commentsTitle: {
    fontSize: 12,
    fontWeight: '700',
  },
  commentRow: {
    borderTopWidth: 1,
    paddingTop: 6,
    gap: 3,
  },
  commentAuthor: {
    fontSize: 11,
    fontWeight: '700',
  },
  floorFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    paddingTop: 8,
  },
  voteGroup: {
    flexDirection: 'row',
    gap: 8,
  },
  floorActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
  },
  floorActionText: {
    fontSize: 12,
    fontWeight: '600',
  },
  swipeHintOverlay: {
    position: 'absolute',
    top: '44%',
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: 20,
  },
  swipeHintPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 22,
    borderWidth: 1,
  },
  swipeHintText: {
    fontSize: 13,
    fontWeight: '700',
  },
  floatingHudWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 15,
  },
  floatingCapsule: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 46,
    borderRadius: 23,
    borderWidth: 1,
    paddingHorizontal: 5,
    elevation: 7,
    shadowOpacity: 0.14,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
  },
  capsuleArrowBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  capsuleDivider: {
    width: StyleSheet.hairlineWidth,
    height: 16,
  },
  capsulePageBtn: {
    minWidth: 74,
    height: 36,
    borderRadius: 18,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  capsulePageRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 3,
  },
  capsulePageCurrent: {
    fontSize: 14.5,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  capsulePageSep: {
    fontSize: 12,
    fontWeight: '600',
  },
  capsulePageTotal: {
    fontSize: 13,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  floatingReplyFab: {
    position: 'absolute',
    right: 18,
    width: 46,
    height: 46,
    borderRadius: 23,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 8,
    shadowOpacity: 0.18,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  modalCard: {
    width: '100%',
    maxWidth: 320,
    borderRadius: 14,
    borderWidth: 1,
    padding: 18,
    gap: 12,
  },
  modalTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  modalInput: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 16,
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
  },
  modalChip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
  },
});
