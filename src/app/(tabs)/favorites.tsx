import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Dimensions,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  FlatList as GHFlatList,
  GestureDetector,
  RefreshControl as GHRefreshControl,
  usePanGesture,
} from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AuthRequiredCard } from '@/components/AuthRequiredCard';
import { ThreadRow } from '@/components/ThreadRow';
import { getCardShadow, getTextOutlineStyle } from '@/constants/ngaTheme';
import { ANDROID_SAFE_TEXT_PROPS } from '@/constants/textSafety';
import { useApp } from '@/context/AppContext';
import { computeHasMorePages, NgaApiError, ngaApi } from '@/services/ngaApi';
import { resolveCyclicSwipeIndex } from '@/services/ngaJson';
import type { NgaFavorFolder, NgaThreadItem } from '@/types/nga';
import { ngaAlert } from '@/services/ngaDialog';

export default function FavoritesScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { session, palette } = useApp();
  const textOutline = getTextOutlineStyle(palette, 'normal');
  const subtleOutline = getTextOutlineStyle(palette, 'subtle');
  const listBottomPad = 96 + Math.max(0, insets.bottom);

  const [folders, setFolders] = useState<NgaFavorFolder[]>([
    { id: '1', name: '默认收藏夹', isDefault: true },
  ]);
  const [selectedFolder, setSelectedFolder] = useState('1');
  const [threads, setThreads] = useState<NgaThreadItem[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [authExpired, setAuthExpired] = useState(false);

  const reqIdRef = useRef(0);
  const mountedRef = useRef(true);
  const loadingMoreRef = useRef(false);
  const threadsRef = useRef<NgaThreadItem[]>([]);
  const selectedFolderRef = useRef(selectedFolder);
  selectedFolderRef.current = selectedFolder;
  const foldersLoadedUidRef = useRef<string | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      reqIdRef.current += 1;
    };
  }, []);

  // Reset folder/thread state cleanly when account changes or logs out
  const sessionUid = session?.uid || null;
  const sessionUidRef = useRef(sessionUid);
  sessionUidRef.current = sessionUid;
  useEffect(() => {
    reqIdRef.current += 1;
    loadingMoreRef.current = false;
    foldersLoadedUidRef.current = null;
    threadsRef.current = [];
    setThreads([]);
    setFolders([{ id: '1', name: '默认收藏夹', isDefault: true }]);
    setSelectedFolder('1');
    setPage(1);
    setHasMore(false);
    setLoading(false);
    setLoadingMore(false);
    setRefreshing(false);
    setErrorMsg(null);
    setAuthExpired(false);
  }, [sessionUid]);

  // Spring-animated sliding pill behind folder chips + directional cyclic swipe transition
  const folderScrollRef = useRef<React.ComponentRef<typeof ScrollView> | null>(null);
  const chipLayoutsRef = useRef<Record<string, { x: number; width: number }>>({});
  const [layoutTick, setLayoutTick] = useState(0);
  const pillX = useRef(new Animated.Value(0)).current;
  const pillW = useRef(new Animated.Value(0)).current;
  const pillReadyRef = useRef(false);
  const listAnim = useRef(new Animated.Value(1)).current;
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

  useEffect(() => {
    const rect = chipLayoutsRef.current[selectedFolder];
    if (!rect || rect.width <= 0) return;
    folderScrollRef.current?.scrollTo({
      x: Math.max(0, rect.x - 24),
      animated: true,
    });
    if (!pillReadyRef.current) {
      pillReadyRef.current = true;
      pillX.setValue(rect.x);
      pillW.setValue(rect.width);
    } else {
      Animated.parallel([
        Animated.spring(pillX, {
          toValue: rect.x,
          stiffness: 290,
          damping: 25,
          mass: 0.72,
          useNativeDriver: false,
        }),
        Animated.spring(pillW, {
          toValue: rect.width,
          stiffness: 290,
          damping: 25,
          mass: 0.72,
          useNativeDriver: false,
        }),
      ]).start();
    }
  }, [selectedFolder, layoutTick, pillX, pillW]);

  const animateListSwitch = useCallback(() => {
    listAnim.setValue(0);
    Animated.timing(listAnim, {
      toValue: 1,
      duration: 200,
      useNativeDriver: true,
    }).start();
  }, [listAnim]);

  const loadFavorites = useCallback(
    async (
      folderId: string,
      targetPage: number,
      append: boolean,
      options?: { isRefresh?: boolean; fetchFolders?: boolean }
    ) => {
      if (!session) return;
      if (append && loadingMoreRef.current) return;

      const reqId = ++reqIdRef.current;
      if (append) {
        loadingMoreRef.current = true;
        setLoadingMore(true);
      } else {
        loadingMoreRef.current = false;
        setLoadingMore(false);
        if (!options?.isRefresh) {
          setLoading(true);
        }
      }
      setErrorMsg(null);
      setAuthExpired(false);

      try {
        const shouldFetchFolders =
          !append &&
          targetPage === 1 &&
          (options?.fetchFolders || foldersLoadedUidRef.current !== session.uid);

        if (shouldFetchFolders) {
          const list = await ngaApi.fetchFavoriteFolders(session);
          if (!mountedRef.current || reqId !== reqIdRef.current) return;
          foldersLoadedUidRef.current = session.uid;
          setFolders(list);
          if (!list.some((f) => f.id === folderId) && list[0]) {
            // Switch to the valid first folder and let the single focus effect load it once
            setSelectedFolder(list[0].id);
            return;
          }
        }

        const res = await ngaApi.fetchFavoriteThreads(session, folderId, targetPage);
        if (!mountedRef.current || reqId !== reqIdRef.current) return;

        const incomingSeen = new Set<number>();
        const dedupedIncoming = res.threads.filter((x) => {
          if (incomingSeen.has(x.tid)) return false;
          incomingSeen.add(x.tid);
          return true;
        });

        let nextThreads: NgaThreadItem[];
        let addedUniqueCount: number;
        if (!append) {
          nextThreads = dedupedIncoming;
          addedUniqueCount = dedupedIncoming.length;
        } else {
          const existing = new Set(threadsRef.current.map((x) => x.tid));
          const fresh = dedupedIncoming.filter((x) => !existing.has(x.tid));
          addedUniqueCount = fresh.length;
          nextThreads = [...threadsRef.current, ...fresh];
        }

        threadsRef.current = nextThreads;
        setThreads(nextThreads);
        setPage(targetPage);
        setHasMore(
          computeHasMorePages(
            res.threads.length,
            res.perPage,
            targetPage,
            res.totalRows,
            append ? addedUniqueCount : undefined
          )
        );
      } catch (err) {
        if (!mountedRef.current || reqId !== reqIdRef.current) return;
        if (err instanceof NgaApiError && err.isAuthError) {
          setAuthExpired(true);
        }
        setErrorMsg(err instanceof Error ? err.message : '加载收藏夹失败');
      } finally {
        if (mountedRef.current && reqId === reqIdRef.current) {
          setLoading(false);
          setLoadingMore(false);
          loadingMoreRef.current = false;
        }
      }
    },
    [session]
  );

  const switchToFolder = useCallback(
    (targetFolderId: string, explicitDir?: 1 | -1) => {
      if (targetFolderId === selectedFolder) return;
      const curIdx = folders.findIndex((f) => f.id === selectedFolder);
      const nextIdx = folders.findIndex((f) => f.id === targetFolderId);
      slideDirRef.current = explicitDir ?? (nextIdx >= curIdx ? 1 : -1);
      reqIdRef.current += 1;
      loadingMoreRef.current = false;
      threadsRef.current = [];
      setThreads([]);
      setPage(1);
      setHasMore(false);
      setLoadingMore(false);
      setErrorMsg(null);
      setSelectedFolder(targetFolderId);
      animateListSwitch();
    },
    [selectedFolder, folders, animateListSwitch]
  );

  const swipeStateRef = useRef({
    folders,
    selectedFolder,
    switchToFolder,
  });
  swipeStateRef.current = { folders, selectedFolder, switchToFolder };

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
      const { folders: list, selectedFolder: curId } = swipeStateRef.current;
      if (list.length <= 1) return;
      const screenW = Dimensions.get('window').width;
      if (swipeStartXRef.current < 18 || swipeStartXRef.current > screenW - 18) return;
      const dx = e.translationX;
      const clamped = Math.max(-42, Math.min(42, dx * 0.32));
      swipeOffsetAnim.setValue(clamped);

      if (Math.abs(dx) < 16) return;
      const curIdx = Math.max(0, list.findIndex((f) => f.id === curId));
      const direction: 1 | -1 = dx < 0 ? 1 : -1;
      const nextIdx =
        direction === 1
          ? (curIdx + 1) % list.length
          : (curIdx - 1 + list.length) % list.length;
      const targetLabel = list[nextIdx]?.name || '';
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
      const { folders: list, selectedFolder: curId, switchToFolder: goFolder } = swipeStateRef.current;
      if (list.length <= 1) return;
      const screenW = Dimensions.get('window').width;
      if (swipeStartXRef.current < 18 || swipeStartXRef.current > screenW - 18) return;
      const curIdx = Math.max(0, list.findIndex((f) => f.id === curId));
      const resolved = resolveCyclicSwipeIndex(
        e.translationX,
        e.velocityX / 1000,
        curIdx,
        list.length
      );
      if (resolved && list[resolved.nextIndex]) {
        goFolder(list[resolved.nextIndex].id, resolved.direction);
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
        loadFavorites(selectedFolder, 1, false);
      }
      return () => {
        reqIdRef.current += 1;
        loadingMoreRef.current = false;
      };
    }, [session, selectedFolder, loadFavorites])
  );

  if (!session) {
    return (
      <AuthRequiredCard
        title="登录后查看收藏夹"
        description="登录你的 NGA 账号后，即可同步查看与管理你在各收藏夹中保存的主题与回复。"
        iconName="star-outline"
      />
    );
  }

  if (authExpired) {
    return (
      <AuthRequiredCard
        title="登录凭证已失效"
        description={errorMsg || '请重新登录 NGA 账号以访问收藏夹。'}
        iconName="refresh-circle-outline"
      />
    );
  }

  const handleRemove = (item: NgaThreadItem) => {
    const targetUid = session.uid;
    const targetFolder = selectedFolder;
    const targetPage = page;
    ngaAlert('取消收藏', `确定将《${item.subject}》从收藏夹移除吗？`, [
      { text: '取消', style: 'cancel' },
      {
        text: '移除',
        style: 'destructive',
        onPress: async () => {
          try {
            await ngaApi.removeFavoriteThread(session, item.tid, 0, targetPage, targetFolder);
            if (
              mountedRef.current &&
              sessionUidRef.current === targetUid &&
              selectedFolderRef.current === targetFolder
            ) {
              const next = threadsRef.current.filter((x) => x.tid !== item.tid);
              threadsRef.current = next;
              setThreads(next);
            }
          } catch (err) {
            if (mountedRef.current) {
              ngaAlert('操作失败', err instanceof Error ? err.message : '移除收藏失败');
            }
          }
        },
      },
    ]);
  };

  return (
    <View style={[styles.container, { backgroundColor: palette.background }]}>
      {folders.length > 1 ? (
        <View style={[styles.folderBar, { backgroundColor: palette.surface, borderBottomColor: palette.divider }]}>
          <ScrollView
            ref={folderScrollRef}
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.folderRow}
          >
            {/* Spring-animated sliding active crimson pill */}
            <Animated.View
              pointerEvents="none"
              style={[
                styles.folderActivePill,
                {
                  backgroundColor: palette.accent,
                  left: pillX,
                  width: pillW,
                },
              ]}
            />
            {folders.map((f) => {
              const active = f.id === selectedFolder;
              return (
                <Pressable
                  key={f.id}
                  onLayout={(e) => {
                    const { x, width } = e.nativeEvent.layout;
                    const prev = chipLayoutsRef.current[f.id];
                    if (!prev || Math.abs(prev.x - x) > 1 || Math.abs(prev.width - width) > 1) {
                      chipLayoutsRef.current[f.id] = { x, width };
                      setLayoutTick((n) => n + 1);
                    }
                  }}
                  onPress={() => switchToFolder(f.id)}
                  style={[
                    styles.folderChip,
                    {
                      backgroundColor: active ? 'transparent' : palette.surfaceAlt,
                      borderColor: active ? 'transparent' : palette.glassBorder,
                    },
                  ]}
                >
                  <Text
                    {...ANDROID_SAFE_TEXT_PROPS}
                    style={[
                      styles.folderText,
                      { color: active ? palette.accentText : palette.textSecondary },
                    ]}
                  >
                    {f.name}
                    {f.count !== undefined ? ` (${f.count})` : ''}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      ) : null}

      <GestureDetector gesture={swipeGesture}>
      <Animated.View
        style={[
          styles.animatedBody,
          {
            opacity: listAnim,
            transform: [
              {
                translateX: Animated.add(
                  listAnim.interpolate({
                    inputRange: [0, 1],
                    outputRange: [slideDirRef.current * 22, 0],
                  }),
                  swipeOffsetAnim
                ),
              },
            ],
          },
        ]}
      >
        {loading && threads.length === 0 ? (
          <View style={styles.center}>
            <View style={[styles.emptyPill, { backgroundColor: palette.card, borderColor: palette.glassBorder }]}>
              <ActivityIndicator size="large" color={palette.accent} />
              <Text {...ANDROID_SAFE_TEXT_PROPS} style={[styles.hintText, subtleOutline, { color: palette.textSecondary }]}>
                正在加载收藏夹…
              </Text>
            </View>
          </View>
        ) : (
          <GHFlatList
            data={threads}
            keyExtractor={(item) => String(item.tid)}
            contentContainerStyle={[
              threads.length === 0 ? styles.emptyList : styles.listContent,
              { paddingBottom: listBottomPad },
            ]}
            refreshControl={
              <GHRefreshControl
                refreshing={refreshing}
                onRefresh={async () => {
                  if (refreshing) return;
                  setRefreshing(true);
                  try {
                    await loadFavorites(selectedFolder, 1, false, {
                      isRefresh: true,
                      fetchFolders: true,
                    });
                  } finally {
                    if (mountedRef.current) setRefreshing(false);
                  }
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
                    params: { tid: String(item.tid), subject: item.subject },
                  })
                }
                onRemove={() => handleRemove(item)}
                removeLabel="取消收藏"
              />
            )}
            ListEmptyComponent={
              <View style={styles.center}>
                <View style={[styles.emptyPill, { backgroundColor: palette.card, borderColor: palette.glassBorder }]}>
                  <Ionicons name="star-outline" size={34} color={palette.textSecondary} />
                  <Text style={[styles.hintText, textOutline, { color: palette.text }]}>
                    {errorMsg || '当前收藏夹还没有收藏任何帖子'}
                  </Text>
                </View>
              </View>
            }
            ListFooterComponent={
              hasMore ? (
                <Pressable
                  disabled={loadingMore || refreshing}
                  onPress={() => loadFavorites(selectedFolder, page + 1, true)}
                  style={[
                    styles.loadMoreBtn,
                    {
                      backgroundColor: palette.card,
                      borderColor: palette.glassBorder,
                      opacity: loadingMore || refreshing ? 0.65 : 1,
                    },
                  ]}
                >
                  {loadingMore ? (
                    <ActivityIndicator size="small" color={palette.accent} />
                  ) : (
                    <Text style={[styles.loadMoreText, subtleOutline, { color: palette.accent }]}>
                      加载下一页
                    </Text>
                  )}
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
              numberOfLines={1}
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
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  folderBar: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingVertical: 8,
  },
  folderRow: {
    paddingHorizontal: 12,
    gap: 8,
    position: 'relative',
    alignItems: 'center',
  },
  folderActivePill: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    borderRadius: 16,
    zIndex: 1,
  },
  folderChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
    zIndex: 2,
  },
  folderText: {
    fontSize: 13,
    fontWeight: '700',
    paddingHorizontal: 2,
  },
  animatedBody: {
    flex: 1,
  },
  listContent: {
    paddingVertical: 8,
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
    padding: 32,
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
    left: 20,
    right: 20,
    alignItems: 'center',
    zIndex: 25,
  },
  swipeHintPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    maxWidth: '90%',
    paddingHorizontal: 15,
    paddingVertical: 9,
    borderRadius: 20,
    borderWidth: 1.2,
  },
  swipeHintText: {
    fontSize: 12.5,
    fontWeight: '700',
    paddingHorizontal: 2,
    flexShrink: 1,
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
});
