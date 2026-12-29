import { Ionicons } from '@expo/vector-icons';
import { Image as ExpoImage } from 'expo-image';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Dimensions,
  type FlatList as RNFlatList,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  FlatList as GHFlatList,
  GestureDetector,
  usePanGesture,
  useSimultaneousGestures,
} from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AiThreadChatModal, type AiChatFocusFloor } from '@/components/AiThreadChatModal';
import { AiThreadSummaryCard } from '@/components/AiThreadSummaryCard';
import { BBCodeRenderer, PostImageBlock } from '@/components/BBCodeRenderer';
import { CatgirlBackdrop } from '@/components/CatgirlBackdrop';
import { GlassSurface } from '@/components/GlassSurface';
import { HotRepliesCard } from '@/components/HotRepliesCard';
import { ImageViewerModal } from '@/components/ImageViewerModal';
import { PageDialModal } from '@/components/PageDialModal';
import { ReadingSettingsModal } from '@/components/ReadingSettingsModal';
import { getCardShadow, getTextOutlineStyle } from '@/constants/ngaTheme';
import { ANDROID_SAFE_TEXT_PROPS } from '@/constants/textSafety';
import { useApp } from '@/context/AppContext';
import {
  summarizeThreadWithAi,
  type AiThreadFloorInput,
  type AiThreadSummaryData,
} from '@/services/aiAssistant';
import { fetchLabeledImagesAsBase64, useAiConfig } from '@/services/aiStorage';
import {
  bbCodeToPlainPreview,
  extractImagesFromBbNodes,
  parseBbCode,
  type BbNode,
} from '@/services/bbcodeParser';
import { copyTextNative } from '../../../modules/nga-native-tools';
import { ngaApi } from '@/services/ngaApi';
import {
  evaluateVerticalPull,
  formatNgaTime,
  isThreadScrollAtBottom,
  resolveImageUrl,
  resolveSwipePageTarget,
  type VerticalPullEvaluation,
} from '@/services/ngaJson';
import type { NgaFavorFolder, NgaPostAttachment, NgaPostItem, NgaThreadDetailResult } from '@/types/nga';
import { ngaAlert } from '@/services/ngaDialog';

