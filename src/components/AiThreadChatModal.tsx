import { Ionicons } from '@expo/vector-icons';
import { Image as ExpoImage } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { NgaPalette } from '@/constants/ngaTheme';
import { ANDROID_SAFE_TEXT_PROPS } from '@/constants/textSafety';
import { useApp } from '@/context/AppContext';
import {
  askThreadWithAi,
  extractAllFloorRefsFromReply,
  selectThreadImageCandidates,
  stripHtmlTags,
  type AiChatMessage,
  type AiImageInput,
  type AiThreadFloorInput,
} from '@/services/aiAssistant';
import {
  fetchLabeledImagesAsBase64,
  isSafeRemoteImageUrl,
  useAiConfig,
} from '@/services/aiStorage';
import { copyTextNative } from '../../modules/nga-native-tools';

export interface AiChatFocusFloor {
  floorLabel: string;
  author: string;
  text: string;
  imageUrls?: string[];
}

interface PickedLocalImage {
  id: string;
  uri: string;
  mimeType: string;
  base64: string;
  approxBytes: number;
}

interface DisplayChatMessage extends AiChatMessage {
  id: string;
  attachedPhotoCount?: number;
  autoVisionNote?: string;
}

interface CachedThreadImage {
  input: AiImageInput;
  approxBytes: number;
}

const MAX_PICKED_IMAGES = 10;
const MAX_SINGLE_PICKED_IMAGE_BYTES = 4_500_000;
const MAX_TOTAL_IMAGE_BYTES = 16 * 1024 * 1024;
const MAX_THREAD_AUTO_IMAGES = 12;
const MAX_THREAD_IMAGE_BYTES = 4_500_000;
const MAX_THREAD_TOTAL_IMAGE_BYTES = 12_000_000;
const MAX_THREAD_IMAGE_CACHE_ENTRIES = 24;
const MAX_THREAD_IMAGE_CACHE_BYTES = 24_000_000;
const MAX_CHAT_MESSAGES = 60;
const DEFAULT_SENDING_STATUS = '正在思考中…';
const USER_LOOKUP_PREFILL = '请总结本帖里以下用户的所有发言和观点（逐层标出 #楼号）： ';

const FALLBACK_PROMPTS = [
  '一句话总结这帖在聊啥',
  '楼里主要分哪几派，各自理由是什么？',
];

function formatFloorBadge(floor: number): string {
  return floor === 0 ? '主楼' : `#${floor}`;
}

function getCachedImageFootprintBytes(entry: CachedThreadImage): number {
  return Math.max(entry.approxBytes, entry.input.base64.length);
}

function getThreadImageCacheTotalBytes(cache: Map<string, CachedThreadImage>): number {
  let total = 0;
  for (const item of cache.values()) {
    total += getCachedImageFootprintBytes(item);
  }
  return total;
}

function putThreadImageCacheLru(
  cache: Map<string, CachedThreadImage>,
  url: string,
  entry: CachedThreadImage,
  protectedKeys?: ReadonlySet<string>
): void {
  const entryBytes = getCachedImageFootprintBytes(entry);
  if (entryBytes > MAX_THREAD_IMAGE_CACHE_BYTES) {
    return;
  }

  cache.delete(url);
  let totalBytes = getThreadImageCacheTotalBytes(cache);

  while (
    cache.size > 0 &&
    (cache.size >= MAX_THREAD_IMAGE_CACHE_ENTRIES ||
      totalBytes + entryBytes > MAX_THREAD_IMAGE_CACHE_BYTES)
  ) {
    let victimKey: string | undefined;
    for (const candidateKey of cache.keys()) {
      if (!protectedKeys?.has(candidateKey)) {
        victimKey = candidateKey;
        break;
      }
    }
    if (victimKey === undefined) {
      // Never evict images actively used in the current turn
      return;
    }
    const victim = cache.get(victimKey);
    cache.delete(victimKey);
    if (victim) {
      totalBytes -= getCachedImageFootprintBytes(victim);
    }
  }

  cache.set(url, entry);
}

function trimChatMessages(list: DisplayChatMessage[]): DisplayChatMessage[] {
  if (list.length <= MAX_CHAT_MESSAGES) return list;
  let trimmed = list.slice(list.length - MAX_CHAT_MESSAGES);
  if (trimmed.length > 0 && trimmed[0].role === 'assistant') {
    trimmed = trimmed.slice(1);
  }
  return trimmed;
}

