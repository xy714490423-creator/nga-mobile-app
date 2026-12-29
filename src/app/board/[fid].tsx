import { Ionicons } from '@expo/vector-icons';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  FlatList as GHFlatList,
  RefreshControl as GHRefreshControl,
} from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BoardIcon } from '@/components/BoardIcon';
import { CatgirlBackdrop } from '@/components/CatgirlBackdrop';
import { GlassSurface } from '@/components/GlassSurface';
import { ThreadRow } from '@/components/ThreadRow';
import { getTextOutlineStyle } from '@/constants/ngaTheme';
import { ANDROID_SAFE_TEXT_PROPS } from '@/constants/textSafety';
import { useApp } from '@/context/AppContext';
import { computeHasMorePages, ngaApi } from '@/services/ngaApi';
import { ngaStorage } from '@/services/storage';
import type { NgaHotDays, NgaHotWindowMatch, NgaSubForum, NgaThreadItem } from '@/types/nga';
import { ngaAlert } from '@/services/ngaDialog';

type FilterMode = 'lastpost' | 'postdate' | 'hot' | 'digest';

const HOT_PAGE_SIZE = 35;

const HOT_DAYS_OPTIONS: Array<{ days: NgaHotDays; label: string }> = [
  { days: 1, label: '24小时' },
  { days: 3, label: '近3日' },
  { days: 7, label: '近7日' },
];