function safeDecodeParam(raw?: string | string[]): string {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (!value) return '';
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function normalizeGalleryImageKey(rawUrl: string, attachBase?: string): string {
  const resolved = resolveImageUrl(rawUrl, attachBase) || rawUrl.trim();
  return resolved.replace(/\.(medium|thumb|thumb_s|thumb_ss)\.jpg$/i, '');
}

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

function abortableDelay(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.resolve();
  return new Promise<void>((resolve) => {
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

interface ParsedPostCacheEntry {
  nodes: BbNode[];
  inlineImages: string[];
  extraImgs: NgaPostAttachment[];
  commentNodes: BbNode[][];
}

interface ThreadFloorRowProps {
  item: NgaPostItem;
  isOp: boolean;
  isHighlighted: boolean;
  attachBaseUrl?: string;
  parsedEntry?: ParsedPostCacheEntry;
  voteDelta: number;
  onUserPress: (uid: number, name?: string, avatar?: string) => void;
  onCopyAuthor: (authorName: string) => void;
  onImagePress: (url: string) => void;
  onThreadPress: (nextTid: number, nextPid?: number) => void;
  onBoardPress: (nextFid: string, nextStid?: string, label?: string) => void;
  onVote: (post: NgaPostItem, value: 1 | -1) => void;
  onReply: (post: NgaPostItem) => void;
}

const ThreadFloorRow = React.memo(function ThreadFloorRow({
  item,
  isOp,
  isHighlighted,
  attachBaseUrl,
  parsedEntry,
  voteDelta,
  onUserPress,
  onCopyAuthor,
  onImagePress,
  onThreadPress,
  onBoardPress,
  onVote,
  onReply,
}: ThreadFloorRowProps) {
  const { palette } = useApp();
  const textOutline = getTextOutlineStyle(palette, 'normal');
  const subtleOutline = getTextOutlineStyle(palette, 'subtle');

  const fallbackParsed = useMemo<ParsedPostCacheEntry>(() => {
    if (parsedEntry) return parsedEntry;
    const nodes = item.content ? parseBbCode(item.content, attachBaseUrl) : [];
    const inlineImages = extractImagesFromBbNodes(nodes);
    const inlineNormSet = new Set(
      inlineImages.map((u) => normalizeGalleryImageKey(u, attachBaseUrl))
    );
    const extraImgs = item.attachs.filter(
      (a) => a.type === 'img' && a.url && !inlineNormSet.has(normalizeGalleryImageKey(a.url, attachBaseUrl))
    );
    const commentNodes = (item.comments || []).map((cm) =>
      cm.content ? parseBbCode(cm.content, attachBaseUrl) : []
    );
    return { nodes, inlineImages, extraImgs, commentNodes };
  }, [parsedEntry, item.content, item.attachs, item.comments, attachBaseUrl]);

  const totalRecommend = item.recommend + voteDelta;

  return (
    <View
      style={[
        styles.floorCard,
        getCardShadow(palette, 'sm'),
        {
          backgroundColor: palette.card,
          borderColor: isHighlighted ? palette.accent : palette.glassBorder,
          borderWidth: isHighlighted ? 2 : 1,
        },
      ]}
    >
      {/* Floor Header */}
      <View style={styles.floorHeader}>
        <Pressable
          onPress={() => onUserPress(item.authorid, item.author, item.avatar)}
          onLongPress={() => onCopyAuthor(item.author)}
          style={({ pressed }) => [
            {
              flexDirection: 'row',
              alignItems: 'center',
              gap: 10,
              flex: 1,
              opacity: pressed ? 0.72 : 1,
            },
          ]}
        >
          {item.avatar ? (
            <ExpoImage
              source={{ uri: item.avatar, headers: { Referer: 'https://bbs.nga.cn/' } }}
              style={styles.avatar}
              contentFit="cover"
              cachePolicy="memory-disk"
            />
          ) : (
            <View style={[styles.avatarFallback, { backgroundColor: palette.surfaceAlt }]}>
              <Text style={{ color: palette.textSecondary, fontWeight: '700', fontSize: 13 }}>
                {item.author.slice(0, 1).toUpperCase()}
              </Text>
            </View>
          )}

          <View style={styles.floorAuthorBox}>
            <View style={styles.authorNameLine}>
              <Text
                {...ANDROID_SAFE_TEXT_PROPS}
                style={[styles.authorName, textOutline, { color: palette.text }]}
                numberOfLines={1}
              >
                {item.author}
              </Text>
              {isOp ? (
                <View style={[styles.opBadge, { backgroundColor: palette.badgeOp }]}>
                  <Text {...ANDROID_SAFE_TEXT_PROPS} style={styles.opBadgeText}>
                    楼主
                  </Text>
                </View>
              ) : null}
              {cleanHonorLabel(item.authorGroup) ? (
                <Text
                  {...ANDROID_SAFE_TEXT_PROPS}
                  style={[styles.groupTag, subtleOutline, { color: palette.textMuted }]}
                  numberOfLines={1}
                >
                  {cleanHonorLabel(item.authorGroup)}
                </Text>
              ) : null}
            </View>
            <Text style={[styles.floorSub, subtleOutline, { color: palette.textMuted }]}>
              {item.postdate || formatNgaTime(item.postTimestamp)}
              {formatClientLabel(item.fromClient)
                ? ` · ${formatClientLabel(item.fromClient)}`
                : ''}
            </Text>
          </View>
        </Pressable>

        <View style={[styles.louPill, { backgroundColor: palette.surfaceAlt }]}>
          <Text {...ANDROID_SAFE_TEXT_PROPS} style={[styles.louText, { color: palette.textSecondary }]}>
            {item.lou === 0 ? '主楼' : `#${item.lou}`}
          </Text>
        </View>
      </View>

      {/* Floor Body */}
      <View style={styles.floorBody}>
        {item.content ? (
          <BBCodeRenderer
            content={item.content}
            parsedNodes={fallbackParsed.nodes}
            attachBaseUrl={attachBaseUrl}
            onImagePress={onImagePress}
            onThreadPress={onThreadPress}
            onBoardPress={onBoardPress}
          />
        ) : (
          <Text style={[styles.emptyContent, { color: palette.textMuted }]}>
            (该楼层正文为空或仅包含贴条)
          </Text>
        )}

        {/* Un-inlined Attachments */}
        {fallbackParsed.extraImgs.map((att, ai) => (
          <PostImageBlock
            key={`att_${item.pid}_${ai}`}
            url={att.url}
            onPress={onImagePress}
          />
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
              <Pressable
                onPress={() => onUserPress(cm.authorid, cm.author, cm.avatar)}
                onLongPress={() => onCopyAuthor(cm.author)}
                hitSlop={4}
                style={{ alignSelf: 'flex-start' }}
              >
                <Text style={[styles.commentAuthor, { color: palette.accent }]}>
                  {cm.author} · {cm.postdate}
                </Text>
              </Pressable>
              <BBCodeRenderer
                content={cm.content}
                parsedNodes={fallbackParsed.commentNodes[ci]}
                attachBaseUrl={attachBaseUrl}
                onImagePress={onImagePress}
                onThreadPress={onThreadPress}
                onBoardPress={onBoardPress}
                compact
              />
            </View>
          ))}
        </View>
      ) : null}

      {/* Floor Actions */}
      <View style={[styles.floorFooter, { borderTopColor: palette.divider }]}>
        <View style={styles.voteGroup}>
          <Pressable
            onPress={() => onVote(item, 1)}
            style={[styles.floorActionBtn, { backgroundColor: palette.surfaceAlt }]}
          >
            <Ionicons name="thumbs-up-outline" size={14} color={palette.textSecondary} />
            <Text style={[styles.floorActionText, subtleOutline, { color: palette.textSecondary }]}>
              {totalRecommend}
            </Text>
          </Pressable>
          <Pressable
            onPress={() => onVote(item, -1)}
            style={[styles.floorActionBtn, { backgroundColor: palette.surfaceAlt }]}
          >
            <Ionicons name="thumbs-down-outline" size={14} color={palette.textMuted} />
          </Pressable>
        </View>

        <Pressable
          onPress={() => onReply(item)}
          style={[styles.floorActionBtn, { backgroundColor: palette.accentSoft }]}
        >
          <Ionicons name="chatbox-ellipses-outline" size={14} color={palette.accent} />
          <Text style={[styles.floorActionText, subtleOutline, { color: palette.accent }]}>
            {item.lou === 0 ? '回复主题' : `回复 #${item.lou}`}
          </Text>
        </Pressable>
      </View>
    </View>
  );
});

export default function ThreadDetailScreen() {
  const params = useLocalSearchParams<{
    tid: string;
    pid?: string;
    page?: string;
    subject?: string;
    forumName?: string;
    authorid?: string;
    authorName?: string;
  }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { session, palette, fontScale, prevPageLanding, recordHistory, postMutationSignal } = useApp();
  const textOutline = getTextOutlineStyle(palette, 'normal');
  const subtleOutline = getTextOutlineStyle(palette, 'subtle');
  const lastHandledPostTsRef = useRef<number>(postMutationSignal?.ts || 0);

  const tid = Number(params.tid || 0);
  const initialPid = params.pid ? Number(params.pid) : undefined;
  const initialPage = params.page ? Math.max(1, Number(params.page) || 1) : 1;
  const initialFilterUid = params.authorid ? Number(params.authorid) || 0 : 0;
  const initialFilterName = safeDecodeParam(params.authorName);

  const listRef = useRef<RNFlatList<NgaPostItem>>(null);
  const [detail, setDetail] = useState<NgaThreadDetailResult | null>(null);
  const detailRef = useRef<NgaThreadDetailResult | null>(detail);
  detailRef.current = detail;
  const effectiveTid = detail?.tid && detail.tid > 0 ? detail.tid : tid;

  const [page, setPage] = useState(initialPage);
  const [onlyOp, setOnlyOp] = useState(false);
  const [filterAuthorId, setFilterAuthorId] = useState<number>(initialFilterUid);
  const [filterAuthorName, setFilterAuthorName] = useState<string>(initialFilterName);
  const [isPidSingleView, setIsPidSingleView] = useState(Boolean(initialPid && !params.page));
  const [isFavorited, setIsFavorited] = useState(false);
  const [favoritedFolderId, setFavoritedFolderId] = useState<string | null>(null);
  const [favorFolders, setFavorFolders] = useState<NgaFavorFolder[]>([]);
  const [favorModalVisible, setFavorModalVisible] = useState(false);
  const [favorBusy, setFavorBusy] = useState(false);
  const [favorError, setFavorError] = useState<string | null>(null);
  const favorBusyRef = useRef(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const refreshingRef = useRef(false);
  refreshingRef.current = refreshing;
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [targetPid, setTargetPid] = useState<number | undefined>(initialPid);

  const [jumpModalVisible, setJumpModalVisible] = useState(false);
  const [readingSheetVisible, setReadingSheetVisible] = useState(false);
  const [viewerVisible, setViewerVisible] = useState(false);
  const [viewerIndex, setViewerIndex] = useState(0);
  const [viewerOverrideImages, setViewerOverrideImages] = useState<string[] | null>(null);
  const [voteDeltas, setVoteDeltas] = useState<Record<number, number>>({});
  const votingPidsRef = useRef<Set<number>>(new Set());

  // Concurrency, abort & scroll-timer safety refs
  const isMountedRef = useRef(true);
  const requestIdRef = useRef(0);
  const loadAbortRef = useRef<AbortController | null>(null);
  const scrollTimersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
  const scrollRetryMapRef = useRef<Map<number, number>>(new Map());
  const pendingJumpPidRef = useRef<number | null>(null);

  // AI Assistant state
  const { config: aiConfig, runtime: aiRuntime } = useAiConfig();
  const [aiSummaryVisible, setAiSummaryVisible] = useState(false);
  const [aiSummaryLoading, setAiSummaryLoading] = useState(false);
  const [aiSummaryStatus, setAiSummaryStatus] = useState<string | null>(null);
  const [aiSummaryError, setAiSummaryError] = useState<string | null>(null);
  const [aiSummaryData, setAiSummaryData] = useState<AiThreadSummaryData | null>(null);
  const [aiSummaryFloorCount, setAiSummaryFloorCount] = useState(0);
  const [aiCollectedFloors, setAiCollectedFloors] = useState<AiThreadFloorInput[] | null>(null);
  const [aiChatVisible, setAiChatVisible] = useState(false);
  const [aiChatFocusFloor, setAiChatFocusFloor] = useState<AiChatFocusFloor | null>(null);
  const [aiReturnState, setAiReturnState] = useState<{
    source: 'chat' | 'summary';
    fromPage: number;
    jumpedFloor: number;
  } | null>(null);
  const aiFetchAbortRef = useRef<{ aborted: boolean }>({ aborted: false });
  const aiAbortControllerRef = useRef<AbortController | null>(null);
  const floorToPageMapRef = useRef<Map<number, number>>(new Map());
  const pendingJumpFloorRef = useRef<number | null>(null);

  // Auto-hiding floating HUD state
  const hudAnim = useRef(new Animated.Value(1)).current;
  const hudVisibleRef = useRef(true);
  const [hudVisible, setHudVisible] = useState(true);
  const lastScrollYRef = useRef(0);
  const scrollMetricsRef = useRef({ y: 0, layoutH: 0, contentH: 0 });
  const pinnedHudEdgeRef = useRef<'top' | 'bottom' | 'short' | null>('top');
  const pendingScrollToBottomUntilRef = useRef<number>(0);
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

  // Vertical overscroll pagination / last-page refresh indicator
  const [verticalHint, setVerticalHint] = useState<
    (VerticalPullEvaluation & { edge: 'top' | 'bottom' }) | null
  >(null);
  const verticalHintRef = useRef<
    (VerticalPullEvaluation & { edge: 'top' | 'bottom' }) | null
  >(null);

  const showToast = useCallback((msg: string) => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setToastMsg(msg);
    toastTimerRef.current = setTimeout(() => {
      if (isMountedRef.current) {
        setToastMsg((cur) => (cur === msg ? null : cur));
      }
      toastTimerRef.current = null;
    }, 2200);
  }, []);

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
      if (jumpModalOpenRef.current || pinnedHudEdgeRef.current !== null) return;
      idleTimerRef.current = setTimeout(() => {
        if (pinnedHudEdgeRef.current !== null || jumpModalOpenRef.current) return;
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
      if (autoHide && pinnedHudEdgeRef.current === null) {
        scheduleIdleHide(2200);
      } else {
        clearIdleTimer();
      }
    },
    [clearIdleTimer, hudAnim, scheduleIdleHide]
  );

  useEffect(() => {
    const anyModalOpen = jumpModalVisible || readingSheetVisible;
    jumpModalOpenRef.current = anyModalOpen;
    if (anyModalOpen) {
      showHud(false);
    } else if (hudVisibleRef.current && pinnedHudEdgeRef.current === null) {
      scheduleIdleHide(2000);
    }
  }, [jumpModalVisible, readingSheetVisible, scheduleIdleHide, showHud]);

  const clearAllScrollTimers = useCallback(() => {
    scrollTimersRef.current.forEach((t) => clearTimeout(t));
    scrollTimersRef.current.clear();
    scrollRetryMapRef.current.clear();
  }, []);

  const scheduleScrollTimer = useCallback((fn: () => void, delayMs: number) => {
    const timer = setTimeout(() => {
      scrollTimersRef.current.delete(timer);
      if (!isMountedRef.current) return;
      fn();
    }, delayMs);
    scrollTimersRef.current.add(timer);
    return timer;
  }, []);

  const safeScrollToIndex = useCallback((index: number, viewPosition = 0.12) => {
    if (!isMountedRef.current) return;
    const postsLen = detailRef.current?.posts?.length || 0;
    if (!Number.isInteger(index) || index < 0 || index >= postsLen) return;
    try {
      listRef.current?.scrollToIndex({ index, animated: true, viewPosition });
    } catch {
      // Handled safely without crashing
    }
  }, []);

  const abortAiSummary = useCallback(() => {
    aiFetchAbortRef.current.aborted = true;
    aiAbortControllerRef.current?.abort();
    aiAbortControllerRef.current = null;
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      loadAbortRef.current?.abort();
      loadAbortRef.current = null;
      abortAiSummary();
      clearIdleTimer();
      clearAllScrollTimers();
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }
    };
  }, [abortAiSummary, clearAllScrollTimers, clearIdleTimer]);

  const loadThread = useCallback(
    async (opts: {
      tidOverride?: number;
      targetPage?: number | 'e';
      pidQuery?: number;
      opFilter?: boolean;
      authorFilterId?: number;
      scrollToBottom?: boolean;
      preserveScroll?: boolean;
      onErrorRollback?: () => void;
    }): Promise<NgaThreadDetailResult | null> => {
      const reqId = ++requestIdRef.current;
      loadAbortRef.current?.abort();
      const controller = new AbortController();
      loadAbortRef.current = controller;
      clearAllScrollTimers();

      if (!opts.preserveScroll) {
        setLoading(true);
      }
      if (!detailRef.current) {
        setErrorMsg(null);
      }
      try {
        const effectiveOp = opts.opFilter !== undefined ? opts.opFilter : onlyOp;
        const effectiveFilterUid =
          opts.authorFilterId !== undefined ? opts.authorFilterId : filterAuthorId;
        const effectiveAuthorId = effectiveOp
          ? detailRef.current?.authorid || undefined
          : effectiveFilterUid > 0
            ? effectiveFilterUid
            : undefined;
        const reqTid = opts.tidOverride ?? (tid > 0 ? tid : detailRef.current?.tid || 0);

        const res = await ngaApi.fetchThreadDetail({
          tid: reqTid,
          pid: opts.pidQuery,
          page: opts.pidQuery ? undefined : opts.targetPage ?? 1,
          authorid: effectiveAuthorId,
          session,
          signal: controller.signal,
        });

        if (!isMountedRef.current || reqId !== requestIdRef.current || controller.signal.aborted) {
          return null;
        }

        // Clear local vote deltas for freshly fetched posts so server counts are never double-counted
        setVoteDeltas((prev) => {
          if (Object.keys(prev).length === 0) return prev;
          const next = { ...prev };
          for (const p of res.posts) delete next[p.pid];
          if (res.hotReplies) {
            for (const hr of res.hotReplies) delete next[hr.pid];
          }
          return next;
        });

        detailRef.current = res;
        setDetail(res);
        setPage(res.currentPage);
        setErrorMsg(null);

        const singlePidMode = Boolean(
          opts.pidQuery &&
            res.posts.length <= 1 &&
            (res.totalPages <= 1) &&
            (res.replies > 0 || (res.posts[0]?.lou ?? 0) > 0)
        );
        setIsPidSingleView(singlePidMode);

        for (const p of res.posts) {
          floorToPageMapRef.current.set(p.lou, res.currentPage);
        }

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

        // Auto-escape single-post pidQuery dead-end once we know detail.tid and floor lou
        if (singlePidMode && res.tid > 0 && opts.pidQuery) {
          const targetPost = res.posts.find((p) => p.pid === opts.pidQuery) || res.posts[0];
          const targetLou = targetPost?.lou ?? 0;
          const fullPage = Math.max(1, Math.floor(Math.max(0, targetLou) / 20) + 1);
          pendingJumpPidRef.current = opts.pidQuery;
          pendingJumpFloorRef.current = targetLou;
          setTargetPid(opts.pidQuery);
          return loadThread({
            tidOverride: res.tid,
            targetPage: fullPage,
            opFilter: false,
            authorFilterId: 0,
          });
        }

        const pendingFloor = pendingJumpFloorRef.current;
        const pendingPid = pendingJumpPidRef.current;
        if (pendingFloor !== null || pendingPid !== null) {
          pendingJumpFloorRef.current = null;
          pendingJumpPidRef.current = null;
          pendingScrollToBottomUntilRef.current = 0;
          const jumpIdx =
            pendingPid !== null
              ? res.posts.findIndex((p) => p.pid === pendingPid)
              : -1;
          const resolvedIdx =
            jumpIdx >= 0
              ? jumpIdx
              : pendingFloor !== null
                ? res.posts.findIndex((p) => p.lou === pendingFloor)
                : -1;
          if (resolvedIdx >= 0) {
            const matchedPost = res.posts[resolvedIdx];
            if (matchedPost?.pid > 0 && pendingPid !== null) {
              setTargetPid(matchedPost.pid);
            }
            scheduleScrollTimer(() => {
              safeScrollToIndex(resolvedIdx, 0.12);
            }, 260);
            const displayFloor = matchedPost?.lou ?? pendingFloor;
            showToast(
              displayFloor === 0
                ? '已定位到主楼'
                : `已跳转到第 ${res.currentPage} 页 #${displayFloor}`
            );
          } else {
            showToast(
              pendingFloor !== null
                ? `#${pendingFloor} 可能已被删除或折叠`
                : '目标楼层可能已被删除或折叠'
            );
          }
        } else if (opts.pidQuery) {
          pendingScrollToBottomUntilRef.current = 0;
          const idx = res.posts.findIndex((p) => p.pid === opts.pidQuery);
          if (idx >= 0) {
            scheduleScrollTimer(() => {
              safeScrollToIndex(idx, 0.1);
            }, 250);
          }
        } else if (opts.scrollToBottom) {
          pendingScrollToBottomUntilRef.current = Date.now() + 950;
          pinnedHudEdgeRef.current = 'bottom';
          showHud(false);
          requestAnimationFrame(() => {
            if (!isMountedRef.current) return;
            listRef.current?.scrollToEnd({ animated: false });
          });
          scheduleScrollTimer(() => {
            if (Date.now() <= pendingScrollToBottomUntilRef.current) {
              listRef.current?.scrollToEnd({ animated: false });
            }
          }, 260);
        } else if (opts.preserveScroll) {
          pendingScrollToBottomUntilRef.current = 0;
          pinnedHudEdgeRef.current = 'bottom';
          showHud(false);
        } else {
          pendingScrollToBottomUntilRef.current = 0;
          lastScrollYRef.current = 0;
          scrollMetricsRef.current.y = 0;
          pinnedHudEdgeRef.current = 'top';
          showHud(false);
          listRef.current?.scrollToOffset({ offset: 0, animated: false });
        }
        return res;
      } catch (err) {
        if (!isMountedRef.current || reqId !== requestIdRef.current || controller.signal.aborted) {
          return null;
        }
        pendingJumpFloorRef.current = null;
        pendingJumpPidRef.current = null;
        opts.onErrorRollback?.();
        const msg = err instanceof Error ? err.message : '加载帖子失败';
        if (detailRef.current) {
          showToast(msg);
        } else {
          setErrorMsg(msg);
        }
        return null;
      } finally {
        if (isMountedRef.current && reqId === requestIdRef.current) {
          if (!opts.preserveScroll) {
            setLoading(false);
          }
          if (loadAbortRef.current === controller) {
            loadAbortRef.current = null;
          }
        }
      }
    },
    [
      tid,
      session,
      onlyOp,
      filterAuthorId,
      params.forumName,
      recordHistory,
      showHud,
      showToast,
      clearAllScrollTimers,
      scheduleScrollTimer,
      safeScrollToIndex,
    ]
  );

  const openUserProfile = useCallback(
    (targetUid: number, targetName?: string, targetAvatar?: string) => {
      if (!targetUid || targetUid <= 0) {
        ngaAlert('匿名用户', '该楼层为匿名发言，无法查看个人资料。');
        return;
      }
      router.push({
        pathname: '/user/[uid]',
        params: {
          uid: String(targetUid),
          username: targetName || `UID:${targetUid}`,
          avatar: targetAvatar || '',
          fromTid: effectiveTid > 0 ? String(effectiveTid) : '',
        },
      });
    },
    [router, effectiveTid]
  );

  const handleNavigateThread = useCallback(
    (nextTid: number, nextPid?: number) => {
      router.push({
        pathname: '/thread/[tid]',
        params: {
          tid: String(nextTid),
          pid: nextPid ? String(nextPid) : '',
        },
      });
    },
    [router]
  );

  const handleNavigateBoard = useCallback(
    (nextFid: string, nextStid?: string, label?: string) => {
      router.push({
        pathname: '/board/[fid]',
        params: {
          fid: nextFid || '0',
          stid: nextStid || '',
          name: label || '',
        },
      });
    },
    [router]
  );

  useEffect(() => {
    if (initialPid && !params.page) {
      loadThread({ pidQuery: initialPid });
    } else {
      loadThread({ targetPage: initialPage });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tid, initialPid]);

  // Immediately refresh and jump to last page when returning after posting a reply
  useFocusEffect(
    useCallback(() => {
      if (
        postMutationSignal &&
        postMutationSignal.kind === 'reply' &&
        (postMutationSignal.tid === tid || (effectiveTid > 0 && postMutationSignal.tid === effectiveTid)) &&
        postMutationSignal.ts > lastHandledPostTsRef.current
      ) {
        lastHandledPostTsRef.current = postMutationSignal.ts;
        setOnlyOp(false);
        setFilterAuthorId(0);
        setFilterAuthorName('');
        setTargetPid(undefined);
        floorToPageMapRef.current.clear();
        loadThread({
          targetPage: 'e',
          opFilter: false,
          authorFilterId: 0,
          scrollToBottom: true,
        });
      }
    }, [postMutationSignal, tid, effectiveTid, loadThread])
  );

  // Parse each floor's BBCode & comments once per detail load so renderItem / gallery / AI reuse it
  const parsedPostMap = useMemo(() => {
    const map = new Map<string, ParsedPostCacheEntry>();
    if (!detail?.posts?.length) return map;
    for (const post of detail.posts) {
      const key = `${post.pid}_${post.lou}`;
      const nodes = post.content ? parseBbCode(post.content, detail.attachBaseUrl) : [];
      const inlineImages = extractImagesFromBbNodes(nodes);
      const inlineNormSet = new Set(
        inlineImages.map((u) => normalizeGalleryImageKey(u, detail.attachBaseUrl))
      );
      const extraImgs = post.attachs.filter(
        (a) =>
          a.type === 'img' &&
          a.url &&
          !inlineNormSet.has(normalizeGalleryImageKey(a.url, detail.attachBaseUrl))
      );
      const commentNodes = (post.comments || []).map((cm) =>
        cm.content ? parseBbCode(cm.content, detail.attachBaseUrl) : []
      );
      map.set(key, { nodes, inlineImages, extraImgs, commentNodes });
    }
    return map;
  }, [detail]);

  // Collect all images across posts, comments (贴条), attachments, and hot replies with normalized URL index
  const { allPageImages, imageIndexByKey } = useMemo(() => {
    if (!detail) {
      return { allPageImages: [] as string[], imageIndexByKey: new Map<string, number>() };
    }
    const urls: string[] = [];
    const keyToIdx = new Map<string, number>();
    const pushUrl = (rawUrl: string) => {
      const resolved = resolveImageUrl(rawUrl, detail.attachBaseUrl) || rawUrl.trim();
      if (!resolved) return;
      const normKey = normalizeGalleryImageKey(resolved, detail.attachBaseUrl);
      if (keyToIdx.has(normKey)) return;
      keyToIdx.set(normKey, urls.length);
      urls.push(resolved);
    };

    for (const post of detail.posts || []) {
      const cached = parsedPostMap.get(`${post.pid}_${post.lou}`);
      if (cached) {
        for (const u of cached.inlineImages) pushUrl(u);
        for (const a of post.attachs) {
          if (a.type === 'img') pushUrl(a.url);
        }
        for (const cmNodes of cached.commentNodes) {
          for (const u of extractImagesFromBbNodes(cmNodes)) pushUrl(u);
        }
      }
    }

    for (const hr of detail.hotReplies || []) {
      const hrNodes = hr.content ? parseBbCode(hr.content, detail.attachBaseUrl) : [];
      for (const u of extractImagesFromBbNodes(hrNodes)) pushUrl(u);
      for (const a of hr.attachs || []) {
        if (a.type === 'img') pushUrl(a.url);
      }
      for (const cm of hr.comments || []) {
        if (cm.content) {
          const cmNodes = parseBbCode(cm.content, detail.attachBaseUrl);
          for (const u of extractImagesFromBbNodes(cmNodes)) pushUrl(u);
        }
      }
    }

    return { allPageImages: urls, imageIndexByKey: keyToIdx };
  }, [detail, parsedPostMap]);

  const handleImagePress = useCallback(
    (url: string) => {
      const trimmed = (url || '').trim();
      if (!trimmed) return;
      const directIdx = allPageImages.indexOf(trimmed);
      if (directIdx >= 0) {
        setViewerOverrideImages(null);
        setViewerIndex(directIdx);
        setViewerVisible(true);
        return;
      }
      const normKey = normalizeGalleryImageKey(trimmed, detailRef.current?.attachBaseUrl);
      const normIdx = imageIndexByKey.get(normKey);
      if (normIdx !== undefined && normIdx >= 0) {
        setViewerOverrideImages(null);
        setViewerIndex(normIdx);
        setViewerVisible(true);
        return;
      }
      // Fallback: open single clicked image directly instead of jumping to wrong image #0
      setViewerOverrideImages([trimmed]);
      setViewerIndex(0);
      setViewerVisible(true);
    },
    [allPageImages, imageIndexByKey]
  );

  const handleAddToFolder = async (folder: NgaFavorFolder) => {
    if (!session || favorBusyRef.current) return;
    favorBusyRef.current = true;
    setFavorBusy(true);
    setFavorError(null);
    try {
      await ngaApi.addFavoriteThread(session, effectiveTid, 0, folder.id);
      if (!isMountedRef.current) return;
      setIsFavorited(true);
      setFavoritedFolderId(folder.id);
      setFavorError(null);
      setFavorModalVisible(false);
      showToast(`已收藏到「${folder.name}」`);
    } catch (err) {
      if (isMountedRef.current) {
        setFavorError(err instanceof Error ? err.message : '收藏操作失败');
      }
    } finally {
      favorBusyRef.current = false;
      if (isMountedRef.current) {
        setFavorBusy(false);
      }
    }
  };

  const handleToggleFavorite = async () => {
    if (!session) {
      ngaAlert('需要登录', '收藏帖子需要先登录 NGA 账号，是否前往登录？', [
        { text: '取消', style: 'cancel' },
        { text: '去登录', onPress: () => router.push('/login') },
      ]);
      return;
    }
    if (favorBusyRef.current) return;
    favorBusyRef.current = true;
    setFavorBusy(true);
    try {
      if (isFavorited) {
        await ngaApi.removeFavoriteThread(
          session,
          effectiveTid,
          0,
          1,
          favoritedFolderId || '1'
        );
        if (!isMountedRef.current) return;
        setIsFavorited(false);
        setFavoritedFolderId(null);
        showToast('已从收藏夹移除');
        return;
      }

      const folders =
        favorFolders.length > 0
          ? favorFolders
          : await ngaApi.fetchFavoriteFolders(session);
      if (!isMountedRef.current) return;
      setFavorFolders(folders);

      if (folders.length === 1) {
        await ngaApi.addFavoriteThread(session, effectiveTid, 0, folders[0].id);
        if (!isMountedRef.current) return;
        setIsFavorited(true);
        setFavoritedFolderId(folders[0].id);
        showToast(`已收藏到「${folders[0].name}」`);
      } else if (folders.length > 1) {
        setFavorError(null);
        setFavorModalVisible(true);
      } else {
        ngaAlert('未找到收藏夹', '请先在网页端或「收藏」页确认你的 NGA 收藏夹列表。');
      }
    } catch (err) {
      if (isMountedRef.current) {
        ngaAlert('操作失败', err instanceof Error ? err.message : '收藏操作失败');
      }
    } finally {
      favorBusyRef.current = false;
      if (isMountedRef.current) {
        setFavorBusy(false);
      }
    }
  };

  const handleToggleOnlyOp = () => {
    if (!detail?.authorid) return;
    const prevOnlyOp = onlyOp;
    const prevFilterUid = filterAuthorId;
    const prevFilterName = filterAuthorName;
    const prevTargetPid = targetPid;

    const next = !onlyOp;
    setOnlyOp(next);
    setFilterAuthorId(0);
    setFilterAuthorName('');
    setTargetPid(undefined);
    floorToPageMapRef.current.clear();
    pendingJumpFloorRef.current = null;
    pendingJumpPidRef.current = null;

    loadThread({
      targetPage: 1,
      opFilter: next,
      authorFilterId: 0,
      onErrorRollback: () => {
        setOnlyOp(prevOnlyOp);
        setFilterAuthorId(prevFilterUid);
        setFilterAuthorName(prevFilterName);
        setTargetPid(prevTargetPid);
      },
    });
  };

  const handleVote = useCallback(
    async (post: NgaPostItem, value: 1 | -1) => {
      if (!session) {
        ngaAlert('需要登录', '点赞/点踩需要登录 NGA 账号。');
        return;
      }
      if (votingPidsRef.current.has(post.pid)) return;
      votingPidsRef.current.add(post.pid);
      try {
        const delta = await ngaApi.votePost(session, post.tid || effectiveTid, post.pid, value);
        if (!isMountedRef.current) return;
        const appliedDelta = typeof delta === 'number' && Number.isFinite(delta) ? delta : value;
        if (appliedDelta !== 0) {
          setVoteDeltas((prev) => ({
            ...prev,
            [post.pid]: (prev[post.pid] || 0) + appliedDelta,
          }));
        } else {
          showToast('已记录评分');
        }
      } catch (err) {
        if (isMountedRef.current) {
          ngaAlert('评分失败', err instanceof Error ? err.message : '操作失败');
        }
      } finally {
        votingPidsRef.current.delete(post.pid);
      }
    },
    [effectiveTid, session, showToast]
  );

  const handleReplyFloor = useCallback(
    (post?: NgaPostItem) => {
      if (!session) {
        ngaAlert('需要登录', '回复帖子需要先登录 NGA 账号，是否前往登录？', [
          { text: '取消', style: 'cancel' },
          { text: '去登录', onPress: () => router.push('/login') },
        ]);
        return;
      }
      const curDetail = detailRef.current;
      const isReplyToOp = !post || post.pid <= 0 || post.lou === 0;
      const safeQuoteContent =
        !isReplyToOp && post?.content
          ? bbCodeToPlainPreview(post.content, 280)
          : '';
      router.push({
        pathname: '/compose',
        params: {
          action: isReplyToOp ? 'reply' : 'quote',
          tid: String(effectiveTid),
          pid: isReplyToOp ? '' : String(post.pid),
          fid: String(curDetail?.fid || 0),
          subject: curDetail?.subject || params.subject || '',
          quoteAuthor: isReplyToOp ? '' : post.author || '',
          quoteContent: safeQuoteContent,
        },
      });
    },
    [effectiveTid, params.subject, router, session]
  );

  const goPage = useCallback(
    (nextPage: number | 'e', opts?: { scrollToBottom?: boolean }) => {
      setTargetPid(undefined);
      showHud(false);
      loadThread({
        targetPage: nextPage,
        opFilter: onlyOp,
        scrollToBottom: opts?.scrollToBottom,
      });
    },
    [loadThread, onlyOp, showHud]
  );

  const handleViewFullThread = useCallback(() => {
    if (effectiveTid <= 0) return;
    const targetPost =
      (targetPid ? detailRef.current?.posts.find((p) => p.pid === targetPid) : undefined) ||
      detailRef.current?.posts[0];
    const targetLou = targetPost?.lou ?? 0;
    const estPage = Math.max(1, Math.floor(Math.max(0, targetLou) / 20) + 1);
    setOnlyOp(false);
    setFilterAuthorId(0);
    setFilterAuthorName('');
    floorToPageMapRef.current.clear();
    if (targetPost?.pid && targetPost.pid > 0) {
      pendingJumpPidRef.current = targetPost.pid;
      pendingJumpFloorRef.current = targetLou;
      setTargetPid(targetPost.pid);
    }
    loadThread({
      tidOverride: effectiveTid,
      targetPage: estPage,
      opFilter: false,
      authorFilterId: 0,
    });
  }, [effectiveTid, loadThread, targetPid]);

  const totalPages = detail?.totalPages || 1;
  const prevPageLandingRef = useRef(prevPageLanding);
  prevPageLandingRef.current = prevPageLanding;

  const refreshLastPage = useCallback(async () => {
    if (refreshingRef.current) return;
    const prevDetail = detailRef.current;
    const curPage = prevDetail?.currentPage || page;
    const prevCount = prevDetail?.posts.length || 0;
    const prevTotal = prevDetail?.totalPages || 1;
    const prevLastPid =
      prevDetail && prevDetail.posts.length > 0
        ? prevDetail.posts[prevDetail.posts.length - 1].pid
        : 0;

    setRefreshing(true);
    try {
      const res = await loadThread({
        targetPage: curPage,
        opFilter: onlyOp,
        preserveScroll: true,
      });
      if (!res) return;
      if (res.totalPages > prevTotal) {
        showToast(`已刷新 · 发现第 ${res.totalPages} 页，继续上拉可翻页`);
      } else if (res.posts.length > prevCount) {
        showToast(`已刷新 · 新增 ${res.posts.length - prevCount} 条回复`);
      } else if (
        res.posts.length > 0 &&
        res.posts[res.posts.length - 1].pid !== prevLastPid
      ) {
        showToast('已刷新最新回复');
      } else {
        showToast('已是最新回复');
      }
    } finally {
      if (isMountedRef.current) {
        setRefreshing(false);
      }
    }
  }, [loadThread, onlyOp, page, showToast]);

  const pagerRef = useRef({ page, totalPages, loading, goPage, refreshLastPage });
  pagerRef.current = { page, totalPages, loading, goPage, refreshLastPage };

  const swipeOffsetAnim = useRef(new Animated.Value(0)).current;
  const verticalOffsetAnim = useRef(new Animated.Value(0)).current;
  const swipeStartXRef = useRef(0);
  const pullStateRef = useRef<{
    startedAtTop: boolean;
    startedAtBottom: boolean;
    anchor: { edge: 'top' | 'bottom'; startTy: number } | null;
    lastEval: VerticalPullEvaluation | null;
  }>({
    startedAtTop: false,
    startedAtBottom: false,
    anchor: null,
    lastEval: null,
  });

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

  const resetVerticalPullVisual = useCallback(() => {
    pullStateRef.current.anchor = null;
    pullStateRef.current.lastEval = null;
    if (verticalHintRef.current !== null) {
      verticalHintRef.current = null;
      setVerticalHint(null);
    }
    Animated.spring(verticalOffsetAnim, {
      toValue: 0,
      useNativeDriver: true,
      speed: 24,
      bounciness: 4,
    }).start();
  }, [verticalOffsetAnim]);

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
      if (busy || refreshingRef.current) return;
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

  const handleVerticalPullBegin = useCallback(() => {
    pendingScrollToBottomUntilRef.current = 0;
    const { y, layoutH, contentH } = scrollMetricsRef.current;
    const isShort = layoutH > 0 && contentH > 0 && contentH <= layoutH + 20;
    const atTop = y <= 4 || isShort;
    const atBottom =
      isShort || (layoutH > 0 && contentH > 0 && y + layoutH >= contentH - 12);
    pullStateRef.current = {
      startedAtTop: atTop,
      startedAtBottom: atBottom,
      anchor: null,
      lastEval: null,
    };
  }, []);

  const handleVerticalPullUpdate = useCallback(
    (e: { translationY: number }) => {
      if (pagerRef.current.loading || refreshingRef.current) return;
      const { y, layoutH, contentH } = scrollMetricsRef.current;
      const isShort = layoutH > 0 && contentH > 0 && contentH <= layoutH + 20;
      const atTop = y <= 4 || isShort;
      const atBottom =
        isShort || (layoutH > 0 && contentH > 0 && y + layoutH >= contentH - 12);

      const ty = e.translationY;
      const state = pullStateRef.current;

      if (!state.anchor) {
        if (ty < -12 && atBottom) {
          state.anchor = { edge: 'bottom', startTy: state.startedAtBottom ? 0 : ty };
        } else if (ty > 12 && atTop) {
          state.anchor = { edge: 'top', startTy: state.startedAtTop ? 0 : ty };
        } else {
          return;
        }
      }

      const anchor = state.anchor;
      const stillAtEdge = anchor.edge === 'bottom' ? atBottom : atTop;
      const pullDistance =
        anchor.edge === 'bottom' ? -(ty - anchor.startTy) : ty - anchor.startTy;

      if (!stillAtEdge || pullDistance <= 6) {
        state.anchor = null;
        state.lastEval = null;
        verticalOffsetAnim.setValue(0);
        if (verticalHintRef.current !== null) {
          verticalHintRef.current = null;
          setVerticalHint(null);
        }
        return;
      }

      const { page: cur, totalPages: total } = pagerRef.current;
      const ev = evaluateVerticalPull({
        edge: anchor.edge,
        pullDistance,
        startedAtEdge:
          anchor.edge === 'bottom' ? state.startedAtBottom : state.startedAtTop,
        currentPage: cur,
        totalPages: total,
        prevPageLanding: prevPageLandingRef.current,
      });
      state.lastEval = ev;

      const maxShift = ev.mode === 'first_boundary' ? 18 : 44;
      const factor = ev.mode === 'first_boundary' ? 0.2 : 0.36;
      const shift = Math.min(maxShift, pullDistance * factor);
      verticalOffsetAnim.setValue(anchor.edge === 'bottom' ? -shift : shift);

      const prev = verticalHintRef.current;
      if (
        !prev ||
        prev.edge !== anchor.edge ||
        prev.mode !== ev.mode ||
        prev.ready !== ev.ready ||
        prev.targetPage !== ev.targetPage
      ) {
        const nextHint = { ...ev, edge: anchor.edge };
        verticalHintRef.current = nextHint;
        setVerticalHint(nextHint);
      }
    },
    [verticalOffsetAnim]
  );

  const handleVerticalPullDeactivate = useCallback(
    (e: { canceled: boolean }) => {
      const pendingEval = pullStateRef.current.lastEval;
      resetVerticalPullVisual();
      if (e.canceled || !pendingEval || !pendingEval.ready) return;
      const { loading: busy, goPage: navigate, refreshLastPage: refresh } = pagerRef.current;
      if (busy || refreshingRef.current) return;

      if (pendingEval.mode === 'next' && pendingEval.targetPage !== null) {
        navigate(pendingEval.targetPage);
      } else if (pendingEval.mode === 'prev' && pendingEval.targetPage !== null) {
        navigate(pendingEval.targetPage, {
          scrollToBottom: pendingEval.landing === 'bottom',
        });
      } else if (pendingEval.mode === 'refresh') {
        refresh().catch(() => undefined);
      }
    },
    [resetVerticalPullVisual]
  );

  const verticalPullConfig = useMemo(
    () => ({
      disableReanimated: true as const,
      runOnJS: true,
      activeOffsetY: [-14, 14] as [number, number],
      failOffsetX: [-20, 20] as [number, number],
      onBegin: handleVerticalPullBegin,
      onUpdate: handleVerticalPullUpdate,
      onDeactivate: handleVerticalPullDeactivate,
      onFinalize: resetVerticalPullVisual,
    }),
    [
      handleVerticalPullBegin,
      handleVerticalPullUpdate,
      handleVerticalPullDeactivate,
      resetVerticalPullVisual,
    ]
  );

  const verticalPullGesture = usePanGesture(verticalPullConfig);
  const combinedGesture = useSimultaneousGestures(swipeGesture, verticalPullGesture);

  const handleListScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      const y = Math.max(0, e.nativeEvent.contentOffset.y);
      const layoutH = e.nativeEvent.layoutMeasurement.height;
      const contentH = e.nativeEvent.contentSize.height;
      scrollMetricsRef.current = { y, layoutH, contentH };

      const dy = y - lastScrollYRef.current;
      lastScrollYRef.current = y;

      if (Date.now() <= pendingScrollToBottomUntilRef.current) {
        pinnedHudEdgeRef.current = 'bottom';
        showHud(false);
        return;
      }

      const isShort = layoutH > 0 && contentH > 0 && contentH <= layoutH + 28;
      if (isShort) {
        pinnedHudEdgeRef.current = 'short';
        showHud(false);
        return;
      }

      if (isThreadScrollAtBottom(y, layoutH, contentH, 56)) {
        pinnedHudEdgeRef.current = 'bottom';
        showHud(false);
        return;
      }

      if (y <= 24) {
        pinnedHudEdgeRef.current = 'top';
        showHud(false);
        return;
      }

      pinnedHudEdgeRef.current = null;
      if (Math.abs(dy) < 4) return;
      if (dy > 6 && y > 28) {
        hideHud();
      } else if (dy < -6) {
        showHud(true);
      }
    },
    [hideHud, showHud]
  );

  const handleListLayout = useCallback(
    (e: { nativeEvent: { layout: { height: number } } }) => {
      const layoutH = e.nativeEvent.layout.height;
      scrollMetricsRef.current.layoutH = layoutH;
      const { y, contentH } = scrollMetricsRef.current;
      if (layoutH > 0 && contentH > 0 && contentH <= layoutH + 28) {
        pinnedHudEdgeRef.current = 'short';
        showHud(false);
      } else if (isThreadScrollAtBottom(y, layoutH, contentH, 56)) {
        pinnedHudEdgeRef.current = 'bottom';
        showHud(false);
      }
    },
    [showHud]
  );

  const handleContentSizeChange = useCallback(
    (_w: number, contentH: number) => {
      scrollMetricsRef.current.contentH = contentH;
      const layoutH = scrollMetricsRef.current.layoutH;
      if (Date.now() <= pendingScrollToBottomUntilRef.current) {
        listRef.current?.scrollToEnd({ animated: false });
        if (layoutH > 0) {
          scrollMetricsRef.current.y = Math.max(0, contentH - layoutH);
        }
        pinnedHudEdgeRef.current = 'bottom';
        showHud(false);
        return;
      }
      if (layoutH > 0 && contentH > 0 && contentH <= layoutH + 28) {
        pinnedHudEdgeRef.current = 'short';
        showHud(false);
      }
    },
    [showHud]
  );

  const handleScrollSettle = useCallback(() => {
    const { y, layoutH, contentH } = scrollMetricsRef.current;
    if (
      (layoutH > 0 && contentH > 0 && contentH <= layoutH + 28) ||
      isThreadScrollAtBottom(y, layoutH, contentH, 56) ||
      y <= 24
    ) {
      pinnedHudEdgeRef.current = y <= 24 ? 'top' : 'bottom';
      showHud(false);
      return;
    }
    if (hudVisibleRef.current) {
      scheduleIdleHide(2000);
    }
  }, [scheduleIdleHide, showHud]);

  useEffect(() => {
    abortAiSummary();
    clearAllScrollTimers();
    setAiCollectedFloors(null);
    setAiSummaryData(null);
    setAiSummaryVisible(false);
    setAiSummaryError(null);
    setAiSummaryStatus(null);
    setAiSummaryLoading(false);
    setAiReturnState(null);
    setIsFavorited(false);
    setFavoritedFolderId(null);
    setFavorModalVisible(false);
    setFavorError(null);
    setVoteDeltas({});
    floorToPageMapRef.current.clear();
    pendingJumpFloorRef.current = null;
    pendingJumpPidRef.current = null;
    return () => {
      abortAiSummary();
    };
  }, [tid, abortAiSummary, clearAllScrollTimers]);

  useEffect(() => {
    setAiCollectedFloors(null);
  }, [onlyOp, filterAuthorId, aiConfig.floorLimit]);

  const mapNgaPostsToAiFloors = useCallback(
    (
      posts: NgaPostItem[],
      attachBaseUrl: string | undefined,
      opAuthorId: number | undefined,
      pageNum: number,
      cachedParsed?: Map<string, ParsedPostCacheEntry>
    ): AiThreadFloorInput[] =>
      posts.map((post) => {
        const cached = cachedParsed?.get(`${post.pid}_${post.lou}`);
        const inlineImgs = cached
          ? cached.inlineImages
          : extractImagesFromBbNodes(parseBbCode(post.content, attachBaseUrl));
        const extraImgs = post.attachs.filter((a) => a.type === 'img').map((a) => a.url);
        const imageUrls = Array.from(new Set([...inlineImgs, ...extraImgs]));
        const commentLines = post.comments
          .slice(0, 4)
          .map((c) => `[贴条 ${c.author}: ${bbCodeToPlainPreview(c.content, 120)}]`)
          .join(' ');
        const mainPlain = bbCodeToPlainPreview(post.content, 520);
        return {
          floor: post.lou,
          floorLabel: post.lou === 0 ? '#0(主楼)' : `#${post.lou}`,
          author: post.author,
          isOp: post.authorid === opAuthorId || post.lou === 0,
          text: commentLines ? `${mainPlain} ${commentLines}` : mainPlain,
          imageUrls,
          page: pageNum,
        };
      }),
    []
  );

  const aiFloorsInput = useMemo<AiThreadFloorInput[]>(() => {
    if (!detail?.posts?.length) return [];
    return mapNgaPostsToAiFloors(
      detail.posts,
      detail.attachBaseUrl,
      detail.authorid,
      detail.currentPage,
      parsedPostMap
    );
  }, [detail, mapNgaPostsToAiFloors, parsedPostMap]);

  const aiFloorsForChat = useMemo<AiThreadFloorInput[]>(() => {
    if (aiCollectedFloors && aiCollectedFloors.length > 0) return aiCollectedFloors;
    return aiFloorsInput;
  }, [aiCollectedFloors, aiFloorsInput]);

  const handleCancelAiSummary = useCallback(() => {
    abortAiSummary();
    setAiSummaryLoading(false);
    setAiSummaryStatus(null);
    setAiSummaryError(null);
    if (!aiSummaryData) {
      setAiSummaryVisible(false);
    }
    showToast('已取消 AI 读取');
  }, [abortAiSummary, aiSummaryData, showToast]);

  const runAiSummary = useCallback(
    async (forceRefresh = false) => {
      if (!detail || aiSummaryLoading) return;
      if (!aiRuntime.isConfigured) {
        setAiSummaryVisible(true);
        setAiSummaryError('尚未配置 AI 密钥或模型，点下方按钮前往「AI 助手设置」填入即可使用。');
        return;
      }

      abortAiSummary();
      const abortToken = { aborted: false };
      const abortController = new AbortController();
      aiFetchAbortRef.current = abortToken;
      aiAbortControllerRef.current = abortController;
      const isCancelled = () =>
        abortToken.aborted || abortController.signal.aborted || !isMountedRef.current;

      setAiSummaryVisible(true);
      setAiSummaryLoading(true);
      setAiSummaryError(null);
      setAiSummaryStatus('正在准备读取帖子楼层…');

      try {
        const effectiveCap = aiConfig.floorLimit === 0 ? 500 : Math.min(500, Math.max(20, aiConfig.floorLimit));
        const threadTotalPages = Math.max(1, detail.totalPages || 1);
        const maxPagesToScan = Math.min(threadTotalPages, Math.ceil(effectiveCap / 20), 25);

        let collectedFloors: AiThreadFloorInput[];

        if (!forceRefresh && aiCollectedFloors && aiCollectedFloors.length > 0) {
          collectedFloors = aiCollectedFloors;
        } else if (maxPagesToScan <= 1 && detail.currentPage === 1) {
          collectedFloors = aiFloorsInput;
        } else {
          const byFloor = new Map<number, AiThreadFloorInput>();
          const effectiveAuthorId = onlyOp
            ? detail.authorid || undefined
            : filterAuthorId > 0
              ? filterAuthorId
              : undefined;

          let networkFetches = 0;
          for (let p = 1; p <= maxPagesToScan; p++) {
            if (isCancelled()) return;
            setAiSummaryStatus(
              `正在读取第 ${p}/${maxPagesToScan} 页（已收集 ${byFloor.size} 层）…`
            );

            let pageFloors: AiThreadFloorInput[] = [];
            if (p === detail.currentPage) {
              pageFloors = mapNgaPostsToAiFloors(
                detail.posts,
                detail.attachBaseUrl,
                detail.authorid,
                p,
                parsedPostMap
              );
            } else {
              if (networkFetches > 0) {
                await abortableDelay(200, abortController.signal);
                if (isCancelled()) return;
              }
              networkFetches += 1;
              try {
                const pageRes = await ngaApi.fetchThreadDetail({
                  tid: effectiveTid,
                  page: p,
                  authorid: effectiveAuthorId,
                  session,
                  signal: abortController.signal,
                });
                if (isCancelled()) return;
                pageFloors = mapNgaPostsToAiFloors(
                  pageRes.posts,
                  pageRes.attachBaseUrl,
                  pageRes.authorid || detail.authorid,
                  p
                );
              } catch {
                if (isCancelled()) return;
                if (byFloor.size > 0) break;
                throw new Error(`读取第 ${p} 页楼层失败，请稍后重试`);
              }
            }

            for (const fl of pageFloors) {
              floorToPageMapRef.current.set(fl.floor, p);
              if (!byFloor.has(fl.floor)) {
                byFloor.set(fl.floor, fl);
              }
            }
            if (byFloor.size >= effectiveCap) break;
          }

          collectedFloors = Array.from(byFloor.values())
            .sort((a, b) => a.floor - b.floor)
            .slice(0, effectiveCap);
        }

        if (isCancelled()) return;
        if (collectedFloors.length === 0) {
          collectedFloors = aiFloorsInput;
        }
        setAiCollectedFloors(collectedFloors);
        setAiSummaryStatus(`已收集 ${collectedFloors.length} 层，AI 正在提炼省流总结…`);

        let images = undefined;
        let imageManifestNote: string | undefined;
        if (aiConfig.autoVision && aiRuntime.supportsVision && collectedFloors[0]?.imageUrls?.length) {
          const opFloor = collectedFloors[0];
          const fetched = await fetchLabeledImagesAsBase64(
            (opFloor.imageUrls || []).slice(0, 4).map((url) => ({
              url,
              label: `${opFloor.floorLabel} (${opFloor.author})`,
            })),
            {
              referer: 'https://bbs.nga.cn/',
              maxImages: 4,
              maxBytesPerImage: 4_500_000,
              maxTotalBytes: 10_000_000,
              timeoutMs: 10000,
              signal: abortController.signal,
            }
          );
          if (isCancelled()) return;
          if (fetched.images.length > 0) {
            images = fetched.images;
            imageManifestNote = `【主楼附带配图（共 ${fetched.images.length} 张）】\n${fetched.labels.map((l, i) => `图${i + 1}：${l}`).join('\n')}`;
          }
        }
        if (isCancelled()) return;

        const { data, includedCount } = await summarizeThreadWithAi({
          endpoint: aiRuntime,
          communityName: 'NGA 玩家社区',
          boardName: detail.forumName || params.forumName,
          title: detail.subject || params.subject || `帖子 #${effectiveTid}`,
          floors: collectedFloors,
          maxFloors: aiConfig.floorLimit,
          images,
          imageManifestNote,
          signal: abortController.signal,
        });
        if (isCancelled()) return;
        setAiSummaryData(data);
        setAiSummaryFloorCount(includedCount);
      } catch (err) {
        if (!isCancelled()) {
          setAiSummaryError(err instanceof Error ? err.message : '生成省流总结失败，请重试');
        }
      } finally {
        if (aiAbortControllerRef.current === abortController) {
          aiAbortControllerRef.current = null;
        }
        if (!isCancelled()) {
          setAiSummaryLoading(false);
          setAiSummaryStatus(null);
        }
      }
    },
    [
      abortAiSummary,
      aiCollectedFloors,
      aiConfig.autoVision,
      aiConfig.floorLimit,
      aiFloorsInput,
      aiRuntime,
      aiSummaryLoading,
      detail,
      effectiveTid,
      filterAuthorId,
      mapNgaPostsToAiFloors,
      onlyOp,
      params.forumName,
      params.subject,
      parsedPostMap,
      session,
    ]
  );

  const handleToggleAiSummary = useCallback(() => {
    if (aiSummaryVisible) {
      setAiSummaryVisible(false);
      return;
    }
    if (aiSummaryData || aiSummaryLoading) {
      setAiSummaryVisible(true);
      return;
    }
    runAiSummary(false);
  }, [aiSummaryData, aiSummaryLoading, aiSummaryVisible, runAiSummary]);

  const handleCopyAiSummary = useCallback(async () => {
    if (!aiSummaryData) return;
    const lines = [
      `【AI 省流】${detail?.subject || ''}`,
      aiSummaryData.conclusion,
      ...aiSummaryData.bullets.map(
        (b) => `• ${b.text}${b.floors.length ? ` (${b.floors.map((n) => `#${n}`).join(' ')})` : ''}`
      ),
    ];
    await copyTextNative(lines.join('\n'));
    showToast('已复制 AI 省流总结');
  }, [aiSummaryData, detail?.subject, showToast]);

  const handleJumpFloorFromAi = useCallback(
    (floorNum: number, source: 'chat' | 'summary' = 'summary') => {
      setAiReturnState({
        source,
        fromPage: page,
        jumpedFloor: floorNum,
      });

      const idx = (detail?.posts || []).findIndex((p) => p.lou === floorNum);
      if (idx >= 0) {
        scrollRetryMapRef.current.clear();
        safeScrollToIndex(idx, 0.12);
        showToast(floorNum === 0 ? '已定位到主楼' : `已定位到 #${floorNum}`);
        return;
      }

      const mappedPage = floorToPageMapRef.current.get(floorNum);
      const estimatedPage = Math.max(
        1,
        Math.min(totalPages, Math.floor(Math.max(0, floorNum) / 20) + 1)
      );
      const targetPage = mappedPage ?? estimatedPage;

      if (targetPage === page) {
        showToast(`#${floorNum} 可能已被删除或折叠`);
        return;
      }

      pendingJumpFloorRef.current = floorNum;
      pendingJumpPidRef.current = null;
      showToast(`正在跳转到第 ${targetPage} 页 #${floorNum}…`);
      loadThread({ targetPage, opFilter: onlyOp });
    },
    [detail?.posts, loadThread, onlyOp, page, safeScrollToIndex, showToast, totalPages]
  );

  const handleReturnToAiOrigin = useCallback(() => {
    if (!aiReturnState) return;
    const origin = aiReturnState;
    setAiReturnState(null);
    if (origin.source === 'chat') {
      setAiChatVisible(true);
    } else {
      setAiSummaryVisible(true);
      if (page !== origin.fromPage) {
        loadThread({ targetPage: origin.fromPage, opFilter: onlyOp });
      } else {
        listRef.current?.scrollToOffset({ offset: 0, animated: true });
      }
    }
  }, [aiReturnState, loadThread, onlyOp, page]);

  const handleCopyAuthorId = useCallback(
    async (authorName: string) => {
      const clean = (authorName || '').trim();
      if (!clean) return;
      await copyTextNative(clean);
      showToast(`已复制 ID：${clean}`);
    },
    [showToast]
  );

  const handleJumpToHotReply = useCallback(
    (hr: NgaPostItem) => {
      if (!hr.pid || hr.pid <= 0) return;
      setTargetPid(hr.pid);
      const idx = (detail?.posts || []).findIndex((p) => p.pid === hr.pid);
      if (idx >= 0) {
        scrollRetryMapRef.current.clear();
        safeScrollToIndex(idx, 0.12);
        showToast(hr.lou > 0 ? `已定位到 #${hr.lou}` : '已定位到原楼');
        return;
      }

      if (hr.lou > 0) {
        const mappedPage = floorToPageMapRef.current.get(hr.lou);
        const estimatedPage = Math.max(
          1,
          Math.min(totalPages, Math.floor(hr.lou / 20) + 1)
        );
        const targetPage = mappedPage ?? estimatedPage;
        pendingJumpFloorRef.current = hr.lou;
        pendingJumpPidRef.current = hr.pid;
        showToast(`正在跳转到第 ${targetPage} 页 #${hr.lou}…`);
        loadThread({ targetPage, opFilter: false, authorFilterId: 0 });
        return;
      }

      showToast('正在跳转到原楼…');
      loadThread({ pidQuery: hr.pid });
    },
    [detail?.posts, loadThread, safeScrollToIndex, showToast, totalPages]
  );

  const renderFloorItem = useCallback(
    ({ item }: { item: NgaPostItem }) => {
      const curDetail = detailRef.current;
      const isOp = curDetail ? item.authorid === curDetail.authorid : item.lou === 0;
      const isHighlighted = targetPid !== undefined && item.pid === targetPid;
      return (
        <ThreadFloorRow
          item={item}
          isOp={isOp}
          isHighlighted={isHighlighted}
          attachBaseUrl={curDetail?.attachBaseUrl}
          parsedEntry={parsedPostMap.get(`${item.pid}_${item.lou}`)}
          voteDelta={voteDeltas[item.pid] || 0}
          onUserPress={openUserProfile}
          onCopyAuthor={handleCopyAuthorId}
          onImagePress={handleImagePress}
          onThreadPress={handleNavigateThread}
          onBoardPress={handleNavigateBoard}
          onVote={handleVote}
          onReply={handleReplyFloor}
        />
      );
    },
    [
      targetPid,
      parsedPostMap,
      voteDeltas,
      openUserProfile,
      handleCopyAuthorId,
      handleImagePress,
      handleNavigateThread,
      handleNavigateBoard,
      handleVote,
      handleReplyFloor,
    ]
  );

  return (
    <View style={[styles.container, { backgroundColor: 'transparent' }]}>
      <CatgirlBackdrop />
      <Stack.Screen
        options={{
          title: detail?.forumName || params.forumName || `帖子 #${effectiveTid}`,
          headerRight: () => (
            <View style={styles.headerActions}>
              {aiConfig.enabled ? (
                <Pressable onPress={handleToggleAiSummary} hitSlop={8}>
                  <View
                    style={[
                      styles.headerTagBtn,
                      {
                        backgroundColor: aiSummaryVisible ? palette.accent : palette.accentSoft,
                        borderColor: palette.accent,
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 3,
                      },
                    ]}
                  >
                    <Ionicons
                      name="sparkles"
                      size={11}
                      color={aiSummaryVisible ? palette.accentText : palette.accent}
                    />
                    <Text
                      style={{
                        fontSize: 11,
                        fontWeight: '800',
                        color: aiSummaryVisible ? palette.accentText : palette.accent,
                      }}
                    >
                      AI
                    </Text>
                  </View>
                </Pressable>
              ) : null}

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
                onPress={() => {
                  const threadUrl = `https://bbs.nga.cn/read.php?tid=${effectiveTid}${page > 1 ? `&page=${page}` : ''}`;
                  const threadTitle = (detail?.subject || params.subject || `NGA 帖子 #${effectiveTid}`).trim();
                  Share.share({
                    title: threadTitle,
                    message: `${threadTitle}\n${threadUrl}`,
                    url: threadUrl,
                  }).catch(() => undefined);
                }}
                onLongPress={() =>
                  WebBrowser.openBrowserAsync(
                    `https://bbs.nga.cn/read.php?tid=${effectiveTid}&page=${page}`
                  ).catch(() => undefined)
                }
                hitSlop={8}
              >
                <Ionicons name="share-social-outline" size={20} color={palette.text} />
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
        <GestureDetector gesture={combinedGesture}>
          <Animated.View
            style={[
              styles.container,
              {
                transform: [
                  { translateX: swipeOffsetAnim },
                  { translateY: verticalOffsetAnim },
                ],
              },
            ]}
          >
            <GHFlatList
              ref={listRef}
              simultaneousWith={[swipeGesture, verticalPullGesture]}
              data={detail?.posts || []}
              keyExtractor={(item) => `post_${item.pid}_${item.lou}`}
              initialNumToRender={6}
              maxToRenderPerBatch={6}
              windowSize={7}
              removeClippedSubviews={Platform.OS === 'android'}
              contentContainerStyle={[
                styles.listContent,
                { paddingBottom: Math.max(92, insets.bottom + 76) },
              ]}
              overScrollMode="never"
              bounces={false}
              scrollEventThrottle={16}
              onLayout={handleListLayout}
              onContentSizeChange={handleContentSizeChange}
              onScrollBeginDrag={() => {
                pendingScrollToBottomUntilRef.current = 0;
              }}
              onScroll={handleListScroll}
              onScrollEndDrag={handleScrollSettle}
              onMomentumScrollEnd={handleScrollSettle}
              onScrollToIndexFailed={(info) => {
                const postsLen = detailRef.current?.posts?.length || 0;
                if (info.index < 0 || info.index >= postsLen) return;
                const attempts = scrollRetryMapRef.current.get(info.index) || 0;
                if (attempts >= 3) return;
                scrollRetryMapRef.current.set(info.index, attempts + 1);
                const offset = Math.max(0, info.averageItemLength * info.index);
                try {
                  listRef.current?.scrollToOffset({ offset, animated: true });
                } catch {
                  // ignore scroll offset failure
                }
                scheduleScrollTimer(() => {
                  safeScrollToIndex(info.index, 0.12);
                }, 180);
              }}
              ListFooterComponent={
                detail ? (
                  <View style={styles.listFooterCue}>
                    {refreshing ? (
                      <>
                        <ActivityIndicator size="small" color={palette.accent} />
                        <Text
                          {...ANDROID_SAFE_TEXT_PROPS}
                          style={[styles.listFooterText, subtleOutline, { color: palette.accent }]}
                        >
                          正在刷新最新回复…
                        </Text>
                      </>
                    ) : page < totalPages ? (
                      <>
                        <Ionicons name="chevron-up" size={14} color={palette.textMuted} />
                        <Text
                          {...ANDROID_SAFE_TEXT_PROPS}
                          style={[styles.listFooterText, subtleOutline, { color: palette.textMuted }]}
                        >
                          继续上拉进入第 {page + 1} 页
                        </Text>
                      </>
                    ) : (
                      <>
                        <Ionicons name="refresh-outline" size={13} color={palette.textMuted} />
                        <Text
                          {...ANDROID_SAFE_TEXT_PROPS}
                          style={[styles.listFooterText, subtleOutline, { color: palette.textMuted }]}
                        >
                          已至最末页 · 继续上拉刷新最新回复
                        </Text>
                      </>
                    )}
                  </View>
                ) : undefined
              }
          ListHeaderComponent={
            detail ? (
              <View>
                <Pressable
                  onPress={() => showHud(true)}
                  style={[
                    styles.threadHeader,
                    { backgroundColor: palette.surface, borderBottomColor: palette.divider },
                  ]}
                >
                  <Text
                    {...ANDROID_SAFE_TEXT_PROPS}
                    selectable
                    style={[
                      styles.threadTitle,
                      textOutline,
                      {
                        color: palette.text,
                        fontSize: Math.round(17.5 * fontScale * 10) / 10,
                        lineHeight: Math.round(24.5 * fontScale * 10) / 10,
                      },
                    ]}
                  >
                    {detail.subject}
                  </Text>
                  <View style={styles.threadMetaRow}>
                    <Text style={[styles.threadMeta, subtleOutline, { color: palette.textSecondary }]}>
                      楼主: {detail.author} · {detail.replies} 回复 · TID {detail.tid}
                    </Text>
                    {onlyOp ? (
                      <Text style={[styles.opFilterTag, { color: palette.accent }]}>
                        已开启只看楼主
                      </Text>
                    ) : filterAuthorId > 0 ? (
                      <Pressable
                        onPress={(e) => {
                          e.stopPropagation();
                          const prevUid = filterAuthorId;
                          const prevName = filterAuthorName;
                          setFilterAuthorId(0);
                          setFilterAuthorName('');
                          floorToPageMapRef.current.clear();
                          pendingJumpFloorRef.current = null;
                          loadThread({
                            targetPage: 1,
                            opFilter: false,
                            authorFilterId: 0,
                            onErrorRollback: () => {
                              setFilterAuthorId(prevUid);
                              setFilterAuthorName(prevName);
                            },
                          });
                        }}
                        hitSlop={6}
                      >
                        <Text style={[styles.opFilterTag, { color: palette.accent }]}>
                          只看 {filterAuthorName || `UID:${filterAuthorId}`} · 点击清除
                        </Text>
                      </Pressable>
                    ) : null}
                  </View>
                </Pressable>

                {aiConfig.enabled ? (
                  <AiThreadSummaryCard
                    visible={aiSummaryVisible}
                    loading={aiSummaryLoading}
                    loadingStatus={aiSummaryStatus}
                    error={aiSummaryError}
                    data={aiSummaryData}
                    includedCount={aiSummaryFloorCount}
                    modelLabel={aiRuntime.shortLabel}
                    onClose={() => setAiSummaryVisible(false)}
                    onCancelLoading={handleCancelAiSummary}
                    onRegenerate={() => runAiSummary(true)}
                    onCopy={handleCopyAiSummary}
                    onOpenChat={() => {
                      setAiChatFocusFloor(null);
                      setAiChatVisible(true);
                    }}
                    onOpenSettings={() => router.push('/ai-settings' as any)}
                    onJumpFloor={(fl) => handleJumpFloorFromAi(fl, 'summary')}
                  />
                ) : null}

                {detail.currentPage === 1 &&
                !onlyOp &&
                filterAuthorId === 0 &&
                detail.hotReplies &&
                detail.hotReplies.length > 0 ? (
                  <HotRepliesCard
                    tid={effectiveTid}
                    hotReplies={detail.hotReplies}
                    opAuthorId={detail.authorid}
                    attachBaseUrl={detail.attachBaseUrl}
                    fontScale={fontScale}
                    voteDeltas={voteDeltas}
                    onImagePress={handleImagePress}
                    onUserPress={openUserProfile}
                    onJumpToPost={handleJumpToHotReply}
                    onThreadPress={handleNavigateThread}
                    onBoardPress={handleNavigateBoard}
                  />
                ) : null}
              </View>
            ) : undefined
          }
          renderItem={renderFloorItem}
        />
          </Animated.View>
        </GestureDetector>
      )}

      {/* Live Vertical Pull-to-Page / Last-Page Refresh Feedback Pill */}
      {verticalHint ? (
        <View
          pointerEvents="none"
          style={[
            styles.verticalHintOverlay,
            verticalHint.edge === 'top'
              ? { top: 14 }
              : { bottom: Math.max(76, insets.bottom + 70) },
          ]}
        >
          <View
            style={[
              styles.swipeHintPill,
              getCardShadow(palette, 'md'),
              {
                backgroundColor: verticalHint.ready
                  ? palette.accent
                  : palette.isDark
                    ? 'rgba(34, 29, 25, 0.94)'
                    : 'rgba(255, 251, 241, 0.96)',
                borderColor: verticalHint.ready ? palette.accent : palette.border,
              },
            ]}
          >
            <Ionicons
              name={
                verticalHint.mode === 'first_boundary'
                  ? 'ban-outline'
                  : verticalHint.mode === 'refresh'
                    ? 'refresh-circle-outline'
                    : verticalHint.mode === 'next'
                      ? 'arrow-up-circle-outline'
                      : 'arrow-down-circle-outline'
              }
              size={16}
              color={verticalHint.ready ? palette.accentText : palette.textSecondary}
            />
            <Text
              {...ANDROID_SAFE_TEXT_PROPS}
              style={[
                styles.swipeHintText,
                { color: verticalHint.ready ? palette.accentText : palette.text },
              ]}
            >
              {verticalHint.mode === 'first_boundary'
                ? '已经是第 1 页'
                : verticalHint.mode === 'refresh'
                  ? verticalHint.ready
                    ? '松手刷新最新回复'
                    : '继续上拉刷新最新回复'
                  : verticalHint.mode === 'next'
                    ? verticalHint.ready
                      ? `松手进入第 ${verticalHint.targetPage} 页`
                      : `继续上拉进入第 ${verticalHint.targetPage} 页`
                    : verticalHint.ready
                      ? `松手返回第 ${verticalHint.targetPage} 页`
                      : `继续下拉返回第 ${verticalHint.targetPage} 页`}
            </Text>
          </View>
        </View>
      ) : null}

      {/* Refresh Result Toast */}
      {toastMsg && !verticalHint ? (
        <View
          pointerEvents="none"
          style={[
            styles.verticalHintOverlay,
            { bottom: Math.max(76, insets.bottom + 70) },
          ]}
        >
          <View
            style={[
              styles.toastPill,
              getCardShadow(palette, 'md'),
              {
                backgroundColor: palette.isDark
                  ? 'rgba(34, 29, 25, 0.94)'
                  : 'rgba(255, 251, 241, 0.96)',
                borderColor: palette.border,
              },
            ]}
          >
            <Ionicons name="checkmark-circle-outline" size={15} color={palette.accent} />
            <Text {...ANDROID_SAFE_TEXT_PROPS} style={[styles.toastText, { color: palette.text }]}>
              {toastMsg}
            </Text>
          </View>
        </View>
      ) : null}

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

      {/* Auto-Hiding Liquid Glass Floating Pagination Capsule & Reply FAB */}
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
        <Pressable
          onPress={() => {
            showHud(false);
            setReadingSheetVisible(true);
          }}
          style={({ pressed }) => [
            styles.floatingSettingsFab,
            { transform: [{ scale: pressed ? 0.93 : 1 }] },
          ]}
        >
          <GlassSurface
            variant="floating"
            borderRadius={24}
            style={styles.floatingSettingsGlass}
            contentStyle={styles.floatingSettingsInner}
          >
            <Ionicons
              name="options-outline"
              size={20}
              color={readingSheetVisible ? palette.accent : palette.text}
            />
          </GlassSurface>
        </Pressable>

        {isPidSingleView && effectiveTid > 0 ? (
          <GlassSurface
            variant="floating"
            borderRadius={25}
            contentStyle={styles.floatingCapsuleInner}
          >
            <Pressable
              disabled={loading || refreshing}
              onPress={handleViewFullThread}
              style={({ pressed }) => [
                styles.fullThreadBtn,
                {
                  backgroundColor: pressed ? palette.glassKeyPressed : 'transparent',
                  opacity: loading || refreshing ? 0.55 : 1,
                },
              ]}
            >
              {loading ? (
                <ActivityIndicator size="small" color={palette.accent} />
              ) : (
                <>
                  <Ionicons name="layers-outline" size={16} color={palette.accent} />
                  <Text style={[styles.fullThreadBtnText, textOutline, { color: palette.accent }]}>
                    查看完整主题
                  </Text>
                </>
              )}
            </Pressable>
          </GlassSurface>
        ) : (
          <GlassSurface
            variant="floating"
            borderRadius={25}
            contentStyle={styles.floatingCapsuleInner}
          >
            <Pressable
              disabled={page <= 1 || loading || refreshing}
              onPress={() => goPage(page - 1)}
              hitSlop={6}
              style={({ pressed }) => [
                styles.capsuleArrowBtn,
                {
                  backgroundColor: pressed ? palette.glassKeyPressed : 'transparent',
                  opacity: page <= 1 || loading || refreshing ? 0.28 : 1,
                },
              ]}
            >
              <Ionicons name="chevron-back" size={18} color={palette.text} />
            </Pressable>

            <View style={[styles.capsuleDivider, { backgroundColor: palette.divider }]} />

            <Pressable
              disabled={loading || refreshing}
              onPress={() => setJumpModalVisible(true)}
              style={({ pressed }) => [
                styles.capsulePageBtn,
                { backgroundColor: pressed ? palette.glassKeyPressed : 'transparent' },
              ]}
            >
              {loading && detail ? (
                <ActivityIndicator size="small" color={palette.accent} />
              ) : (
                <View style={styles.capsulePageRow}>
                  <Text style={[styles.capsulePageCurrent, textOutline, { color: palette.accent }]}>{page}</Text>
                  <Text style={[styles.capsulePageSep, subtleOutline, { color: palette.textMuted }]}>/</Text>
                  <Text style={[styles.capsulePageTotal, textOutline, { color: palette.textSecondary }]}>
                    {totalPages}
                  </Text>
                </View>
              )}
            </Pressable>

            <View style={[styles.capsuleDivider, { backgroundColor: palette.divider }]} />

            <Pressable
              disabled={page >= totalPages || loading || refreshing}
              onPress={() => goPage(page + 1)}
              hitSlop={6}
              style={({ pressed }) => [
                styles.capsuleArrowBtn,
                {
                  backgroundColor: pressed ? palette.glassKeyPressed : 'transparent',
                  opacity: page >= totalPages || loading || refreshing ? 0.28 : 1,
                },
              ]}
            >
              <Ionicons name="chevron-forward" size={18} color={palette.text} />
            </Pressable>
          </GlassSurface>
        )}

        <Pressable
          onPress={() => {
            showHud(true);
            handleReplyFloor(undefined);
          }}
          style={({ pressed }) => [
            styles.floatingReplyFab,
            getCardShadow(palette, 'glass'),
            {
              backgroundColor: palette.accent,
              borderColor: palette.isDark
                ? 'rgba(255, 255, 255, 0.26)'
                : 'rgba(255, 255, 255, 0.82)',
              transform: [{ scale: pressed ? 0.93 : 1 }],
            },
          ]}
        >
          <View
            pointerEvents="none"
            style={[styles.fabSheen, { backgroundColor: 'rgba(255, 255, 255, 0.24)' }]}
          />
          <Ionicons name="create-outline" size={20} color={palette.accentText} />
        </Pressable>
      </Animated.View>

      {/* iOS Liquid Glass Dial-Pad Page Jump Modal */}
      <PageDialModal
        visible={jumpModalVisible}
        currentPage={page}
        totalPages={totalPages}
        onJump={goPage}
        onClose={() => setJumpModalVisible(false)}
      />

      {/* Reading Display Settings Sheet (Font Size + Per-App Brightness) */}
      <ReadingSettingsModal
        visible={readingSheetVisible}
        onClose={() => setReadingSheetVisible(false)}
      />

      {/* Floating Quick Return Pill after jumping from AI Summary / Chat */}
      {aiConfig.enabled && aiReturnState && !aiChatVisible ? (
        <View
          pointerEvents="box-none"
          style={[styles.aiReturnPillWrap, { bottom: Math.max(82, insets.bottom + 76) }]}
        >
          <View
            style={[
              styles.aiReturnPill,
              getCardShadow(palette, 'md'),
              {
                backgroundColor: palette.glassStrongBg,
                borderColor: palette.accent,
              },
            ]}
          >
            <Pressable
              onPress={handleReturnToAiOrigin}
              style={({ pressed }) => [styles.aiReturnMainBtn, { opacity: pressed ? 0.72 : 1 }]}
            >
              <Ionicons name="return-up-back" size={15} color={palette.accent} />
              <Text {...ANDROID_SAFE_TEXT_PROPS} style={[styles.aiReturnText, { color: palette.accent }]}>
                {aiReturnState.source === 'chat' ? '返回 AI 追问' : '返回 AI 总结'}
              </Text>
            </Pressable>
            <View style={[styles.aiReturnSep, { backgroundColor: palette.divider }]} />
            <Pressable
              onPress={() => setAiReturnState(null)}
              hitSlop={8}
              style={styles.aiReturnCloseBtn}
            >
              <Ionicons name="close" size={14} color={palette.textMuted} />
            </Pressable>
          </View>
        </View>
      ) : null}

      {/* AI Thread Follow-Up Chat Bottom Sheet */}
      {aiConfig.enabled ? (
        <AiThreadChatModal
          visible={aiChatVisible}
          threadKey={String(effectiveTid)}
          threadTitle={detail?.subject || params.subject || `帖子 #${effectiveTid}`}
          boardName={detail?.forumName || params.forumName}
          floors={aiFloorsForChat}
          focusFloor={aiChatFocusFloor}
          suggestedQuestions={aiSummaryData?.suggestedQuestions}
          onJumpFloor={(fl) => handleJumpFloorFromAi(fl, 'chat')}
          onClose={() => setAiChatVisible(false)}
          onOpenSettings={() => router.push('/ai-settings' as any)}
        />
      ) : null}

      {/* Favorite Folder Picker Modal */}
      <Modal
        visible={favorModalVisible}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => {
          setFavorError(null);
          setFavorModalVisible(false);
        }}
      >
        <View style={styles.favorBackdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => {
              setFavorError(null);
              setFavorModalVisible(false);
            }}
          />
          <View style={styles.favorSheetHost}>
            <GlassSurface variant="floating" borderRadius={22} contentStyle={styles.favorSheetInner}>
              <View style={styles.favorHeader}>
                <View>
                  <Text {...ANDROID_SAFE_TEXT_PROPS} style={[styles.favorTitle, { color: palette.text }]}>
                    选择收藏夹
                  </Text>
                  <Text {...ANDROID_SAFE_TEXT_PROPS} style={[styles.favorSub, { color: palette.textMuted }]}>
                    点击将本帖收藏到指定夹子
                  </Text>
                </View>
                <Pressable
                  onPress={() => {
                    setFavorError(null);
                    setFavorModalVisible(false);
                  }}
                  hitSlop={8}
                >
                  <Ionicons name="close" size={20} color={palette.textSecondary} />
                </Pressable>
              </View>

              {favorError ? (
                <View
                  style={[
                    styles.favorErrorBox,
                    {
                      backgroundColor: palette.isDark
                        ? 'rgba(217, 74, 74, 0.18)'
                        : 'rgba(217, 74, 74, 0.10)',
                      borderColor: palette.danger,
                    },
                  ]}
                >
                  <Ionicons name="alert-circle-outline" size={15} color={palette.danger} />
                  <Text style={[styles.favorErrorText, { color: palette.danger }]}>
                    {favorError}
                  </Text>
                </View>
              ) : null}

              <ScrollView style={{ maxHeight: 320 }} contentContainerStyle={{ gap: 8 }}>
                {favorFolders.map((folder) => {
                  const selected = favoritedFolderId === folder.id;
                  return (
                    <Pressable
                      key={folder.id}
                      disabled={favorBusy}
                      onPress={() => handleAddToFolder(folder)}
                      style={({ pressed }) => [
                        styles.favorRow,
                        {
                          backgroundColor: pressed ? palette.surfaceAlt : palette.card,
                          borderColor: selected ? palette.accent : palette.glassBorder,
                        },
                      ]}
                    >
                      <Ionicons
                        name={selected ? 'star' : 'folder-outline'}
                        size={18}
                        color={selected ? palette.gold : palette.accent}
                      />
                      <Text
                        {...ANDROID_SAFE_TEXT_PROPS}
                        style={[styles.favorRowName, { color: palette.text }]}
                        numberOfLines={1}
                      >
                        {folder.name}
                      </Text>
                      {folder.count !== undefined ? (
                        <Text style={{ fontSize: 12, color: palette.textMuted }}>
                          {folder.count} 帖
                        </Text>
                      ) : null}
                      <Ionicons name="chevron-forward" size={15} color={palette.textMuted} />
                    </Pressable>
                  );
                })}
              </ScrollView>
            </GlassSurface>
          </View>
        </View>
      </Modal>

      <ImageViewerModal
        visible={viewerVisible}
        images={viewerOverrideImages ?? allPageImages}
        currentIndex={viewerIndex}
        onChangeIndex={setViewerIndex}
        onClose={() => {
          setViewerVisible(false);
          setViewerOverrideImages(null);
        }}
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
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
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
    borderRadius: 18,
    padding: 14,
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
    fontWeight: '700',
    paddingRight: 1,
  },
  swipeHintOverlay: {
    position: 'absolute',
    top: '44%',
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: 20,
  },
  verticalHintOverlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: 20,
  },
  listFooterCue: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingTop: 12,
    paddingBottom: 8,
  },
  listFooterText: {
    fontSize: 12,
    fontWeight: '600',
  },
  toastPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1,
  },
  toastText: {
    fontSize: 12.5,
    fontWeight: '700',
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
  favorBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(8, 7, 12, 0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  favorSheetHost: {
    width: '100%',
    maxWidth: 340,
  },
  favorSheetInner: {
    padding: 18,
    gap: 12,
  },
  favorHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  favorTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  favorSub: {
    fontSize: 11.5,
    marginTop: 2,
  },
  favorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 13,
    paddingVertical: 12,
    borderRadius: 14,
    borderWidth: 1,
  },
  favorRowName: {
    flex: 1,
    fontSize: 14,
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
  floatingCapsuleInner: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 48,
    paddingHorizontal: 6,
  },
  capsuleArrowBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  capsuleDivider: {
    width: StyleSheet.hairlineWidth,
    height: 16,
  },
  capsulePageBtn: {
    minWidth: 78,
    height: 38,
    borderRadius: 19,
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
    fontSize: 15,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  capsulePageSep: {
    fontSize: 12,
    fontWeight: '600',
  },
  capsulePageTotal: {
    fontSize: 13.5,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  floatingSettingsFab: {
    position: 'absolute',
    left: 18,
    width: 48,
    height: 48,
    borderRadius: 24,
  },
  floatingSettingsGlass: {
    width: 48,
    height: 48,
  },
  floatingSettingsInner: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  floatingReplyFab: {
    position: 'absolute',
    right: 18,
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 1.2,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  fabSheen: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: '46%',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
  },
  aiReturnPillWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: 35,
  },
  aiReturnPill: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 999,
    borderWidth: 1,
    overflow: 'hidden',
  },
  aiReturnMainBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingLeft: 14,
    paddingRight: 10,
    paddingVertical: 8,
  },
  aiReturnText: {
    fontSize: 12.5,
    fontWeight: '800',
  },
  aiReturnSep: {
    width: StyleSheet.hairlineWidth,
    height: 16,
  },
  aiReturnCloseBtn: {
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  fullThreadBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 38,
    paddingHorizontal: 16,
    borderRadius: 19,
  },
  fullThreadBtnText: {
    fontSize: 13.5,
    fontWeight: '800',
  },
  favorErrorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  favorErrorText: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '600',
    lineHeight: 17,
  },
});