function renderFloorInlineText(
  chunk: string,
  keyPrefix: string,
  bold: boolean,
  palette: NgaPalette,
  onJumpFloor?: (floor: number) => void
) {
  const parts = chunk.split(/((?:#\d{1,5}\b)|(?:第?\s*\d{1,5}\s*楼))/g);
  return parts.map((part, i) => {
    if (!part) return null;
    const m = part.match(/^#(\d{1,5})$|^第?\s*(\d{1,5})\s*楼$/);
    if (m && onJumpFloor) {
      const num = Number(m[1] || m[2]);
      if (Number.isFinite(num)) {
        return (
          <Text
            key={`${keyPrefix}_fl_${i}`}
            onPress={() => onJumpFloor(num)}
            style={{ color: palette.accent, fontWeight: '800', textDecorationLine: 'underline' }}
          >
            {part}
          </Text>
        );
      }
    }
    return (
      <Text
        key={`${keyPrefix}_tx_${i}`}
        style={bold ? { fontWeight: '800', color: palette.text } : undefined}
      >
        {part}
      </Text>
    );
  });
}

const AssistantMessageContent = React.memo(function AssistantMessageContent({
  msgId,
  content,
  isCopied,
  palette,
  onJumpFloor,
  onCopy,
}: {
  msgId: string;
  content: string;
  isCopied: boolean;
  palette: NgaPalette;
  onJumpFloor?: (floor: number) => void;
  onCopy: (text: string, msgId: string) => void;
}) {
  const floorRefs = useMemo(() => extractAllFloorRefsFromReply(content), [content]);
  const boldSegments = useMemo(() => content.split(/(\*\*[^*\n]+?\*\*)/g), [content]);

  return (
    <>
      <Text
        {...ANDROID_SAFE_TEXT_PROPS}
        selectable
        style={[styles.bubbleText, { color: palette.text }]}
      >
        {boldSegments.map((seg, idx) => {
          if (!seg) return null;
          if (seg.startsWith('**') && seg.endsWith('**') && seg.length > 4) {
            return (
              <React.Fragment key={`b_${idx}`}>
                {renderFloorInlineText(seg.slice(2, -2), `b_${idx}`, true, palette, onJumpFloor)}
              </React.Fragment>
            );
          }
          return (
            <React.Fragment key={`p_${idx}`}>
              {renderFloorInlineText(seg, `p_${idx}`, false, palette, onJumpFloor)}
            </React.Fragment>
          );
        })}
      </Text>
      {floorRefs.length > 0 && onJumpFloor ? (
        <View style={styles.replyFloorChips}>
          {floorRefs.map((fl) => (
            <Pressable
              key={`rfl_${msgId}_${fl}`}
              onPress={() => onJumpFloor(fl)}
              style={[styles.replyFloorChip, { backgroundColor: palette.accentSoft }]}
            >
              <Text style={[styles.replyFloorChipText, { color: palette.accent }]}>
                {formatFloorBadge(fl)}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      <Pressable
        onPress={() => onCopy(content, msgId)}
        hitSlop={6}
        style={styles.copyInlineBtn}
      >
        <Ionicons
          name={isCopied ? 'checkmark' : 'copy-outline'}
          size={12}
          color={palette.textMuted}
        />
        <Text style={[styles.copyInlineText, { color: palette.textMuted }]}>
          {isCopied ? '已复制' : '复制'}
        </Text>
      </Pressable>
    </>
  );
});

const ChatMessageRow = React.memo(function ChatMessageRow({
  msg,
  isCopied,
  palette,
  onJumpFloor,
  onCopy,
}: {
  msg: DisplayChatMessage;
  isCopied: boolean;
  palette: NgaPalette;
  onJumpFloor?: (floor: number) => void;
  onCopy: (text: string, msgId: string) => void;
}) {
  const isUser = msg.role === 'user';
  return (
    <View style={[styles.msgRow, isUser ? styles.msgRowUser : styles.msgRowBot]}>
      <View
        style={[
          styles.bubble,
          isUser
            ? { backgroundColor: palette.accent }
            : {
                backgroundColor: palette.surfaceAlt,
                borderColor: palette.glassBorder,
                borderWidth: 1,
              },
        ]}
      >
        {isUser ? (
          <>
            {msg.attachedPhotoCount ? (
              <View style={styles.userPhotoTag}>
                <Ionicons name="images-outline" size={12} color={palette.accentText} />
                <Text style={[styles.userPhotoTagText, { color: palette.accentText }]}>
                  已附带 {msg.attachedPhotoCount} 张相册图片
                </Text>
              </View>
            ) : msg.autoVisionNote ? (
              <View style={styles.userPhotoTag}>
                <Ionicons name="eye-outline" size={12} color={palette.accentText} />
                <Text style={[styles.userPhotoTagText, { color: palette.accentText }]}>
                  {msg.autoVisionNote}
                </Text>
              </View>
            ) : null}
            <Text
              {...ANDROID_SAFE_TEXT_PROPS}
              selectable
              style={[styles.bubbleText, { color: palette.accentText }]}
            >
              {msg.content}
            </Text>
          </>
        ) : (
          <AssistantMessageContent
            msgId={msg.id}
            content={msg.content}
            isCopied={isCopied}
            palette={palette}
            onJumpFloor={onJumpFloor}
            onCopy={onCopy}
          />
        )}
      </View>
    </View>
  );
});

export function AiThreadChatModal({
  visible,
  threadKey,
  threadTitle,
  boardName,
  floors,
  focusFloor,
  suggestedQuestions,
  onJumpFloor,
  onClose,
  onOpenSettings,
}: {
  visible: boolean;
  threadKey?: string;
  threadTitle: string;
  boardName?: string;
  floors: AiThreadFloorInput[];
  focusFloor?: AiChatFocusFloor | null;
  suggestedQuestions?: string[];
  onJumpFloor?: (floor: number) => void;
  onClose: () => void;
  onOpenSettings: () => void;
}) {
  const insets = useSafeAreaInsets();
  const { palette } = useApp();
  const { config, runtime } = useAiConfig();
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView> | null>(null);
  const inputRef = useRef<React.ComponentRef<typeof TextInput> | null>(null);

  const mountedRef = useRef(true);
  const requestIdRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);
  const sendingRef = useRef(false);
  const pickingRef = useRef(false);
  const msgSeqRef = useRef(0);
  const threadKeyRef = useRef(threadKey);
  const threadImageCacheRef = useRef<Map<string, CachedThreadImage>>(new Map());
  const pendingTurnRef = useRef<{
    userMsgId: string;
    rawInput: string;
    pickedImages: PickedLocalImage[];
  } | null>(null);
  const timersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const jumpTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [messages, setMessages] = useState<DisplayChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [pickedImages, setPickedImages] = useState<PickedLocalImage[]>([]);
  const [picking, setPicking] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendingStatus, setSendingStatus] = useState(DEFAULT_SENDING_STATUS);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);

  const nextMessageId = useCallback(() => {
    msgSeqRef.current += 1;
    return `msg_${msgSeqRef.current}_${Date.now()}`;
  }, []);

  const scheduleTimeout = useCallback((fn: () => void, delayMs: number) => {
    const id = setTimeout(() => {
      timersRef.current.delete(id);
      if (!mountedRef.current) return;
      fn();
    }, delayMs);
    timersRef.current.add(id);
    return id;
  }, []);

  const clearUiTimers = useCallback(() => {
    for (const id of timersRef.current) {
      clearTimeout(id);
    }
    timersRef.current.clear();
    if (copyTimerRef.current) {
      clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
  }, []);

  const abortInFlight = useCallback(
    (opts?: { rollbackPendingTurn?: boolean; restoreInputs?: boolean }) => {
      requestIdRef.current += 1;
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
        abortControllerRef.current = null;
      }
      sendingRef.current = false;
      const pending = pendingTurnRef.current;
      pendingTurnRef.current = null;

      if (opts?.rollbackPendingTurn && pending) {
        setMessages((prev) => prev.filter((m) => m.id !== pending.userMsgId));
        if (opts.restoreInputs) {
          if (pending.rawInput) {
            setInput((cur) => (cur.trim() ? cur : pending.rawInput));
          }
          if (pending.pickedImages.length > 0) {
            setPickedImages((cur) => (cur.length > 0 ? cur : pending.pickedImages));
          }
        }
      }

      setSending(false);
      setSendingStatus(DEFAULT_SENDING_STATUS);
    },
    []
  );

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      requestIdRef.current += 1;
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      sendingRef.current = false;
      pickingRef.current = false;
      pendingTurnRef.current = null;
      threadImageCacheRef.current.clear();
      clearUiTimers();
      if (jumpTimerRef.current) {
        clearTimeout(jumpTimerRef.current);
        jumpTimerRef.current = null;
      }
    };
  }, [clearUiTimers]);

  useEffect(() => {
    threadKeyRef.current = threadKey;
    abortInFlight();
    clearUiTimers();
    threadImageCacheRef.current.clear();
    setMessages([]);
    setPickedImages([]);
    setErrorMsg(null);
    setInput('');
    setCopiedMsgId(null);
  }, [threadKey, abortInFlight, clearUiTimers]);

  useEffect(() => {
    if (!visible) {
      abortInFlight({ rollbackPendingTurn: true, restoreInputs: true });
      clearUiTimers();
      threadImageCacheRef.current.clear();
      setErrorMsg(null);
      setCopiedMsgId(null);
    }
  }, [visible, abortInFlight, clearUiTimers]);

  useEffect(() => {
    if (!visible) return;
    const sub = Keyboard.addListener('keyboardDidShow', () => {
      scheduleTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);
    });
    return () => sub.remove();
  }, [visible, scheduleTimeout]);

  const promptRows = useMemo(() => {
    const aiSuggestions = (suggestedQuestions || [])
      .map((s) => s.trim())
      .filter(Boolean);
    const first = aiSuggestions[0] || FALLBACK_PROMPTS[0];
    const second = aiSuggestions[1] || FALLBACK_PROMPTS[1];
    return [
      {
        key: 'q1',
        icon: 'sparkles-outline' as const,
        label: first,
        mode: 'send' as const,
      },
      {
        key: 'q2',
        icon: 'chatbubble-ellipses-outline' as const,
        label: second,
        mode: 'send' as const,
      },
      {
        key: 'user_lookup',
        icon: 'person-outline' as const,
        label: '填入用户 ID，查看 TA 在本帖的全部发言',
        mode: 'prefill' as const,
      },
    ];
  }, [suggestedQuestions]);

  const pickedTotalBytes = useMemo(
    () => pickedImages.reduce((sum, img) => sum + img.approxBytes, 0),
    [pickedImages]
  );

  const handlePickAlbumImages = async () => {
    if (pickingRef.current || sendingRef.current || sending) return;
    const remaining = MAX_PICKED_IMAGES - pickedImages.length;
    if (remaining <= 0) {
      setErrorMsg(`最多可上传 ${MAX_PICKED_IMAGES} 张相册图片，请先删减后再选。`);
      return;
    }
    pickingRef.current = true;
    setPicking(true);
    const threadAtOpen = threadKeyRef.current;
    try {
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsMultipleSelection: true,
        selectionLimit: remaining,
        quality: 0.6,
        base64: true,
      });
      if (!mountedRef.current || threadKeyRef.current !== threadAtOpen || sendingRef.current) {
        return;
      }
      if (res.canceled || !res.assets?.length) return;

      const added: PickedLocalImage[] = [];
      let runningBytes = pickedTotalBytes;
      let oversizedSingleCount = 0;
      let oversizedTotalCount = 0;
      let unreadableCount = 0;
      let overLimitCount = 0;

      for (let i = 0; i < res.assets.length; i++) {
        if (added.length >= remaining) {
          overLimitCount += res.assets.length - i;
          break;
        }
        const asset = res.assets[i];
        if (!asset.base64) {
          unreadableCount += 1;
          continue;
        }
        const mimeType = asset.mimeType || 'image/jpeg';
        const approxBytes = Math.ceil((asset.base64.length * 3) / 4);
        if (approxBytes > MAX_SINGLE_PICKED_IMAGE_BYTES) {
          oversizedSingleCount += 1;
          continue;
        }
        if (runningBytes + approxBytes > MAX_TOTAL_IMAGE_BYTES) {
          oversizedTotalCount += 1;
          continue;
        }
        runningBytes += approxBytes;
        added.push({
          id: `pick_${Date.now()}_${i}`,
          uri: asset.uri,
          mimeType,
          base64: asset.base64,
          approxBytes,
        });
      }

      const rejectReasons: string[] = [];
      if (overLimitCount > 0) {
        rejectReasons.push(`${overLimitCount} 张超出最多 ${MAX_PICKED_IMAGES} 张上限`);
      }
      if (oversizedSingleCount > 0) {
        rejectReasons.push(`${oversizedSingleCount} 张单图超过 4.5 MB`);
      }
      if (oversizedTotalCount > 0) {
        rejectReasons.push(`${oversizedTotalCount} 张超出总计 16 MB 上限`);
      }
      if (unreadableCount > 0) {
        rejectReasons.push(`${unreadableCount} 张无法读取`);
      }

      if (added.length === 0) {
        setErrorMsg(
          rejectReasons.length > 0
            ? `所选图片已拒收（${rejectReasons.join('，')}），请选更小图片或删减后再试。`
            : '未能读取所选图片内容，请重试选择。'
        );
        return;
      }

      setPickedImages((prev) => {
        const next = [...prev];
        let total = next.reduce((s, item) => s + item.approxBytes, 0);
        for (const item of added) {
          if (next.length >= MAX_PICKED_IMAGES) break;
          if (total + item.approxBytes > MAX_TOTAL_IMAGE_BYTES) break;
          next.push(item);
          total += item.approxBytes;
        }
        return next;
      });

      if (rejectReasons.length > 0) {
        setErrorMsg(`已添加 ${added.length} 张图片，另有 ${rejectReasons.join('、')} 被自动跳过。`);
      } else {
        setErrorMsg(null);
      }
    } catch (err) {
      if (!mountedRef.current) return;
      setErrorMsg(err instanceof Error ? err.message : '打开相册选图失败');
    } finally {
      pickingRef.current = false;
      if (mountedRef.current) {
        setPicking(false);
      }
    }
  };

  const handleJumpFloor = useCallback(
    (floorNum: number) => {
      if (!onJumpFloor) return;
      Keyboard.dismiss();
      onClose();
      if (jumpTimerRef.current) {
        clearTimeout(jumpTimerRef.current);
      }
      jumpTimerRef.current = setTimeout(() => {
        jumpTimerRef.current = null;
        if (!mountedRef.current) return;
        onJumpFloor(floorNum);
      }, 120);
    },
    [onClose, onJumpFloor]
  );

  const handleStopGenerating = useCallback(() => {
    abortInFlight({ rollbackPendingTurn: true, restoreInputs: true });
    setErrorMsg(null);
  }, [abortInFlight]);

  const handleClearMessages = useCallback(() => {
    abortInFlight();
    clearUiTimers();
    setMessages([]);
    setErrorMsg(null);
    setCopiedMsgId(null);
  }, [abortInFlight, clearUiTimers]);

  const sendQuestion = async (rawQuestion: string) => {
    if (sendingRef.current || sending) return;
    sendingRef.current = true;
    let reqId: number | null = null;
    let controller: AbortController | null = null;
    let userMsgId: string | null = null;
    let pickedSnapshot: PickedLocalImage[] = [];

    try {
      pickedSnapshot = [...pickedImages];
      const q = rawQuestion.trim() || (pickedSnapshot.length > 0 ? '请帮我解读这些图片' : '');
      if (!q) return;

      if (!runtime.isConfigured) {
        setErrorMsg('尚未填写当前服务商的 API Key 或模型，请先前往「AI 助手设置」。');
        return;
      }

      if (pickedSnapshot.length > 0) {
        const totalBytes = pickedSnapshot.reduce((sum, img) => sum + img.approxBytes, 0);
        if (totalBytes > MAX_TOTAL_IMAGE_BYTES) {
          const mb = (totalBytes / (1024 * 1024)).toFixed(1);
          setErrorMsg(`所选图片总体积约 ${mb} MB，超过接口常见上限（16 MB），请删减几张后再发。`);
          return;
        }
      }

      abortControllerRef.current?.abort();
      const currentController = new AbortController();
      controller = currentController;
      abortControllerRef.current = currentController;
      const currentReqId = ++requestIdRef.current;
      reqId = currentReqId;

      setErrorMsg(null);
      setInput('');
      setPickedImages([]);
      const historySnapshot: AiChatMessage[] = messages.map((m) => ({
        role: m.role,
        content: m.content,
      }));
      const currentUserMsgId = nextMessageId();
      userMsgId = currentUserMsgId;
      const baseUserMsg: DisplayChatMessage = {
        id: currentUserMsgId,
        role: 'user',
        content: q,
        attachedPhotoCount: pickedSnapshot.length > 0 ? pickedSnapshot.length : undefined,
      };
      pendingTurnRef.current = {
        userMsgId: currentUserMsgId,
        rawInput: rawQuestion,
        pickedImages: pickedSnapshot,
      };
      setMessages((prev) => trimChatMessages([...prev, baseUserMsg]));
      setSending(true);
      setSendingStatus('正在准备上下文…');
      scheduleTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);

      let images: AiImageInput[] | undefined;
      let imageManifestNote: string | undefined;

      if (pickedSnapshot.length > 0) {
        images = pickedSnapshot.map((p) => ({
          mimeType: p.mimeType,
          base64: p.base64,
        }));
        imageManifestNote = `【本次随消息附带了用户手动上传的 ${images.length} 张图片，请结合图片内容回答】`;
      } else if (config.autoVision && runtime.supportsVision) {
        const { selected, omittedFloors } = selectThreadImageCandidates({
          floors,
          question: q,
          focusFloor,
          maxImages: MAX_THREAD_AUTO_IMAGES,
        });
        const uniqueSafeCandidates: Array<{ url: string; label: string }> = [];
        const seenCandidateUrls = new Set<string>();
        for (const c of selected) {
          const cleanUrl = c.url.trim();
          if (!isSafeRemoteImageUrl(cleanUrl) || seenCandidateUrls.has(cleanUrl)) continue;
          seenCandidateUrls.add(cleanUrl);
          uniqueSafeCandidates.push({
            url: cleanUrl,
            label: `${c.floorLabel} (${c.author})`,
          });
        }

        if (uniqueSafeCandidates.length > 0) {
          const resolvedByUrl = new Map<string, CachedThreadImage>();
          const missingItems: Array<{ url: string; label: string }> = [];
          const turnCacheHits = new Set<string>();
          let cachedBytes = 0;

          for (const cand of uniqueSafeCandidates) {
            const cached = threadImageCacheRef.current.get(cand.url);
            if (cached) {
              if (cachedBytes + cached.approxBytes <= MAX_THREAD_TOTAL_IMAGE_BYTES) {
                // Refresh LRU recency on hit
                threadImageCacheRef.current.delete(cand.url);
                threadImageCacheRef.current.set(cand.url, cached);
                turnCacheHits.add(cand.url);
                resolvedByUrl.set(cand.url, cached);
                cachedBytes += cached.approxBytes;
              }
            } else {
              missingItems.push(cand);
            }
          }

          let failedCount = 0;
          if (missingItems.length > 0) {
            const remainingBudget = MAX_THREAD_TOTAL_IMAGE_BYTES - cachedBytes;
            if (remainingBudget > 0) {
              setSendingStatus(`正在自动拉取 ${missingItems.length} 张帖内配图…`);
              const fetched = await fetchLabeledImagesAsBase64(
                missingItems.map((item, idx) => ({
                  url: item.url,
                  label: String(idx),
                })),
                {
                  referer: 'https://bbs.nga.cn/',
                  maxImages: missingItems.length,
                  maxBytesPerImage: MAX_THREAD_IMAGE_BYTES,
                  maxTotalBytes: remainingBudget,
                  timeoutMs: 10000,
                  signal: currentController.signal,
                }
              );
              if (
                !mountedRef.current ||
                currentReqId !== requestIdRef.current ||
                currentController.signal.aborted
              ) {
                return;
              }
              failedCount += fetched.failedCount;
              for (let i = 0; i < fetched.images.length; i++) {
                const origIdx = Number(fetched.labels[i]);
                const orig = missingItems[origIdx];
                if (!orig) continue;
                const img = fetched.images[i];
                const approxBytes = Math.ceil((img.base64.length * 3) / 4);
                const entry: CachedThreadImage = { input: img, approxBytes };
                putThreadImageCacheLru(threadImageCacheRef.current, orig.url, entry, turnCacheHits);
                turnCacheHits.add(orig.url);
                resolvedByUrl.set(orig.url, entry);
              }
            } else {
              failedCount += missingItems.length;
            }
          }

          const finalImages: AiImageInput[] = [];
          const finalLabels: string[] = [];
          let totalBytes = 0;
          for (const cand of uniqueSafeCandidates) {
            const entry = resolvedByUrl.get(cand.url);
            if (!entry) continue;
            if (totalBytes + entry.approxBytes > MAX_THREAD_TOTAL_IMAGE_BYTES) continue;
            totalBytes += entry.approxBytes;
            finalImages.push(entry.input);
            finalLabels.push(cand.label);
          }

          if (finalImages.length > 0) {
            images = finalImages;
            const manifestLines = finalLabels.map((lbl, i) => `图${i + 1}：${lbl}`);
            imageManifestNote = `【本次随消息附带的帖内配图对应楼层（共 ${finalImages.length} 张）】\n${manifestLines.join('\n')}`;
            const omittedText =
              omittedFloors.length > 0
                ? `（另有 ${omittedFloors.slice(0, 4).map((f) => `#${f}`).join('、')} 等带图，点名楼号可看）`
                : '';
            const autoNote = `已自动附带 ${finalImages.length} 张帖内配图${omittedText}`;
            setMessages((prev) =>
              prev.map((m) => (m.id === currentUserMsgId ? { ...m, autoVisionNote: autoNote } : m))
            );
          } else if (failedCount > 0) {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === currentUserMsgId
                  ? { ...m, autoVisionNote: '帖内配图拉取失败或超限，本次仅按文字回答' }
                  : m
              )
            );
          }
        }
      }

      if (
        !mountedRef.current ||
        currentReqId !== requestIdRef.current ||
        currentController.signal.aborted
      ) {
        return;
      }

      setSendingStatus(DEFAULT_SENDING_STATUS);
      const focusNote = focusFloor
        ? `${focusFloor.floorLabel} ${focusFloor.author}：${stripHtmlTags(focusFloor.text).slice(0, 600)}`
        : undefined;

      const res = await askThreadWithAi({
        endpoint: runtime,
        communityName: 'NGA 玩家社区',
        boardName,
        title: threadTitle,
        floors,
        maxFloors: config.floorLimit,
        history: historySnapshot,
        question: q,
        images,
        imageManifestNote,
        focusFloorNote: focusNote,
        signal: currentController.signal,
      });

      if (
        !mountedRef.current ||
        currentReqId !== requestIdRef.current ||
        currentController.signal.aborted
      ) {
        return;
      }

      pendingTurnRef.current = null;
      const assistantMsg: DisplayChatMessage = {
        id: nextMessageId(),
        role: 'assistant',
        content: res.text,
      };
      setMessages((prev) => trimChatMessages([...prev, assistantMsg]));
      scheduleTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 100);
    } catch (err) {
      if (
        reqId === null ||
        !controller ||
        !mountedRef.current ||
        reqId !== requestIdRef.current ||
        controller.signal.aborted
      ) {
        return;
      }
      pendingTurnRef.current = null;
      // Roll back the unpaired user turn so strict alternating-role APIs (Claude / DeepSeek Reasoner) never get stuck in HTTP 400
      if (userMsgId) {
        const rollbackId = userMsgId;
        setMessages((prev) => prev.filter((m) => m.id !== rollbackId));
      }
      if (rawQuestion) {
        setInput((cur) => (cur.trim() ? cur : rawQuestion));
      }
      if (pickedSnapshot.length > 0) {
        setPickedImages((cur) => (cur.length > 0 ? cur : pickedSnapshot));
      }
      setErrorMsg(err instanceof Error ? err.message : '请求失败，请检查 AI 设置或网络');
    } finally {
      if (controller && abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      if (reqId === null || reqId === requestIdRef.current) {
        sendingRef.current = false;
        if (mountedRef.current && reqId !== null) {
          setSending(false);
          setSendingStatus(DEFAULT_SENDING_STATUS);
        }
      }
    }
  };

  const handleCopyReply = useCallback(async (text: string, msgId: string) => {
    await copyTextNative(text);
    if (!mountedRef.current) return;
    setCopiedMsgId(msgId);
    if (copyTimerRef.current) {
      clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = setTimeout(() => {
      copyTimerRef.current = null;
      if (!mountedRef.current) return;
      setCopiedMsgId((cur) => (cur === msgId ? null : cur));
    }, 1500);
  }, []);

  const canSend = !sending && (Boolean(input.trim()) || pickedImages.length > 0);
  const focusPreviewText = focusFloor ? stripHtmlTags(focusFloor.text) : '';
  const jumpHandlerProp = onJumpFloor ? handleJumpFloor : undefined;

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.backdrop}
      >
        <Pressable style={styles.dismissArea} onPress={onClose} />
        <View
          style={[
            styles.sheet,
            {
              backgroundColor: palette.isDark ? 'rgba(24,21,29,0.98)' : 'rgba(250,245,237,0.98)',
              borderColor: palette.glassBorder,
              paddingBottom: Math.max(12, insets.bottom + 8),
            },
          ]}
        >
          <View style={styles.handleWrap}>
            <View style={[styles.handle, { backgroundColor: palette.divider }]} />
          </View>

          <View style={[styles.header, { borderBottomColor: palette.divider }]}>
            <View style={styles.headerLeft}>
              <View style={[styles.sparkCircle, { backgroundColor: palette.accent }]}>
                <Ionicons name="sparkles" size={14} color={palette.accentText} />
              </View>
              <View style={{ flex: 1 }}>
                <Text {...ANDROID_SAFE_TEXT_PROPS} style={[styles.headerTitle, { color: palette.text }]}>
                  问问 AI 助手（当前帖）
                </Text>
                <Text
                  {...ANDROID_SAFE_TEXT_PROPS}
                  numberOfLines={1}
                  style={[styles.headerSub, { color: palette.textMuted }]}
                >
                  {runtime.shortLabel} · 已挂载 {floors.length} 层
                </Text>
              </View>
            </View>

            <View style={styles.headerRight}>
              {messages.length > 0 ? (
                <Pressable onPress={handleClearMessages} hitSlop={8} style={styles.iconBtn}>
                  <Ionicons name="trash-outline" size={18} color={palette.textMuted} />
                </Pressable>
              ) : null}
              <Pressable
                onPress={() => {
                  onClose();
                  onOpenSettings();
                }}
                hitSlop={8}
                style={styles.iconBtn}
              >
                <Ionicons name="settings-outline" size={18} color={palette.textSecondary} />
              </Pressable>
              <Pressable onPress={onClose} hitSlop={8} style={styles.iconBtn}>
                <Ionicons name="close" size={20} color={palette.textSecondary} />
              </Pressable>
            </View>
          </View>

          {focusFloor ? (
            <View
              style={[
                styles.focusBanner,
                { backgroundColor: palette.surfaceAlt, borderLeftColor: palette.accent },
              ]}
            >
              <Text
                {...ANDROID_SAFE_TEXT_PROPS}
                numberOfLines={2}
                style={[styles.focusText, { color: palette.textSecondary }]}
              >
                已定位 {focusFloor.floorLabel} ({focusFloor.author})：{focusPreviewText || '（图片楼层）'}
              </Text>
            </View>
          ) : null}

          <ScrollView
            ref={scrollRef}
            style={styles.chatScroll}
            contentContainerStyle={styles.chatContent}
            keyboardShouldPersistTaps="handled"
          >
            {messages.length === 0 ? (
              <View style={styles.emptyWrap}>
                <Text {...ANDROID_SAFE_TEXT_PROPS} style={[styles.emptyTitle, { color: palette.text }]}>
                  想了解这个帖子的什么？
                </Text>

                <View style={styles.promptList}>
                  {promptRows.map((item) => (
                    <Pressable
                      key={item.key}
                      disabled={sending}
                      onPress={() => {
                        if (item.mode === 'send') {
                          sendQuestion(item.label);
                        } else {
                          setInput(USER_LOOKUP_PREFILL);
                          scheduleTimeout(() => inputRef.current?.focus(), 40);
                        }
                      }}
                      style={({ pressed }) => [
                        styles.promptListRow,
                        { backgroundColor: pressed ? palette.surfaceAlt : 'transparent' },
                      ]}
                    >
                      <Ionicons
                        name={item.icon}
                        size={18}
                        color={item.mode === 'prefill' ? palette.gold : palette.accent}
                        style={styles.promptRowIcon}
                      />
                      <Text
                        {...ANDROID_SAFE_TEXT_PROPS}
                        style={[styles.promptRowText, { color: palette.text }]}
                      >
                        {item.label}
                      </Text>
                    </Pressable>
                  ))}
                </View>

                <Text {...ANDROID_SAFE_TEXT_PROPS} style={[styles.emptyHint, { color: palette.textMuted }]}>
                  长按楼层昵称可复制 ID；提问中打「22楼」会自动附带该楼配图
                </Text>
              </View>
            ) : (
              messages.map((msg) => (
                <ChatMessageRow
                  key={msg.id}
                  msg={msg}
                  isCopied={copiedMsgId === msg.id}
                  palette={palette}
                  onJumpFloor={jumpHandlerProp}
                  onCopy={handleCopyReply}
                />
              ))
            )}

            {sending ? (
              <View style={[styles.msgRow, styles.msgRowBot]}>
                <View
                  style={[
                    styles.bubble,
                    styles.thinkingBubble,
                    { backgroundColor: palette.surfaceAlt, borderColor: palette.glassBorder, borderWidth: 1 },
                  ]}
                >
                  <ActivityIndicator size="small" color={palette.accent} />
                  <Text style={[styles.thinkingText, { color: palette.textMuted }]}>{sendingStatus}</Text>
                  <Pressable
                    onPress={handleStopGenerating}
                    hitSlop={8}
                    style={[
                      styles.stopInlineBtn,
                      { backgroundColor: palette.dangerSoft, borderColor: palette.danger },
                    ]}
                  >
                    <Ionicons name="stop" size={10} color={palette.danger} />
                    <Text style={[styles.stopInlineText, { color: palette.danger }]}>停止生成</Text>
                  </Pressable>
                </View>
              </View>
            ) : null}

            {errorMsg ? (
              <View
                style={[
                  styles.errBanner,
                  { backgroundColor: palette.dangerSoft, borderColor: palette.danger },
                ]}
              >
                <Text {...ANDROID_SAFE_TEXT_PROPS} style={[styles.errBannerText, { color: palette.danger }]}>
                  {errorMsg}
                </Text>
                <Pressable
                  onPress={() => {
                    onClose();
                    onOpenSettings();
                  }}
                  style={[styles.errSettingBtn, { backgroundColor: palette.accent }]}
                >
                  <Text style={{ fontSize: 11.5, fontWeight: '700', color: palette.accentText }}>
                    去设置
                  </Text>
                </Pressable>
              </View>
            ) : null}
          </ScrollView>

          {pickedImages.length > 0 ? (
            <View style={[styles.pickedBar, { borderTopColor: palette.divider }]}>
              <View style={styles.pickedMetaRow}>
                <Text style={[styles.pickedMetaText, { color: palette.textMuted }]}>
                  已选相册图片 {pickedImages.length}/{MAX_PICKED_IMAGES}（
                  {(pickedTotalBytes / (1024 * 1024)).toFixed(1)}/16 MB）
                </Text>
                <Pressable onPress={() => setPickedImages([])} hitSlop={8}>
                  <Text style={[styles.pickedClearText, { color: palette.accent }]}>清空</Text>
                </Pressable>
              </View>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                style={styles.pickedStripScroll}
                contentContainerStyle={styles.pickedStripContent}
              >
                {pickedImages.map((img) => (
                  <View key={img.id} style={styles.pickedThumbWrap}>
                    <ExpoImage
                      source={{ uri: img.uri }}
                      style={[styles.pickedThumb, { borderColor: palette.glassBorder }]}
                      contentFit="cover"
                    />
                    <Pressable
                      onPress={() =>
                        setPickedImages((prev) => prev.filter((item) => item.id !== img.id))
                      }
                      hitSlop={6}
                      style={styles.pickedRemoveBtn}
                    >
                      <Ionicons name="close" size={11} color="#FFFFFF" />
                    </Pressable>
                  </View>
                ))}
              </ScrollView>
            </View>
          ) : null}

          <View style={[styles.inputRow, { borderTopColor: palette.divider }]}>
            <Pressable
              disabled={sending || picking}
              onPress={handlePickAlbumImages}
              style={[
                styles.visionBtn,
                {
                  backgroundColor: pickedImages.length > 0 ? palette.accentSoft : palette.surfaceAlt,
                  borderColor: pickedImages.length > 0 ? palette.accent : palette.divider,
                  opacity: sending || picking ? 0.45 : 1,
                },
              ]}
            >
              <Ionicons
                name="image-outline"
                size={18}
                color={pickedImages.length > 0 ? palette.accent : palette.textSecondary}
              />
              {pickedImages.length > 0 ? (
                <View style={[styles.visionBadge, { backgroundColor: palette.accent }]}>
                  <Text style={styles.visionBadgeText}>{pickedImages.length}</Text>
                </View>
              ) : null}
            </Pressable>
            <TextInput
              ref={inputRef}
              value={input}
              onChangeText={setInput}
              placeholder="提问、打楼号看图，或粘贴 ID 查发言…"
              placeholderTextColor={palette.textMuted}
              returnKeyType="send"
              onSubmitEditing={() => {
                if (!sendingRef.current && !sending) sendQuestion(input);
              }}
              style={[
                styles.textInput,
                {
                  backgroundColor: palette.surfaceAlt,
                  borderColor: palette.divider,
                  color: palette.text,
                },
              ]}
            />
            {sending ? (
              <Pressable
                onPress={handleStopGenerating}
                accessibilityLabel="停止生成"
                style={[styles.sendBtn, { backgroundColor: palette.danger }]}
              >
                <Ionicons name="stop" size={16} color="#FFFFFF" />
              </Pressable>
            ) : (
              <Pressable
                disabled={!canSend}
                onPress={() => sendQuestion(input)}
                style={[
                  styles.sendBtn,
                  {
                    backgroundColor: palette.accent,
                    opacity: canSend ? 1 : 0.45,
                  },
                ]}
              >
                <Ionicons name="arrow-up" size={18} color={palette.accentText} />
              </Pressable>
            )}
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'flex-end',
  },
  dismissArea: { flex: 1, minHeight: 48 },
  sheet: {
    height: '82%',
    maxHeight: '90%',
    minHeight: 300,
    flexShrink: 1,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    overflow: 'hidden',
  },
  handleWrap: { alignItems: 'center', paddingTop: 8, paddingBottom: 4 },
  handle: { width: 38, height: 4, borderRadius: 99 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  headerLeft: { flexDirection: 'row', alignItems: 'center', gap: 9, flex: 1 },
  sparkCircle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: { fontSize: 14.5, fontWeight: '800' },
  headerSub: { fontSize: 11.5, marginTop: 1 },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  iconBtn: { padding: 6 },
  focusBanner: {
    marginHorizontal: 14,
    marginTop: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
    borderLeftWidth: 3,
  },
  focusText: { fontSize: 12, lineHeight: 17 },
  chatScroll: { flex: 1 },
  chatContent: { padding: 14, gap: 10, flexGrow: 1 },
  emptyWrap: {
    paddingTop: 18,
    paddingHorizontal: 6,
    gap: 14,
  },
  emptyTitle: { fontSize: 16, fontWeight: '800', paddingHorizontal: 8 },
  promptList: { gap: 4 },
  promptListRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 11,
    paddingHorizontal: 10,
    borderRadius: 12,
  },
  promptRowIcon: { width: 20, textAlign: 'center' },
  promptRowText: { flex: 1, fontSize: 14, lineHeight: 20, fontWeight: '500' },
  emptyHint: { fontSize: 11.5, lineHeight: 17, paddingHorizontal: 10, marginTop: 4 },
  msgRow: { flexDirection: 'row' },
  msgRowUser: { justifyContent: 'flex-end' },
  msgRowBot: { justifyContent: 'flex-start' },
  bubble: {
    maxWidth: '88%',
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 9,
    gap: 6,
  },
  bubbleText: { fontSize: 13.5, lineHeight: 20 },
  userPhotoTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    opacity: 0.9,
  },
  userPhotoTagText: { fontSize: 11, fontWeight: '700' },
  replyFloorChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    paddingTop: 2,
  },
  replyFloorChip: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 7,
  },
  replyFloorChipText: {
    fontSize: 11.5,
    fontWeight: '800',
  },
  copyInlineBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-end',
    gap: 4,
    paddingTop: 2,
  },
  copyInlineText: { fontSize: 11 },
  thinkingBubble: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  thinkingText: { fontSize: 12.5 },
  stopInlineBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  stopInlineText: { fontSize: 11, fontWeight: '700' },
  errBanner: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  errBannerText: { flex: 1, fontSize: 12, lineHeight: 17 },
  errSettingBtn: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 },
  pickedBar: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingTop: 8,
    paddingBottom: 6,
    gap: 6,
  },
  pickedMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  pickedMetaText: { fontSize: 11.5, fontWeight: '600' },
  pickedClearText: { fontSize: 11.5, fontWeight: '700' },
  pickedStripScroll: { flexGrow: 0, flexShrink: 0 },
  pickedStripContent: { gap: 8, paddingVertical: 2 },
  pickedThumbWrap: { position: 'relative' },
  pickedThumb: {
    width: 54,
    height: 54,
    borderRadius: 10,
    borderWidth: 1,
  },
  pickedRemoveBtn: {
    position: 'absolute',
    top: -4,
    right: -4,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: 'rgba(0,0,0,0.68)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  visionBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  visionBadge: {
    position: 'absolute',
    top: -3,
    right: -3,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    paddingHorizontal: 3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  visionBadgeText: {
    color: '#FFFFFF',
    fontSize: 9.5,
    fontWeight: '800',
  },
  textInput: {
    flex: 1,
    minHeight: 38,
    maxHeight: 96,
    borderRadius: 19,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 8,
    fontSize: 13.5,
  },
  sendBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