export default function BoardScreen() {
  const params = useLocalSearchParams<{ fid: string; stid?: string; name?: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const {
    session,
    palette,
    isBoardPinned,
    togglePinBoard,
    recordVisitedBoard,
    postMutationSignal,
  } = useApp();
  const textOutline = getTextOutlineStyle(palette, 'normal');
  const subtleOutline = getTextOutlineStyle(palette, 'subtle');
  const lastHandledPostTsRef = useRef<number>(postMutationSignal?.ts || 0);

  const fid = params.fid || '';
  const stid = params.stid || '';
  const supportsHotMode = !stid && Boolean(fid) && fid !== '0';
  const boardFilterKey = stid ? `stid:${stid}` : `fid:${fid}`;
  const [boardName, setBoardName] = useState(params.name || (stid ? `合集 ${stid}` : `版面 ${fid}`));

  const [threads, setThreads] = useState<NgaThreadItem[]>([]);
  const [subForums, setSubForums] = useState<NgaSubForum[]>([]);
  const [hiddenSubKeys, setHiddenSubKeys] = useState<Set<string>>(new Set());
  const [subModalVisible, setSubModalVisible] = useState(false);
  const subFilterCustomizedRef = useRef(false);
  const subFilterBoardKeyRef = useRef(boardFilterKey);

  const [activeBoardKey, setActiveBoardKey] = useState(boardFilterKey);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [orderBy, setOrderBy] = useState<'lastpostdesc' | 'postdatedesc'>('lastpostdesc');
  const [recommendOnly, setRecommendOnly] = useState(false);
  const [hotMode, setHotMode] = useState(false);
  const [hotDays, setHotDays] = useState<NgaHotDays>(1);
  const [hotMatchedCount, setHotMatchedCount] = useState<number | null>(null);
  const [hotWindowMatch, setHotWindowMatch] = useState<NgaHotWindowMatch>('created');
  const [searchKey, setSearchKey] = useState('');
  const [activeQuery, setActiveQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [pinning, setPinning] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [errorIsAppend, setErrorIsAppend] = useState(false);
  const listRef = useRef<React.ComponentRef<typeof GHFlatList<NgaThreadItem>>>(null);
  const loadingMoreRef = useRef(false);
  const refreshingRef = useRef(false);
  const pinningRef = useRef(false);
  const loadedTidsRef = useRef<Set<number>>(new Set());
  const hotAllThreadsRef = useRef<NgaThreadItem[]>([]);
  const hotLoadedKeyRef = useRef<string | null>(null);
  const requestEpochRef = useRef(0);
  const sessionRef = useRef(session);
  sessionRef.current = session;

  // Visible-item lazy thumbnail enrichment for login-gated boards (e.g. fid=843 国际新闻)
  // where official app_api.php rejects cookie-only auth and returns no preview images.
  const thumbAttemptedRef = useRef<Set<number>>(new Set());
  const thumbQueueRef = useRef<number[]>([]);
  const activeThumbWorkersRef = useRef(0);
  const thumbEpochRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      thumbEpochRef.current += 1;
      thumbQueueRef.current = [];
    };
  }, []);

  const pumpThumbQueue = useCallback(() => {
    const MAX_WORKERS = 2;
    const epoch = thumbEpochRef.current;
    while (activeThumbWorkersRef.current < MAX_WORKERS && thumbQueueRef.current.length > 0) {
      const nextTid = thumbQueueRef.current.shift();
      if (!nextTid) continue;
      activeThumbWorkersRef.current += 1;
      ngaApi
        .fetchThreadPreviewThumbnails(nextTid, sessionRef.current)
        .then((hit) => {
          if (!mountedRef.current || thumbEpochRef.current !== epoch || !hit) return;
          setThreads((prev) => {
            let changed = false;
            const next = prev.map((t) => {
              if (t.tid !== nextTid || t.previewImages?.length) return t;
              changed = true;
              return {
                ...t,
                previewImages: hit.urls,
                totalImageCount: hit.total,
              };
            });
            return changed ? next : prev;
          });
        })
        .catch(() => undefined)
        .finally(() => {
          activeThumbWorkersRef.current = Math.max(0, activeThumbWorkersRef.current - 1);
          if (mountedRef.current && thumbQueueRef.current.length > 0) {
            pumpThumbQueue();
          }
        });
    }
  }, []);

  const enqueueLazyThumbnails = useCallback(
    (items: NgaThreadItem[]) => {
      let added = false;
      for (const item of items) {
        if (
          !item ||
          item.isCollection ||
          item.isForumMirror ||
          item.previewImages?.length ||
          (item.type & 8192) === 0 ||
          thumbAttemptedRef.current.has(item.tid)
        ) {
          continue;
        }
        thumbAttemptedRef.current.add(item.tid);
        thumbQueueRef.current.push(item.tid);
        added = true;
      }
      if (added) {
        pumpThumbQueue();
      }
    },
    [pumpThumbQueue]
  );

  const enqueueLazyThumbnailsRef = useRef(enqueueLazyThumbnails);
  enqueueLazyThumbnailsRef.current = enqueueLazyThumbnails;

  const viewabilityConfigRef = useRef({ itemVisiblePercentThreshold: 15 });
  const handleViewableItemsChangedRef = useRef(
    ({ viewableItems }: { viewableItems: Array<{ item?: unknown }> }) => {
      const items = viewableItems
        .map((v) => v.item as NgaThreadItem | undefined)
        .filter((x): x is NgaThreadItem => Boolean(x && typeof x.tid === 'number'));
      if (items.length > 0) {
        enqueueLazyThumbnailsRef.current(items);
      }
    }
  );

  // Spring-animated sliding indicator for 回复 / 新帖 / 热帖 / 精华 + list switch transition
  const filterMode: FilterMode =
    hotMode && supportsHotMode
      ? 'hot'
      : recommendOnly
        ? 'digest'
        : orderBy === 'postdatedesc'
          ? 'postdate'
          : 'lastpost';
  const filterOptions = useMemo<Array<{ key: FilterMode; label: string; icon?: 'flame' }>>(() => {
    if (supportsHotMode) {
      return [
        { key: 'lastpost', label: '回复' },
        { key: 'postdate', label: '新帖' },
        { key: 'hot', label: '热帖', icon: 'flame' },
        { key: 'digest', label: '精华' },
      ];
    }
    return [
      { key: 'lastpost', label: '最新回复' },
      { key: 'postdate', label: '最新发布' },
      { key: 'digest', label: '只看精华' },
    ];
  }, [supportsHotMode]);
  const chipModePrefix = supportsHotMode ? 'hot:' : 'std:';
  const chipRectsRef = useRef<Record<string, { x: number; width: number }>>({});
  const [chipTick, setChipTick] = useState(0);
  const pillX = useRef(new Animated.Value(0)).current;
  const pillW = useRef(new Animated.Value(0)).current;
  const pillReadyPrefixRef = useRef<string | null>(null);
  const [pillReadyPrefix, setPillReadyPrefix] = useState<string | null>(null);
  const isPillReady = pillReadyPrefix === chipModePrefix;
  const listAnim = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (activeBoardKey === boardFilterKey) return;
    requestEpochRef.current += 1;
    thumbEpochRef.current += 1;
    thumbQueueRef.current = [];
    thumbAttemptedRef.current = new Set();
    loadingMoreRef.current = false;
    loadedTidsRef.current = new Set();
    hotAllThreadsRef.current = [];
    hotLoadedKeyRef.current = null;
    subFilterBoardKeyRef.current = boardFilterKey;
    subFilterCustomizedRef.current = false;
    setBoardName(params.name || (stid ? `合集 ${stid}` : `版面 ${fid}`));
    setThreads([]);
    setSubForums([]);
    setHiddenSubKeys(new Set());
    setSubModalVisible(false);
    setPage(1);
    setHasMore(false);
    setHotMode(false);
    setHotDays(1);
    setRecommendOnly(false);
    setOrderBy('lastpostdesc');
    setHotMatchedCount(null);
    setHotWindowMatch('created');
    setSearchKey('');
    setActiveQuery('');
    setErrorMsg(null);
    setErrorIsAppend(false);
    setLoading(true);
    setLoadingMore(false);
    setActiveBoardKey(boardFilterKey);
  }, [activeBoardKey, boardFilterKey, fid, stid, params.name]);

  useEffect(() => {
    const rect = chipRectsRef.current[`${chipModePrefix}${filterMode}`];
    if (!rect || rect.width <= 0) return;
    if (pillReadyPrefixRef.current !== chipModePrefix) {
      pillReadyPrefixRef.current = chipModePrefix;
      pillX.setValue(rect.x);
      pillW.setValue(rect.width);
      setPillReadyPrefix(chipModePrefix);
    } else {
      Animated.parallel([
        Animated.spring(pillX, {
          toValue: rect.x,
          stiffness: 300,
          damping: 25,
          mass: 0.7,
          useNativeDriver: false,
        }),
        Animated.spring(pillW, {
          toValue: rect.width,
          stiffness: 300,
          damping: 25,
          mass: 0.7,
          useNativeDriver: false,
        }),
      ]).start();
    }
  }, [chipModePrefix, filterMode, chipTick, pillX, pillW]);

  const animateListChange = useCallback(() => {
    listAnim.setValue(0);
    Animated.timing(listAnim, {
      toValue: 1,
      duration: 210,
      useNativeDriver: true,
    }).start();
  }, [listAnim]);

  // Load saved per-board sub-forum filter preferences
  useEffect(() => {
    let active = true;
    subFilterBoardKeyRef.current = boardFilterKey;
    subFilterCustomizedRef.current = false;
    ngaStorage
      .loadSubForumHiddenMap()
      .then((all) => {
        if (!active || subFilterBoardKeyRef.current !== boardFilterKey) return;
        const saved = all[boardFilterKey];
        if (Array.isArray(saved)) {
          subFilterCustomizedRef.current = true;
          setHiddenSubKeys(new Set(saved));
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [boardFilterKey]);

  const filterHotThreads = useCallback((items: NgaThreadItem[], query: string): NgaThreadItem[] => {
    const trimmed = query.trim().toLowerCase();
    if (!trimmed) return items;
    return items.filter(
      (t) =>
        t.subject.toLowerCase().includes(trimmed) ||
        t.author.toLowerCase().includes(trimmed)
    );
  }, []);

  const loadThreads = useCallback(
    async (
      targetPage: number,
      append: boolean,
      qOverride?: string,
      isRefresh = false
    ) => {
      if (append && (loadingMoreRef.current || refreshingRef.current)) return;
      const q = qOverride !== undefined ? qOverride : activeQuery;

      if (filterMode === 'hot') {
        const cacheKey = `${fid}:${hotDays}:${session?.uid || ''}`;
        // Local pagination from cached hot list without re-requesting the server
        if (append) {
          if (hotLoadedKeyRef.current !== cacheKey || refreshingRef.current) return;
          loadingMoreRef.current = true;
          const filtered = filterHotThreads(hotAllThreadsRef.current, q);
          const start = (targetPage - 1) * HOT_PAGE_SIZE;
          const nextChunk = filtered.slice(start, start + HOT_PAGE_SIZE);
          const seen = loadedTidsRef.current;
          const fresh = nextChunk.filter((x) => !seen.has(x.tid));
          for (const item of fresh) seen.add(item.tid);
          if (fresh.length > 0) {
            setThreads((prev) => [...prev, ...fresh]);
          }
          setPage(targetPage);
          setHasMore(start + nextChunk.length < filtered.length && fresh.length > 0);
          loadingMoreRef.current = false;
          return;
        }

        if (!isRefresh && hotLoadedKeyRef.current === cacheKey) {
          // Local search filter / reset against already-fetched hot list
          requestEpochRef.current += 1;
          loadingMoreRef.current = false;
          setLoadingMore(false);
          const filtered = filterHotThreads(hotAllThreadsRef.current, q);
          const firstChunk = filtered.slice(0, HOT_PAGE_SIZE);
          thumbEpochRef.current += 1;
          thumbQueueRef.current = [];
          thumbAttemptedRef.current = new Set();
          loadedTidsRef.current = new Set(firstChunk.map((x) => x.tid));
          setHotMatchedCount(filtered.length);
          setThreads(firstChunk);
          const hasAnyApiThumb = firstChunk.some((x) => (x.previewImages?.length || 0) > 0);
          if (!hasAnyApiThumb) {
            enqueueLazyThumbnailsRef.current(firstChunk.slice(0, 10));
          }
          setPage(1);
          setHasMore(filtered.length > firstChunk.length);
          setErrorMsg(null);
          setErrorIsAppend(false);
          setLoading(false);
          listRef.current?.scrollToOffset({ offset: 0, animated: false });
          return;
        }

        const reqId = ++requestEpochRef.current;
        loadingMoreRef.current = false;
        setLoadingMore(false);
        if (!isRefresh) setLoading(true);
        setErrorMsg(null);
        setErrorIsAppend(false);

        try {
          const res = await ngaApi.fetchBoardHotThreads({
            fid,
            days: hotDays,
            session,
            forceRefresh: isRefresh,
          });
          if (!mountedRef.current || reqId !== requestEpochRef.current) return;

          if (res.forumName && res.forumName !== '版面主题' && res.forumName !== '版面热帖') {
            setBoardName(res.forumName);
          }
          if (res.subForums && res.subForums.length > 0) {
            setSubForums((prev) => (prev.length === 0 ? res.subForums : prev));
            if (!subFilterCustomizedRef.current) {
              const defaultHidden = res.subForums
                .filter((sf) => sf.defaultSelected === false)
                .map((sf) => sf.key);
              if (defaultHidden.length > 0) {
                setHiddenSubKeys((prev) => (prev.size === 0 ? new Set(defaultHidden) : prev));
              }
            }
          }
          hotAllThreadsRef.current = res.threads;
          hotLoadedKeyRef.current = cacheKey;
          setHotWindowMatch(res.hotWindowMatch || 'created');

          const filtered = filterHotThreads(res.threads, q);
          const firstChunk = filtered.slice(0, HOT_PAGE_SIZE);
          thumbEpochRef.current += 1;
          thumbQueueRef.current = [];
          thumbAttemptedRef.current = new Set();
          loadedTidsRef.current = new Set(firstChunk.map((x) => x.tid));
          setHotMatchedCount(filtered.length);
          setThreads(firstChunk);
          const hasAnyApiThumb = firstChunk.some((x) => (x.previewImages?.length || 0) > 0);
          if (!hasAnyApiThumb) {
            enqueueLazyThumbnailsRef.current(firstChunk.slice(0, 10));
          }
          setPage(1);
          setHasMore(filtered.length > firstChunk.length);
          if (!isRefresh) {
            listRef.current?.scrollToOffset({ offset: 0, animated: false });
          }
        } catch (err) {
          if (!mountedRef.current || reqId !== requestEpochRef.current) return;
          if (!isRefresh) {
            setThreads([]);
            setHasMore(false);
            setPage(1);
          }
          setErrorIsAppend(false);
          setErrorMsg(err instanceof Error ? err.message : '加载版面热帖失败');
        } finally {
          if (mountedRef.current && reqId === requestEpochRef.current) {
            setLoading(false);
            loadingMoreRef.current = false;
            setLoadingMore(false);
          }
        }
        return;
      }

      const reqId = append ? requestEpochRef.current : ++requestEpochRef.current;
      if (!append) {
        loadingMoreRef.current = false;
        setLoadingMore(false);
        if (targetPage === 1 && !isRefresh) setLoading(true);
      } else {
        loadingMoreRef.current = true;
        setLoadingMore(true);
      }
      setErrorMsg(null);
      setErrorIsAppend(false);

      try {
        const res = await ngaApi.fetchBoardThreads({
          fid: stid ? undefined : fid,
          stid: stid || undefined,
          page: targetPage,
          recommend: recommendOnly,
          orderBy,
          key: q || undefined,
          session,
        });
        if (
          !mountedRef.current ||
          reqId !== requestEpochRef.current ||
          (append && refreshingRef.current)
        ) {
          return;
        }

        const fallbackName = params.name || (stid ? `合集 ${stid}` : `版面 ${fid}`);
        const resolvedName =
          res.forumName && res.forumName !== '版面主题' ? res.forumName : fallbackName;
        if (res.forumName && res.forumName !== '版面主题') {
          setBoardName(res.forumName);
        }
        if (targetPage === 1 && !append && !q) {
          recordVisitedBoard({
            fid: fid || String(res.fid || '0'),
            stid: stid || undefined,
            name: resolvedName,
          }).catch(() => undefined);
        }
        if (res.subForums.length > 0) {
          setSubForums(res.subForums);
          // Apply NGA server default checkmarks only if user hasn't customized this board yet
          if (!subFilterCustomizedRef.current) {
            const defaultHidden = res.subForums
              .filter((sf) => sf.defaultSelected === false)
              .map((sf) => sf.key);
            setHiddenSubKeys(new Set(defaultHidden));
          }
        }

        let addedUniqueCount: number | undefined;
        if (!append) {
          thumbEpochRef.current += 1;
          thumbQueueRef.current = [];
          thumbAttemptedRef.current = new Set();
          const seen = new Set<number>();
          const uniqueFirst = res.threads.filter((x) => {
            if (seen.has(x.tid)) return false;
            seen.add(x.tid);
            return true;
          });
          loadedTidsRef.current = seen;
          setThreads(uniqueFirst);
          // Immediately kick off lazy thumbnails for the top visible items on login-gated boards
          const hasAnyApiThumb = uniqueFirst.some((x) => (x.previewImages?.length || 0) > 0);
          if (!hasAnyApiThumb) {
            enqueueLazyThumbnailsRef.current(uniqueFirst.slice(0, 10));
          }
        } else {
          const seen = loadedTidsRef.current;
          const fresh = res.threads.filter((x) => !seen.has(x.tid));
          for (const item of fresh) seen.add(item.tid);
          addedUniqueCount = fresh.length;
          if (fresh.length > 0) {
            setThreads((prev) => [...prev, ...fresh]);
          }
        }
        setPage(targetPage);
        setHasMore(
          computeHasMorePages(
            res.threads.length,
            res.perPage,
            targetPage,
            res.totalRows,
            addedUniqueCount
          )
        );
        if (targetPage === 1 && !append && !isRefresh) {
          listRef.current?.scrollToOffset({ offset: 0, animated: false });
        }
      } catch (err) {
        if (
          !mountedRef.current ||
          reqId !== requestEpochRef.current ||
          (append && refreshingRef.current)
        ) {
          return;
        }
        if (!append && !isRefresh) {
          setThreads([]);
          setHasMore(false);
          setPage(1);
        }
        setErrorIsAppend(append);
        setErrorMsg(err instanceof Error ? err.message : '加载版面失败');
      } finally {
        if (mountedRef.current && reqId === requestEpochRef.current) {
          setLoading(false);
          loadingMoreRef.current = false;
          setLoadingMore(false);
        }
      }
    },
    [
      fid,
      stid,
      params.name,
      filterMode,
      hotDays,
      recommendOnly,
      orderBy,
      activeQuery,
      session,
      recordVisitedBoard,
      filterHotThreads,
    ]
  );

  useEffect(() => {
    if (activeBoardKey !== boardFilterKey) return;
    loadThreads(1, false);
  }, [activeBoardKey, boardFilterKey, loadThreads]);

  const handleRefresh = useCallback(async () => {
    if (refreshingRef.current) return;
    refreshingRef.current = true;
    if (mountedRef.current) setRefreshing(true);
    try {
      await loadThreads(1, false, undefined, true);
    } finally {
      refreshingRef.current = false;
      if (mountedRef.current) setRefreshing(false);
    }
  }, [loadThreads]);

  useFocusEffect(
    useCallback(() => {
      if (
        postMutationSignal &&
        postMutationSignal.kind === 'new' &&
        (!postMutationSignal.fid || postMutationSignal.fid === fid) &&
        postMutationSignal.ts > lastHandledPostTsRef.current
      ) {
        lastHandledPostTsRef.current = postMutationSignal.ts;
        hotLoadedKeyRef.current = null;
        ngaApi.clearBoardHotCache(fid);
        loadThreads(1, false);
      }
    }, [postMutationSignal, fid, loadThreads])
  );

  const toggleSubForum = useCallback(
    (sf: NgaSubForum) => {
      subFilterCustomizedRef.current = true;
      setHiddenSubKeys((prev) => {
        const next = new Set(prev);
        if (next.has(sf.key)) next.delete(sf.key);
        else next.add(sf.key);
        ngaStorage.saveBoardHiddenSubForums(boardFilterKey, [...next]).catch(() => undefined);
        return next;
      });
    },
    [boardFilterKey]
  );

  const selectAllSubForums = useCallback(() => {
    subFilterCustomizedRef.current = true;
    setHiddenSubKeys(new Set());
    ngaStorage.saveBoardHiddenSubForums(boardFilterKey, []).catch(() => undefined);
  }, [boardFilterKey]);

  const resetDefaultSubForums = useCallback(() => {
    subFilterCustomizedRef.current = true;
    const defaults = subForums.filter((sf) => sf.defaultSelected === false).map((sf) => sf.key);
    setHiddenSubKeys(new Set(defaults));
    ngaStorage.saveBoardHiddenSubForums(boardFilterKey, defaults).catch(() => undefined);
  }, [boardFilterKey, subForums]);

  // Filter displayed threads according to active sub-forum checkmarks
  const visibleThreads = useMemo(() => {
    if (hiddenSubKeys.size === 0 || subForums.length === 0) return threads;
    const blockedFids = new Set<string>();
    const blockedStids = new Set<number>();
    const blockedMirrors = new Set<number>();
    for (const sf of subForums) {
      if (!hiddenSubKeys.has(sf.key)) continue;
      if (sf.fid) blockedFids.add(String(sf.fid));
      if (sf.stid) blockedStids.add(Number(sf.stid));
      if (sf.mirrorId) blockedMirrors.add(sf.mirrorId);
    }
    return threads.filter((t) => {
      // Never hide threads belonging strictly to the parent board itself unless matched by sub-forum stid/mirror
      if (t.stid && blockedStids.has(t.stid)) return false;
      if (t.tid && blockedMirrors.has(t.tid)) return false;
      if (t.fid && String(t.fid) !== String(fid) && blockedFids.has(String(t.fid))) {
        return false;
      }
      return true;
    });
  }, [threads, hiddenSubKeys, subForums, fid]);

  const visibleSubForums = useMemo(
    () => subForums.filter((sf) => !hiddenSubKeys.has(sf.key)),
    [subForums, hiddenSubKeys]
  );

  // If sub-forum filtering hides most rows on the initial page(s), auto-prefetch so list stays scrollable
  useEffect(() => {
    if (
      hiddenSubKeys.size > 0 &&
      visibleThreads.length < 10 &&
      hasMore &&
      !loading &&
      !loadingMore &&
      !refreshing &&
      !errorMsg &&
      page < 5
    ) {
      loadThreads(page + 1, true);
    }
  }, [
    hiddenSubKeys.size,
    visibleThreads.length,
    hasMore,
    loading,
    loadingMore,
    refreshing,
    errorMsg,
    page,
    loadThreads,
  ]);

  const pinned = isBoardPinned(fid, stid || undefined);

  const handleOpenCompose = () => {
    if (!session) {
      ngaAlert('需要登录', '发新帖需要登录 NGA 账号，是否前往登录？', [
        { text: '取消', style: 'cancel' },
        { text: '去登录', onPress: () => router.push('/login') },
      ]);
      return;
    }
    router.push({
      pathname: '/compose',
      params: {
        action: 'new',
        fid: fid || '0',
        stid: stid || '',
        boardName,
      },
    });
  };

  const resetListForFilterSwitch = () => {
    requestEpochRef.current += 1;
    thumbEpochRef.current += 1;
    thumbQueueRef.current = [];
    thumbAttemptedRef.current = new Set();
    loadingMoreRef.current = false;
    loadedTidsRef.current = new Set();
    setLoadingMore(false);
    setThreads([]);
    setHasMore(false);
    setPage(1);
    setErrorMsg(null);
    setErrorIsAppend(false);
    setLoading(true);
  };

  const handleSelectFilter = (nextMode: FilterMode) => {
    if (nextMode === filterMode) return;
    if (nextMode === 'hot' && !supportsHotMode) return;
    animateListChange();
    resetListForFilterSwitch();
    if (nextMode === 'hot') {
      hotAllThreadsRef.current = [];
      hotLoadedKeyRef.current = null;
      setHotMatchedCount(null);
      setHotWindowMatch('created');
      setRecommendOnly(false);
      setOrderBy('lastpostdesc');
      setHotMode(true);
    } else if (nextMode === 'lastpost') {
      hotLoadedKeyRef.current = null;
      setHotMode(false);
      setRecommendOnly(false);
      setOrderBy('lastpostdesc');
    } else if (nextMode === 'postdate') {
      hotLoadedKeyRef.current = null;
      setHotMode(false);
      setRecommendOnly(false);
      setOrderBy('postdatedesc');
    } else {
      hotLoadedKeyRef.current = null;
      setHotMode(false);
      setRecommendOnly(true);
      setOrderBy('lastpostdesc');
    }
  };

  const handleSelectHotDays = (nextDays: NgaHotDays) => {
    if (nextDays === hotDays) return;
    animateListChange();
    resetListForFilterSwitch();
    hotAllThreadsRef.current = [];
    hotLoadedKeyRef.current = null;
    setHotMatchedCount(null);
    setHotWindowMatch('created');
    setHotDays(nextDays);
  };

  const hotAccentColor = palette.isDark ? '#E86A38' : '#D95B2B';
  const hotAccentSoft = palette.isDark
    ? 'rgba(232, 106, 56, 0.22)'
    : 'rgba(217, 91, 43, 0.14)';
  const activePillColor =
    filterMode === 'hot'
      ? hotAccentColor
      : filterMode === 'digest'
        ? palette.badgeDigest
        : palette.accent;

  return (
    <View style={[styles.container, { backgroundColor: 'transparent' }]}>
      <CatgirlBackdrop />
      <Stack.Screen
        options={{
          title: boardName,
          headerTitle: () => (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, maxWidth: 210 }}>
              <BoardIcon
                fid={fid || '0'}
                stid={stid || undefined}
                size={26}
                borderRadius={7}
                variant="tile"
                tilePadding={2}
              />
              <Text
                style={[
                  { fontSize: 16.5, fontWeight: '800', color: palette.text, flexShrink: 1 },
                  subtleOutline,
                ]}
                numberOfLines={1}
              >
                {boardName}
              </Text>
            </View>
          ),
          headerRight: () => (
            <View style={styles.headerRight}>
              <Pressable
                disabled={pinning}
                onPress={() => {
                  if (pinningRef.current) return;
                  pinningRef.current = true;
                  setPinning(true);
                  togglePinBoard({
                    fid: fid || '0',
                    stid: stid || undefined,
                    name: boardName,
                  })
                    .catch((err) => {
                      if (mountedRef.current) {
                        ngaAlert(
                          '操作失败',
                          err instanceof Error ? err.message : '更新收藏版面失败'
                        );
                      }
                    })
                    .finally(() => {
                      pinningRef.current = false;
                      if (mountedRef.current) setPinning(false);
                    });
                }}
                hitSlop={8}
                style={{ opacity: pinning ? 0.5 : 1 }}
              >
                <Ionicons
                  name={pinned ? 'star' : 'star-outline'}
                  size={21}
                  color={pinned ? palette.gold : palette.text}
                />
              </Pressable>
              <Pressable onPress={handleOpenCompose} hitSlop={8}>
                <Ionicons name="create-outline" size={22} color={palette.accent} />
              </Pressable>
            </View>
          ),
        }}
      />

      {/* Search + Spring-Animated Filter Pills + Sub-Forum Filter Button */}
      <View
        style={[
          styles.controlBox,
          { backgroundColor: palette.surface, borderBottomColor: palette.divider },
        ]}
      >
        <View
          style={[
            styles.searchRow,
            { backgroundColor: palette.glassBg, borderColor: palette.glassBorder },
          ]}
        >
          <Ionicons name="search-outline" size={16} color={palette.textMuted} />
          <TextInput
            value={searchKey}
            onChangeText={setSearchKey}
            onSubmitEditing={() => {
              const nextQ = searchKey.trim();
              if (nextQ !== activeQuery) {
                resetListForFilterSwitch();
                setActiveQuery(nextQ);
              } else {
                loadThreads(1, false, nextQ);
              }
            }}
            placeholder={filterMode === 'hot' ? '在热帖中搜索标题或作者…' : '版内关键词搜索…'}
            placeholderTextColor={palette.textMuted}
            style={[styles.searchInput, { color: palette.text }]}
            returnKeyType="search"
          />
          {searchKey || activeQuery ? (
            <Pressable
              onPress={() => {
                setSearchKey('');
                if (activeQuery !== '') {
                  resetListForFilterSwitch();
                  setActiveQuery('');
                }
              }}
              hitSlop={8}
            >
              <Ionicons name="close-circle" size={16} color={palette.textMuted} />
            </Pressable>
          ) : null}
        </View>

        <View style={styles.filterHeaderRow}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.filterScroll}
            contentContainerStyle={styles.filterScrollContent}
          >
            <View key={chipModePrefix} style={styles.filterRow}>
              <Animated.View
                pointerEvents="none"
                style={[
                  styles.filterActivePill,
                  {
                    backgroundColor: activePillColor,
                    left: pillX,
                    width: pillW,
                    opacity: isPillReady ? 1 : 0,
                  },
                ]}
              />

              {filterOptions.map((opt) => {
                const active = filterMode === opt.key;
                const rectKey = `${chipModePrefix}${opt.key}`;
                return (
                  <Pressable
                    key={opt.key}
                    onLayout={(e) => {
                      const { x, width } = e.nativeEvent.layout;
                      const prev = chipRectsRef.current[rectKey];
                      if (!prev || Math.abs(prev.x - x) > 1 || Math.abs(prev.width - width) > 1) {
                        chipRectsRef.current[rectKey] = { x, width };
                        setChipTick((n) => n + 1);
                      }
                    }}
                    onPress={() => handleSelectFilter(opt.key)}
                    style={[
                      styles.filterChip,
                      supportsHotMode && styles.filterChipCompact,
                      {
                        backgroundColor: active
                          ? isPillReady
                            ? 'transparent'
                            : activePillColor
                          : palette.surfaceAlt,
                      },
                    ]}
                  >
                    {opt.icon ? (
                      <Ionicons
                        name={opt.icon}
                        size={12}
                        color={active ? '#FFFFFF' : hotAccentColor}
                      />
                    ) : null}
                    <Text
                      {...ANDROID_SAFE_TEXT_PROPS}
                      style={[
                        styles.filterText,
                        { color: active ? '#FFFFFF' : palette.textSecondary },
                      ]}
                    >
                      {opt.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </ScrollView>

          {/* Official-APP-Style Sub-Forum Filter Sheet Trigger */}
          {subForums.length > 0 ? (
            <Pressable
              onPress={() => setSubModalVisible(true)}
              style={({ pressed }) => [
                styles.subTriggerBtn,
                {
                  backgroundColor:
                    hiddenSubKeys.size > 0 ? palette.goldSoft : palette.glassBg,
                  borderColor:
                    hiddenSubKeys.size > 0 ? palette.gold : palette.glassBorder,
                  opacity: pressed ? 0.78 : 1,
                },
              ]}
            >
              <Text
                {...ANDROID_SAFE_TEXT_PROPS}
                style={[
                  styles.subTriggerText,
                  { color: hiddenSubKeys.size > 0 ? palette.gold : palette.textSecondary },
                ]}
              >
                子版面 {visibleSubForums.length}/{subForums.length}
              </Text>
              <Ionicons
                name="chevron-forward"
                size={13}
                color={hiddenSubKeys.size > 0 ? palette.gold : palette.textMuted}
              />
            </Pressable>
          ) : null}
        </View>

        {filterMode === 'hot' ? (
          <View style={styles.hotSubBar}>
            <View style={styles.hotDaysRow}>
              {HOT_DAYS_OPTIONS.map((opt) => {
                const selected = hotDays === opt.days;
                return (
                  <Pressable
                    key={opt.days}
                    onPress={() => handleSelectHotDays(opt.days)}
                    style={({ pressed }) => [
                      styles.hotDayChip,
                      {
                        backgroundColor: selected ? hotAccentSoft : palette.glassBg,
                        borderColor: selected ? hotAccentColor : palette.glassBorder,
                        opacity: pressed ? 0.78 : 1,
                      },
                    ]}
                  >
                    <Text
                      {...ANDROID_SAFE_TEXT_PROPS}
                      style={[
                        styles.hotDayText,
                        {
                          color: selected ? hotAccentColor : palette.textSecondary,
                          fontWeight: selected ? '700' : '600',
                        },
                      ]}
                    >
                      {opt.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <View style={styles.hotCountWrap}>
              {loading && hotMatchedCount === null ? (
                <ActivityIndicator size="small" color={hotAccentColor} />
              ) : hotMatchedCount !== null ? (
                <Text
                  {...ANDROID_SAFE_TEXT_PROPS}
                  style={[styles.hotCountText, { color: palette.textMuted }]}
                  numberOfLines={1}
                >
                  {activeQuery
                    ? `匹配 ${hotMatchedCount} 帖`
                    : hotWindowMatch === 'active'
                      ? `近期活跃 · ${hotMatchedCount} 帖`
                      : hotWindowMatch === 'all'
                        ? `本版热门 · ${hotMatchedCount} 帖`
                        : `共 ${hotMatchedCount} 帖`}
                </Text>
              ) : null}
            </View>
          </View>
        ) : null}

        {visibleSubForums.length > 0 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.subForumRow}
          >
            {visibleSubForums.map((sf) => (
              <Pressable
                key={sf.key}
                onPress={() =>
                  router.push({
                    pathname: '/board/[fid]',
                    params: {
                      fid: sf.fid || '0',
                      stid: sf.stid || '',
                      name: sf.name,
                    },
                  })
                }
                style={[
                  styles.subChip,
                  { backgroundColor: palette.card, borderColor: palette.glassBorder },
                ]}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                  <BoardIcon
                    fid={sf.fid || fid}
                    stid={sf.stid}
                    size={16}
                    borderRadius={4}
                  />
                  <Text
                    {...ANDROID_SAFE_TEXT_PROPS}
                    style={[styles.subText, { color: palette.textSecondary }]}
                  >
                    {sf.name}
                  </Text>
                </View>
              </Pressable>
            ))}
          </ScrollView>
        ) : null}
      </View>

      <Animated.View
        style={[
          styles.animatedListHost,
          {
            opacity: listAnim,
            transform: [
              {
                translateY: listAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [10, 0],
                }),
              },
            ],
          },
        ]}
      >
        {activeBoardKey !== boardFilterKey || (loading && threads.length === 0) ? (
          <View style={styles.center}>
            <View style={[styles.emptyPill, { backgroundColor: palette.card, borderColor: palette.glassBorder }]}>
              <ActivityIndicator size="large" color={filterMode === 'hot' ? hotAccentColor : palette.accent} />
              <Text style={[styles.hintText, subtleOutline, { color: palette.textSecondary }]}>
                {filterMode === 'hot' ? '正在加载热帖排行…' : '正在加载帖子列表…'}
              </Text>
            </View>
          </View>
        ) : (
          <GHFlatList
            ref={listRef}
            data={visibleThreads}
            keyExtractor={(item) => String(item.tid)}
            contentContainerStyle={
              visibleThreads.length === 0
                ? [styles.emptyList, { paddingBottom: 24 + Math.max(0, insets.bottom) }]
                : [styles.listContent, { paddingBottom: 28 + Math.max(0, insets.bottom) }]
            }
            overScrollMode="always"
            refreshControl={
              <GHRefreshControl
                refreshing={refreshing}
                onRefresh={handleRefresh}
                colors={[filterMode === 'hot' ? hotAccentColor : palette.accent]}
                progressBackgroundColor={palette.surface}
                tintColor={filterMode === 'hot' ? hotAccentColor : palette.accent}
              />
            }
            renderItem={({ item }) => (
              <ThreadRow
                item={item}
                timeMode={filterMode === 'postdate' ? 'postdate' : 'lastpost'}
                onPress={() => {
                  if (item.isForumMirror && item.mirrorFid) {
                    router.push({
                      pathname: '/board/[fid]',
                      params: { fid: String(item.mirrorFid), stid: '', name: item.subject },
                    });
                  } else if (item.isCollection) {
                    router.push({
                      pathname: '/board/[fid]',
                      params: {
                        fid: '0',
                        stid: String(item.collectionStid || item.tid),
                        name: item.subject,
                      },
                    });
                  } else {
                    router.push({
                      pathname: '/thread/[tid]',
                      params: {
                        tid: String(item.tid),
                        subject: item.subject,
                        forumName: boardName,
                      },
                    });
                  }
                }}
              />
            )}
            viewabilityConfig={viewabilityConfigRef.current}
            onViewableItemsChanged={handleViewableItemsChangedRef.current}
            onEndReachedThreshold={0.4}
            onEndReached={() => {
              if (
                hasMore &&
                !loadingMore &&
                !loading &&
                !refreshing &&
                !refreshingRef.current &&
                !errorMsg
              ) {
                loadThreads(page + 1, true);
              }
            }}
            ListEmptyComponent={
              <View style={styles.center}>
                <View style={[styles.emptyPill, { backgroundColor: palette.card, borderColor: palette.glassBorder }]}>
                  <Ionicons
                    name={filterMode === 'hot' ? 'flame-outline' : 'newspaper-outline'}
                    size={34}
                    color={filterMode === 'hot' ? hotAccentColor : palette.textSecondary}
                  />
                  <Text style={[styles.hintText, textOutline, { color: palette.text }]}>
                    {errorMsg ||
                      (filterMode === 'hot'
                        ? activeQuery
                          ? '当前热帖中暂无匹配搜索词的帖子'
                          : '当前时间范围暂无热帖'
                        : '当前筛选条件下暂无可显示的帖子')}
                  </Text>
                  <Pressable
                    onPress={() => {
                      hotLoadedKeyRef.current = null;
                      if (filterMode === 'hot') {
                        ngaApi.clearBoardHotCache(fid);
                      }
                      loadThreads(1, false);
                    }}
                    style={[styles.retryBtn, { borderColor: filterMode === 'hot' ? hotAccentColor : palette.accent }]}
                  >
                    <Text style={{ color: filterMode === 'hot' ? hotAccentColor : palette.accent, fontWeight: '700' }}>
                      重新加载
                    </Text>
                  </Pressable>
                </View>
              </View>
            }
            ListFooterComponent={
              loadingMore ? (
                <View style={styles.footerLoader}>
                  <ActivityIndicator size="small" color={palette.accent} />
                  <Text {...ANDROID_SAFE_TEXT_PROPS} style={[styles.hintText, subtleOutline, { color: palette.textSecondary }]}>
                    加载下一页…
                  </Text>
                </View>
              ) : errorMsg && visibleThreads.length > 0 ? (
                <Pressable
                  disabled={refreshing || loadingMore || loading}
                  onPress={() => {
                    if (errorIsAppend) {
                      loadThreads(page + 1, true);
                    } else {
                      hotLoadedKeyRef.current = null;
                      handleRefresh();
                    }
                  }}
                  style={[
                    styles.footerErrorCard,
                    {
                      backgroundColor: palette.card,
                      borderColor: palette.accent,
                      opacity: refreshing || loadingMore || loading ? 0.6 : 1,
                    },
                  ]}
                >
                  <Text {...ANDROID_SAFE_TEXT_PROPS} style={[styles.footerErrorText, { color: palette.text }]}>
                    {errorIsAppend
                      ? `加载第 ${page + 1} 页失败：${errorMsg}`
                      : `刷新失败：${errorMsg}`}
                  </Text>
                  <Text {...ANDROID_SAFE_TEXT_PROPS} style={[styles.loadMoreText, { color: palette.accent }]}>
                    {errorIsAppend ? `点击重试第 ${page + 1} 页` : '点击重新加载'}
                  </Text>
                </Pressable>
              ) : hasMore && visibleThreads.length > 0 ? (
                <Pressable
                  disabled={refreshing || loadingMore || loading}
                  onPress={() => loadThreads(page + 1, true)}
                  style={[
                    styles.loadMoreBtn,
                    {
                      backgroundColor: palette.card,
                      borderColor: palette.glassBorder,
                      opacity: refreshing || loadingMore || loading ? 0.6 : 1,
                    },
                  ]}
                >
                  <Text {...ANDROID_SAFE_TEXT_PROPS} style={[styles.loadMoreText, { color: palette.accent }]}>
                    点击加载第 {page + 1} 页
                  </Text>
                </Pressable>
              ) : visibleThreads.length > 0 ? (
                <View style={styles.footerLoader}>
                  <Text {...ANDROID_SAFE_TEXT_PROPS} style={[styles.footerEndText, { color: palette.textMuted }]}>
                    {filterMode === 'hot' ? '— 已显示全部热帖 —' : '— 已加载全部可见帖子 —'}
                  </Text>
                </View>
              ) : undefined
            }
          />
        )}
      </Animated.View>

      {/* Official-APP-Style Sub-Forum Filter Sheet Modal */}
      <Modal
        visible={subModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setSubModalVisible(false)}
      >
        <Pressable
          style={[
            styles.sheetBackdrop,
            { paddingBottom: 14 + Math.max(0, insets.bottom) },
          ]}
          onPress={() => setSubModalVisible(false)}
        >
          <Pressable onPress={() => undefined} style={styles.sheetHost}>
            <GlassSurface variant="floating" borderRadius={26} contentStyle={styles.sheetInner}>
              <View style={styles.sheetHeader}>
                <View>
                  <Text style={[styles.sheetTitle, textOutline, { color: palette.text }]}>
                    子版面筛选 ({visibleSubForums.length}/{subForums.length})
                  </Text>
                  <Text style={[styles.sheetSub, subtleOutline, { color: palette.textMuted }]}>
                    勾选控制是否在本版显示，点名称可直接进入子版
                  </Text>
                </View>
                <Pressable onPress={() => setSubModalVisible(false)} hitSlop={8}>
                  <Ionicons name="close" size={20} color={palette.textSecondary} />
                </Pressable>
              </View>

              <View style={styles.sheetQuickRow}>
                <Pressable
                  onPress={selectAllSubForums}
                  style={[styles.sheetQuickBtn, { backgroundColor: palette.surfaceAlt, borderColor: palette.glassBorder }]}
                >
                  <Text style={[styles.sheetQuickText, subtleOutline, { color: palette.textSecondary }]}>
                    全部勾选
                  </Text>
                </Pressable>
                <Pressable
                  onPress={resetDefaultSubForums}
                  style={[styles.sheetQuickBtn, { backgroundColor: palette.surfaceAlt, borderColor: palette.glassBorder }]}
                >
                  <Text style={[styles.sheetQuickText, subtleOutline, { color: palette.textSecondary }]}>
                    恢复默认
                  </Text>
                </Pressable>
              </View>

              <ScrollView style={styles.sheetScroll} showsVerticalScrollIndicator={false}>
                {subForums.map((sf, idx) => {
                  const checked = !hiddenSubKeys.has(sf.key);
                  return (
                    <View
                      key={sf.key}
                      style={[
                        styles.sheetRow,
                        idx > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: palette.divider },
                      ]}
                    >
                      <Pressable
                        onPress={() => {
                          setSubModalVisible(false);
                          router.push({
                            pathname: '/board/[fid]',
                            params: {
                              fid: sf.fid || '0',
                              stid: sf.stid || '',
                              name: sf.name,
                            },
                          });
                        }}
                        style={styles.sheetRowLeft}
                      >
                        <BoardIcon
                          fid={sf.fid || fid}
                          stid={sf.stid}
                          size={38}
                          borderRadius={11}
                          variant="tile"
                          tilePadding={3}
                        />
                        <View style={styles.sheetRowText}>
                          <Text style={[styles.sheetRowName, textOutline, { color: palette.text }]} numberOfLines={1}>
                            {sf.name}
                          </Text>
                          {sf.info ? (
                            <Text style={[styles.sheetRowInfo, subtleOutline, { color: palette.textMuted }]} numberOfLines={1}>
                              {sf.info}
                            </Text>
                          ) : null}
                        </View>
                      </Pressable>

                      <Pressable
                        onPress={() => toggleSubForum(sf)}
                        hitSlop={10}
                        style={[
                          styles.checkCircle,
                          {
                            backgroundColor: checked
                              ? '#F59E0B'
                              : palette.isDark
                                ? 'rgba(255,255,255,0.14)'
                                : 'rgba(180,170,155,0.35)',
                          },
                        ]}
                      >
                        <Ionicons
                          name="checkmark"
                          size={15}
                          color={checked ? '#FFFFFF' : 'rgba(255,255,255,0.75)'}
                        />
                      </Pressable>
                    </View>
                  );
                })}
              </ScrollView>
            </GlassSurface>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  controlBox: {
    paddingHorizontal: 12,
    paddingTop: 8,
    paddingBottom: 10,
    gap: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    borderWidth: 1,
    borderRadius: 19,
    paddingHorizontal: 12,
    height: 36,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    paddingVertical: 0,
  },
  filterHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  filterScroll: {
    flex: 1,
  },
  filterScrollContent: {
    flexGrow: 0,
  },
  filterRow: {
    flexDirection: 'row',
    gap: 5,
    position: 'relative',
    alignItems: 'center',
  },
  filterActivePill: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    borderRadius: 14,
    zIndex: 1,
  },
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 14,
    zIndex: 2,
  },
  filterChipCompact: {
    paddingHorizontal: 9.5,
  },
  filterText: {
    fontSize: 12,
    fontWeight: '700',
    paddingHorizontal: 1,
  },
  hotSubBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingTop: 1,
  },
  hotDaysRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 1,
  },
  hotDayChip: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 11,
    borderWidth: 1,
  },
  hotDayText: {
    fontSize: 11.5,
    paddingRight: 1,
  },
  hotCountWrap: {
    minWidth: 44,
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  hotCountText: {
    fontSize: 11.5,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  subTriggerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 14,
    borderWidth: 1,
    flexShrink: 0,
  },
  subTriggerText: {
    fontSize: 11.5,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  subForumRow: {
    gap: 6,
    paddingTop: 2,
  },
  subChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
    borderWidth: 1,
  },
  subText: {
    fontSize: 12,
    fontWeight: '500',
    paddingRight: 2,
  },
  animatedListHost: {
    flex: 1,
  },
  listContent: {
    paddingVertical: 8,
    paddingBottom: 28,
  },
  emptyList: {
    flexGrow: 1,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
    gap: 12,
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
  retryBtn: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 18,
    paddingVertical: 7,
  },
  footerLoader: {
    paddingVertical: 16,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
  },
  loadMoreBtn: {
    marginHorizontal: 14,
    marginVertical: 12,
    paddingVertical: 11,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: 'center',
  },
  loadMoreText: {
    fontSize: 13.5,
    fontWeight: '700',
  },
  footerEndText: {
    fontSize: 12,
  },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(8, 7, 12, 0.45)',
    justifyContent: 'flex-end',
    paddingHorizontal: 10,
    paddingBottom: 14,
  },
  sheetHost: {
    width: '100%',
    maxHeight: '72%',
  },
  sheetInner: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 12,
    gap: 10,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  sheetTitle: {
    fontSize: 16,
    fontWeight: '800',
  },
  sheetSub: {
    fontSize: 11.5,
    marginTop: 2,
  },
  sheetQuickRow: {
    flexDirection: 'row',
    gap: 8,
  },
  sheetQuickBtn: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 12,
    borderWidth: 1,
  },
  sheetQuickText: {
    fontSize: 12,
    fontWeight: '700',
  },
  sheetScroll: {
    maxHeight: 380,
  },
  sheetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 11,
    gap: 10,
  },
  sheetRowLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  sheetRowText: {
    flex: 1,
    gap: 2,
  },
  sheetRowName: {
    fontSize: 14.5,
    fontWeight: '700',
  },
  sheetRowInfo: {
    fontSize: 11.5,
  },
  checkCircle: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footerErrorCard: {
    marginHorizontal: 14,
    marginVertical: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: 'center',
    gap: 6,
  },
  footerErrorText: {
    fontSize: 12.5,
    textAlign: 'center',
  },
});
