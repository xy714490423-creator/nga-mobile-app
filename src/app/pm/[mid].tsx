import { Ionicons } from '@expo/vector-icons';
import { Image as ExpoImage } from 'expo-image';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BBCodeRenderer } from '@/components/BBCodeRenderer';
import { CatgirlBackdrop } from '@/components/CatgirlBackdrop';
import { ImageViewerModal } from '@/components/ImageViewerModal';
import { getCardShadow, getTextOutlineStyle } from '@/constants/ngaTheme';
import { ANDROID_SAFE_TEXT_PROPS } from '@/constants/textSafety';
import { useApp } from '@/context/AppContext';
import { ngaApi } from '@/services/ngaApi';
import { formatNgaTime } from '@/services/ngaJson';
import type { NgaPmDetailResult, NgaPmMessage } from '@/types/nga';
import { ngaAlert } from '@/services/ngaDialog';

export default function PmDetailScreen() {
  const params = useLocalSearchParams<{ mid: string; subject?: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { session, palette } = useApp();
  const textOutline = getTextOutlineStyle(palette, 'normal');
  const subtleOutline = getTextOutlineStyle(palette, 'subtle');

  const mid = Number(params.mid || 0);
  const isValidMid = Number.isFinite(mid) && mid > 0;
  const myUid = Number(session?.uid || 0);
  const listRef = useRef<FlatList<NgaPmMessage>>(null);

  const [detail, setDetail] = useState<NgaPmDetailResult | null>(null);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [replyText, setReplyText] = useState('');
  const [sending, setSending] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [viewerUrl, setViewerUrl] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const reqIdRef = useRef(0);
  const sendingRef = useRef(false);
  const leavingRef = useRef(false);
  const detailRef = useRef<NgaPmDetailResult | null>(detail);
  detailRef.current = detail;
  const pageRef = useRef(page);
  pageRef.current = page;
  const scrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearScrollTimer = useCallback(() => {
    if (scrollTimerRef.current) {
      clearTimeout(scrollTimerRef.current);
      scrollTimerRef.current = null;
    }
  }, []);

  const showToast = useCallback((msg: string) => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setToastMsg(msg);
    toastTimerRef.current = setTimeout(() => {
      if (mountedRef.current) {
        setToastMsg((cur) => (cur === msg ? null : cur));
      }
      toastTimerRef.current = null;
    }, 2400);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearScrollTimer();
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }
    };
  }, [clearScrollTimer]);

  const scheduleScrollToEnd = useCallback(() => {
    clearScrollTimer();
    scrollTimerRef.current = setTimeout(() => {
      scrollTimerRef.current = null;
      if (!mountedRef.current) return;
      try {
        listRef.current?.scrollToEnd({ animated: true });
      } catch {
        // ignore scroll errors
      }
    }, 220);
  }, [clearScrollTimer]);

  const loadConversation = useCallback(
    async (targetPage = 1, scrollToEnd = false): Promise<NgaPmDetailResult | null> => {
      const reqId = ++reqIdRef.current;
      clearScrollTimer();

      if (!session) {
        setDetail(null);
        setLoading(false);
        setRefreshing(false);
        setErrorMsg('请先登录 NGA 账号后再查看私信对话');
        return null;
      }
      if (!isValidMid) {
        setDetail(null);
        setLoading(false);
        setRefreshing(false);
        setErrorMsg('无效的私信会话 ID');
        return null;
      }

      setLoading(true);
      if (!detailRef.current) {
        setErrorMsg(null);
      }
      try {
        const res = await ngaApi.fetchPmDetail(session, mid, targetPage);
        if (!mountedRef.current || reqId !== reqIdRef.current) return null;
        setDetail(res);
        setPage(targetPage);
        setErrorMsg(null);
        if (scrollToEnd) {
          scheduleScrollToEnd();
        }
        return res;
      } catch (err) {
        if (!mountedRef.current || reqId !== reqIdRef.current) return null;
        const msg = err instanceof Error ? err.message : '加载私信对话失败';
        if (detailRef.current) {
          showToast(msg);
        } else {
          setErrorMsg(msg);
        }
        return null;
      } finally {
        if (mountedRef.current && reqId === reqIdRef.current) {
          setLoading(false);
        }
      }
    },
    [session, mid, isValidMid, clearScrollTimer, scheduleScrollToEnd, showToast]
  );

  const loadLastConversationPage = useCallback(async () => {
    if (!session || !isValidMid) return;
    const reqId = ++reqIdRef.current;
    clearScrollTimer();
    setLoading(true);
    try {
      let currentPage = Math.max(1, pageRef.current);
      let latestRes: NgaPmDetailResult | null = null;
      const maxAdvanceSteps = 15;
      for (let step = 0; step < maxAdvanceSteps; step++) {
        const res = await ngaApi.fetchPmDetail(session, mid, currentPage);
        if (!mountedRef.current || reqId !== reqIdRef.current) return;
        latestRes = res;
        if (!res.hasNextPage) break;
        currentPage += 1;
      }
      if (!mountedRef.current || reqId !== reqIdRef.current || !latestRes) return;
      setDetail(latestRes);
      setPage(latestRes.currentPage);
      setErrorMsg(null);
      scheduleScrollToEnd();
    } catch (err) {
      if (!mountedRef.current || reqId !== reqIdRef.current) return;
      const msg = err instanceof Error ? err.message : '刷新最新私信失败';
      if (detailRef.current) {
        showToast(msg);
      } else {
        setErrorMsg(msg);
      }
    } finally {
      if (mountedRef.current && reqId === reqIdRef.current) {
        setLoading(false);
      }
    }
  }, [session, mid, isValidMid, clearScrollTimer, scheduleScrollToEnd, showToast]);

  useEffect(() => {
    setDetail(null);
    setPage(1);
    setErrorMsg(null);
    loadConversation(1, true);
  }, [loadConversation]);

  const handleSendReply = async () => {
    if (sendingRef.current || !session || !isValidMid) return;
    const rawSnapshot = replyText;
    const text = rawSnapshot.trim();
    if (!text) return;

    sendingRef.current = true;
    setSending(true);
    try {
      await ngaApi.replyPm({
        session,
        mid,
        subject: detailRef.current?.subject || params.subject || '',
        content: text,
      });
      if (!mountedRef.current) return;
      // Preserve any new text the user started typing while the request was in flight
      setReplyText((cur) => (cur === rawSnapshot ? '' : cur));
      await loadLastConversationPage();
    } catch (err) {
      if (mountedRef.current) {
        ngaAlert('发送失败', err instanceof Error ? err.message : '回复私信失败');
      }
    } finally {
      sendingRef.current = false;
      if (mountedRef.current) {
        setSending(false);
      }
    }
  };

  const handleLeave = () => {
    if (!session || !isValidMid || leavingRef.current) return;
    ngaAlert('退出/删除私信', '确定要离开并删除此私信会话吗？', [
      { text: '取消', style: 'cancel' },
      {
        text: '删除',
        style: 'destructive',
        onPress: async () => {
          if (leavingRef.current) return;
          leavingRef.current = true;
          if (mountedRef.current) setLeaving(true);
          try {
            await ngaApi.leavePm(session, mid);
            if (mountedRef.current) {
              router.back();
            }
          } catch (err) {
            leavingRef.current = false;
            if (mountedRef.current) {
              setLeaving(false);
              ngaAlert('操作失败', err instanceof Error ? err.message : '删除失败');
            }
          }
        },
      },
    ]);
  };

  const titleText = detail?.subject || params.subject || (isValidMid ? `私信 #${mid}` : '私信对话');

  const openUserProfile = (uid: number, username?: string, avatar?: string) => {
    if (!uid || uid <= 0) {
      ngaAlert('系统通知', '系统发送的站内通知无个人主页。');
      return;
    }
    router.push({
      pathname: '/user/[uid]',
      params: {
        uid: String(uid),
        username: username || `UID:${uid}`,
        avatar: avatar || '',
      },
    });
  };

  return (
    <KeyboardAvoidingView
      style={[styles.container, { backgroundColor: 'transparent' }]}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 88 : 80}
    >
      <CatgirlBackdrop />
      <Stack.Screen
        options={{
          title: titleText,
          headerRight: () => (
            <View style={styles.headerActions}>
              <Pressable
                disabled={loading || refreshing || !session || !isValidMid}
                onPress={() => loadConversation(page, false)}
                hitSlop={8}
                style={{ opacity: loading || refreshing || !session || !isValidMid ? 0.4 : 1 }}
              >
                <Ionicons name="refresh-outline" size={20} color={palette.text} />
              </Pressable>
              <Pressable
                disabled={leaving || !session || !isValidMid}
                onPress={handleLeave}
                hitSlop={8}
                style={{ opacity: leaving || !session || !isValidMid ? 0.4 : 1 }}
              >
                <Ionicons name="trash-outline" size={20} color={palette.danger} />
              </Pressable>
            </View>
          ),
        }}
      />

      {detail != null &&
      ((detail.participants?.length ?? 0) > 0 || page > 1 || detail.hasNextPage) ? (
        <View
          style={[
            styles.participantsBar,
            { backgroundColor: palette.surface, borderBottomColor: palette.divider },
          ]}
        >
          {(detail.participants?.length ?? 0) > 0 ? (
            <>
              <Ionicons name="people-outline" size={14} color={palette.textSecondary} />
              <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 4 }}>
                <Text
                  {...ANDROID_SAFE_TEXT_PROPS}
                  style={[styles.participantsText, subtleOutline, { color: palette.textSecondary, flex: 0 }]}
                >
                  参与者：
                </Text>
                {detail.participants.map((p, pi) => (
                  <Pressable
                    key={`part_${p.uid}_${pi}`}
                    onPress={() => openUserProfile(p.uid, p.username, p.avatar)}
                    hitSlop={4}
                  >
                    <Text
                      {...ANDROID_SAFE_TEXT_PROPS}
                      style={[
                        styles.participantsText,
                        subtleOutline,
                        { color: p.uid > 0 ? palette.accent : palette.textSecondary, flex: 0, fontWeight: p.uid > 0 ? '700' : '400' },
                      ]}
                      numberOfLines={1}
                    >
                      {p.username}{pi < detail.participants.length - 1 ? '、' : ''}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </>
          ) : (
            <View style={{ flex: 1 }} />
          )}
          {page > 1 || detail.hasNextPage ? (
            <View style={styles.pageControls}>
              {page > 1 ? (
                <Pressable
                  disabled={loading || refreshing}
                  onPress={() => loadConversation(page - 1, false)}
                  hitSlop={6}
                  style={{ opacity: loading || refreshing ? 0.4 : 1 }}
                >
                  <Text style={[styles.pageLink, { color: palette.accent }]}>上页</Text>
                </Pressable>
              ) : null}
              <Text style={[styles.pageNum, subtleOutline, { color: palette.textMuted }]}>
                第{page}页
              </Text>
              {detail.hasNextPage ? (
                <Pressable
                  disabled={loading || refreshing}
                  onPress={() => loadConversation(page + 1, false)}
                  hitSlop={6}
                  style={{ opacity: loading || refreshing ? 0.4 : 1 }}
                >
                  <Text style={[styles.pageLink, { color: palette.accent }]}>下页</Text>
                </Pressable>
              ) : null}
            </View>
          ) : null}
        </View>
      ) : null}

      {loading && !detail ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={palette.accent} />
          <Text style={[styles.hintText, subtleOutline, { color: palette.textSecondary }]}>
            正在加载私信内容…
          </Text>
        </View>
      ) : errorMsg && !detail ? (
        <View style={styles.center}>
          <View style={[styles.emptyCard, { backgroundColor: palette.card, borderColor: palette.glassBorder }]}>
            <Ionicons
              name={!session ? 'lock-closed-outline' : 'alert-circle-outline'}
              size={34}
              color={!session ? palette.accent : palette.danger}
            />
            <Text style={[styles.hintText, textOutline, { color: palette.text }]}>{errorMsg}</Text>
            {!session ? (
              <Pressable
                onPress={() => router.push('/login')}
                style={[styles.retryBtn, { borderColor: palette.accent }]}
              >
                <Text style={{ color: palette.accent, fontWeight: '700' }}>去登录</Text>
              </Pressable>
            ) : !isValidMid ? (
              <Pressable
                onPress={() => router.back()}
                style={[styles.retryBtn, { borderColor: palette.accent }]}
              >
                <Text style={{ color: palette.accent, fontWeight: '700' }}>返回</Text>
              </Pressable>
            ) : (
              <Pressable
                onPress={() => loadConversation(page, false)}
                style={[styles.retryBtn, { borderColor: palette.accent }]}
              >
                <Text style={{ color: palette.accent, fontWeight: '700' }}>重试</Text>
              </Pressable>
            )}
          </View>
        </View>
      ) : (
        <FlatList
          ref={listRef}
          data={detail?.messages || []}
          keyExtractor={(item, idx) => `${item.id}_${idx}`}
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={async () => {
                if (refreshing || loading) return;
                setRefreshing(true);
                await loadConversation(page, false);
                if (mountedRef.current) {
                  setRefreshing(false);
                }
              }}
              tintColor={palette.accent}
            />
          }
          ListEmptyComponent={
            <View style={styles.center}>
              <View style={[styles.emptyCard, { backgroundColor: palette.card, borderColor: palette.glassBorder }]}>
                <Ionicons name="mail-open-outline" size={30} color={palette.textMuted} />
                <Text style={[styles.hintText, subtleOutline, { color: palette.textSecondary }]}>
                  暂无私信消息内容
                </Text>
              </View>
            </View>
          }
          renderItem={({ item }) => {
            const isMine = myUid > 0 && item.fromUid === myUid;
            return (
              <View style={[styles.msgRow, isMine && styles.msgRowMine]}>
                {!isMine ? (
                  <Pressable
                    onPress={() => openUserProfile(item.fromUid, item.fromUsername, item.avatar)}
                    style={({ pressed }) => ({ opacity: pressed ? 0.72 : 1 })}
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
                        <Text style={{ color: palette.textSecondary, fontWeight: '700', fontSize: 12 }}>
                          {item.fromUsername.slice(0, 1).toUpperCase()}
                        </Text>
                      </View>
                    )}
                  </Pressable>
                ) : null}

                <View
                  style={[
                    styles.bubble,
                    getCardShadow(palette, 'sm'),
                    {
                      backgroundColor: isMine
                        ? palette.isDark
                          ? 'rgba(140, 48, 38, 0.72)'
                          : 'rgba(248, 224, 218, 0.84)'
                        : palette.card,
                      borderColor: isMine ? palette.accentSoft : palette.glassBorder,
                    },
                  ]}
                >
                  <View style={styles.bubbleMeta}>
                    <Pressable
                      onPress={() => openUserProfile(item.fromUid, item.fromUsername, item.avatar)}
                      hitSlop={6}
                      style={{ flexShrink: 1 }}
                    >
                      <Text
                        {...ANDROID_SAFE_TEXT_PROPS}
                        style={[
                          styles.bubbleAuthor,
                          subtleOutline,
                          { color: isMine ? palette.accent : item.fromUid > 0 ? palette.accent : palette.text },
                        ]}
                        numberOfLines={1}
                      >
                        {item.fromUsername}
                      </Text>
                    </Pressable>
                    <Text style={[styles.bubbleTime, subtleOutline, { color: palette.textMuted }]}>
                      {formatNgaTime(item.time)}
                    </Text>
                  </View>
                  <BBCodeRenderer
                    content={item.content}
                    onImagePress={(u) => setViewerUrl(u)}
                    onThreadPress={(nextTid, nextPid) => {
                      router.push({
                        pathname: '/thread/[tid]',
                        params: {
                          tid: String(nextTid),
                          pid: nextPid ? String(nextPid) : '',
                        },
                      });
                    }}
                    onBoardPress={(nextFid, nextStid, label) => {
                      router.push({
                        pathname: '/board/[fid]',
                        params: {
                          fid: nextFid || '0',
                          stid: nextStid || '',
                          name: label || '',
                        },
                      });
                    }}
                  />
                </View>
              </View>
            );
          }}
        />
      )}

      {toastMsg ? (
        <View pointerEvents="none" style={[styles.toastWrap, { bottom: Math.max(76, insets.bottom + 66) }]}>
          <View style={[styles.toastPill, { backgroundColor: palette.surface, borderColor: palette.border }]}>
            <Text style={{ fontSize: 12.5, fontWeight: '700', color: palette.text }}>{toastMsg}</Text>
          </View>
        </View>
      ) : null}

      {/* Bottom Reply Bar */}
      <View
        style={[
          styles.replyBar,
          {
            backgroundColor: palette.surface,
            borderTopColor: palette.divider,
            paddingBottom: Math.max(10, insets.bottom + 6),
          },
        ]}
      >
        <TextInput
          value={replyText}
          onChangeText={setReplyText}
          editable={Boolean(session && isValidMid)}
          placeholder={session && isValidMid ? '回复私信内容…' : '当前无法回复此会话'}
          placeholderTextColor={palette.textMuted}
          multiline
          maxLength={2000}
          style={[
            styles.replyInput,
            subtleOutline,
            {
              backgroundColor: palette.glassBg,
              borderColor: palette.glassBorder,
              color: palette.text,
            },
          ]}
        />
        <Pressable
          disabled={sending || !session || !isValidMid || !replyText.trim()}
          onPress={handleSendReply}
          style={[
            styles.sendBtn,
            {
              backgroundColor: palette.accent,
              opacity: sending || !session || !isValidMid || !replyText.trim() ? 0.5 : 1,
            },
          ]}
        >
          {sending ? (
            <ActivityIndicator size="small" color={palette.accentText} />
          ) : (
            <Ionicons name="send" size={16} color={palette.accentText} />
          )}
        </Pressable>
      </View>

      <ImageViewerModal
        visible={Boolean(viewerUrl)}
        images={viewerUrl ? [viewerUrl] : []}
        currentIndex={0}
        onChangeIndex={() => undefined}
        onClose={() => setViewerUrl(null)}
      />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  participantsBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  participantsText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
  },
  pageControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  pageLink: {
    fontSize: 12,
    fontWeight: '700',
  },
  pageNum: {
    fontSize: 11.5,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 28,
    gap: 10,
  },
  emptyCard: {
    alignItems: 'center',
    paddingHorizontal: 22,
    paddingVertical: 18,
    borderRadius: 18,
    borderWidth: 1,
    gap: 10,
  },
  hintText: {
    fontSize: 14,
    textAlign: 'center',
  },
  retryBtn: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 18,
    paddingVertical: 7,
  },
  listContent: {
    padding: 12,
    gap: 10,
  },
  msgRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  msgRowMine: {
    justifyContent: 'flex-end',
  },
  avatar: {
    width: 34,
    height: 34,
    borderRadius: 17,
    marginTop: 2,
  },
  avatarFallback: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  bubble: {
    maxWidth: '84%',
    minWidth: '42%',
    borderRadius: 18,
    borderWidth: 1,
    paddingHorizontal: 13,
    paddingVertical: 10,
    gap: 6,
  },
  bubbleMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  bubbleAuthor: {
    fontSize: 12,
    fontWeight: '700',
    flexShrink: 1,
  },
  bubbleTime: {
    fontSize: 10.5,
  },
  replyBar: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    paddingHorizontal: 12,
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  replyInput: {
    flex: 1,
    minHeight: 40,
    maxHeight: 110,
    borderRadius: 20,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 9,
    fontSize: 14,
  },
  sendBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toastWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: 30,
  },
  toastPill: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 16,
    borderWidth: 1,
  },
});
