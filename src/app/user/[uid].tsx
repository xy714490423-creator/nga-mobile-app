import { Ionicons } from '@expo/vector-icons';
import { Image as ExpoImage } from 'expo-image';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Modal,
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
import { bbCodeToPlainPreview } from '@/services/bbcodeParser';
import { computeHasMorePages, ngaApi } from '@/services/ngaApi';
import { formatNgaTime } from '@/services/ngaJson';
import type { NgaThreadItem, NgaUserProfile } from '@/types/nga';
import { copyTextNative } from '../../../modules/nga-native-tools';
import { ngaAlert } from '@/services/ngaDialog';

type ProfileTab = 'threads' | 'replies';

function safeDecodeParam(raw?: string | string[]): string {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (!value) return '';
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function cleanHonorText(raw?: string): string {
  if (!raw) return '';
  return raw.replace(/^\d{6,}\s+/, '').trim();
}

function formatRegDate(unixSec?: number): string {
  if (!unixSec || unixSec <= 0) return '';
  const d = new Date(unixSec * 1000);
  if (Number.isNaN(d.getTime())) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatNgaMoney(money?: number): string {
  if (money === undefined || !Number.isFinite(money)) return '-';
  const sign = money < 0 ? '-' : '';
  const abs = Math.abs(Math.trunc(money));
  if (abs === 0) return '0金';
  const gold = Math.floor(abs / 10000);
  const silver = Math.floor((abs % 10000) / 100);
  const copper = abs % 100;
  if (gold > 0) {
    return `${sign}${gold}金${silver > 0 ? `${silver}银` : ''}`;
  }
  if (silver > 0) {
    return `${sign}${silver}银`;
  }
  return `${sign}${copper}铜`;
}

export default function UserDetailScreen() {
  const params = useLocalSearchParams<{
    uid: string;
    username?: string;
    avatar?: string;
    fromTid?: string;
    tab?: string;
  }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { session, palette } = useApp();
  const textOutline = getTextOutlineStyle(palette, 'normal');
  const subtleOutline = getTextOutlineStyle(palette, 'subtle');

  const uid = Number(params.uid || 0);
  const isValidUid = Number.isFinite(uid) && uid > 0;
  const fromTid = Number(params.fromTid || 0);
  const initialTab: ProfileTab = params.tab === 'replies' ? 'replies' : 'threads';
  const isMe = Boolean(isValidUid && session?.uid && Number(session.uid) === uid);

  const decodedUsername = safeDecodeParam(params.username);
  const decodedAvatar = safeDecodeParam(params.avatar);

  const [profile, setProfile] = useState<NgaUserProfile | null>(
    isValidUid
      ? {
          uid,
          username: decodedUsername || `UID:${uid}`,
          avatar: decodedAvatar || undefined,
        }
      : null
  );
  const [profileLoading, setProfileLoading] = useState(true);
  const [profileError, setProfileError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<ProfileTab>(initialTab);
  const [items, setItems] = useState<NgaThreadItem[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [listLoading, setListLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const [viewerImages, setViewerImages] = useState<string[]>([]);
  const [viewerVisible, setViewerVisible] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Compose PM Modal state
  const [pmModalVisible, setPmModalVisible] = useState(false);
  const [pmSubject, setPmSubject] = useState('');
  const [pmContent, setPmContent] = useState('');
  const [pmSending, setPmSending] = useState(false);
  const [pmError, setPmError] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const profileReqIdRef = useRef(0);
  const listReqIdRef = useRef(0);
  const pmSendingRef = useRef(false);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const itemsRef = useRef<NgaThreadItem[]>(items);
  itemsRef.current = items;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }
    };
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
    }, 2200);
  }, []);

  const openImageViewer = useCallback((url: string) => {
    const trimmed = (url || '').trim();
    if (!trimmed) return;
    setViewerImages([trimmed]);
    setViewerVisible(true);
  }, []);

  const loadProfile = useCallback(async () => {
    const reqId = ++profileReqIdRef.current;
    if (!isValidUid) {
      setProfile(null);
      setProfileLoading(false);
      setProfileError('无效的用户 UID');
      return;
    }
    setProfileLoading(true);
    setProfileError(null);
    try {
      const info = await ngaApi.fetchUserProfile(uid, session);
      if (!mountedRef.current || reqId !== profileReqIdRef.current) return;
      if (info) {
        setProfile(info);
      } else {
        setProfileError('未查询到该用户的资料');
      }
    } catch (err) {
      if (!mountedRef.current || reqId !== profileReqIdRef.current) return;
      setProfileError(err instanceof Error ? err.message : '加载用户资料失败');
    } finally {
      if (mountedRef.current && reqId === profileReqIdRef.current) {
        setProfileLoading(false);
      }
    }
  }, [uid, isValidUid, session]);

  const loadList = useCallback(
    async (tab: ProfileTab, targetPage = 1, append = false, opts?: { preserveOnReload?: boolean }) => {
      const reqId = ++listReqIdRef.current;
      if (!isValidUid) {
        itemsRef.current = [];
        setItems([]);
        setHasMore(false);
        setListLoading(false);
        setLoadingMore(false);
        setListError('无效的用户 UID');
        return;
      }
      if (!session) {
        itemsRef.current = [];
        setItems([]);
        setHasMore(false);
        setListLoading(false);
        setLoadingMore(false);
        setListError('登录后可查看该用户的主题与回复记录');
        return;
      }
      if (!append) {
        if (!opts?.preserveOnReload) {
          itemsRef.current = [];
          setItems([]);
        }
        setHasMore(false);
        setListLoading(true);
        setLoadingMore(false);
      } else {
        setLoadingMore(true);
      }
      setListError(null);
      try {
        const res =
          tab === 'threads'
            ? await ngaApi.fetchUserThreads(uid, session, targetPage)
            : await ngaApi.fetchUserReplies(uid, session, targetPage);
        if (!mountedRef.current || reqId !== listReqIdRef.current) return;

        const prevItems = append ? itemsRef.current : [];
        const seen = new Set(prevItems.map((x) => `${x.tid}_${x.replySnippet?.pid || 0}`));
        const uniqueNew = append
          ? res.threads.filter((x) => !seen.has(`${x.tid}_${x.replySnippet?.pid || 0}`))
          : res.threads;
        const nextItems = append ? [...prevItems, ...uniqueNew] : uniqueNew;

        itemsRef.current = nextItems;
        setItems(nextItems);
        setPage(targetPage);
        setHasMore(
          computeHasMorePages(
            res.threads.length,
            res.perPage || 20,
            targetPage,
            res.totalRows || 0,
            append ? uniqueNew.length : undefined
          )
        );
      } catch (err) {
        if (!mountedRef.current || reqId !== listReqIdRef.current) return;
        const msg = err instanceof Error ? err.message : '加载发言记录失败';
        if (append) {
          showToast(msg);
        } else {
          setListError(msg);
          itemsRef.current = [];
          setItems([]);
          setHasMore(false);
        }
      } finally {
        if (mountedRef.current && reqId === listReqIdRef.current) {
          setListLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [uid, isValidUid, session, showToast]
  );

  useEffect(() => {
    setProfile(
      isValidUid
        ? {
            uid,
            username: decodedUsername || `UID:${uid}`,
            avatar: decodedAvatar || undefined,
          }
        : null
    );
    itemsRef.current = [];
    setItems([]);
    setPage(1);
    setHasMore(false);
    setListError(null);
    setPmModalVisible(false);
    setPmError(null);
  }, [uid, isValidUid, decodedUsername, decodedAvatar]);

  useEffect(() => {
    loadProfile();
  }, [loadProfile]);

  useEffect(() => {
    loadList(activeTab, 1, false);
  }, [activeTab, loadList]);

  const handleRefresh = async () => {
    setRefreshing(true);
    await Promise.all([
      loadProfile(),
      loadList(activeTab, 1, false, { preserveOnReload: true }),
    ]);
    if (mountedRef.current) {
      setRefreshing(false);
    }
  };

  const handleCopyUid = useCallback(async () => {
    if (!isValidUid) return;
    const ok = await copyTextNative(String(uid));
    if (mountedRef.current) {
      showToast(ok ? `已复制 UID: ${uid}` : `UID: ${uid}`);
    }
  }, [isValidUid, showToast, uid]);

  const handleSendPm = async () => {
    if (pmSendingRef.current) return;
    if (!isValidUid) {
      setPmError('无效的用户 UID，无法发送私信。');
      return;
    }
    if (!session) {
      setPmError('请先登录 NGA 账号后再发送私信。');
      return;
    }
    const cleanSub = pmSubject.trim() || `来自 ${session.username || `UID:${session.uid}`} 的私信`;
    const cleanBody = pmContent.trim();
    if (!cleanBody) {
      setPmError('请输入私信内容后再发送。');
      return;
    }

    pmSendingRef.current = true;
    setPmSending(true);
    setPmError(null);
    try {
      const msg = await ngaApi.sendNewPm({
        session,
        to: String(uid),
        subject: cleanSub,
        content: cleanBody,
      });
      if (!mountedRef.current) return;
      setPmModalVisible(false);
      setPmSubject('');
      setPmContent('');
      setPmError(null);
      showToast(msg || '私信已发送');
    } catch (err) {
      if (mountedRef.current) {
        setPmError(err instanceof Error ? err.message : '私信发送未成功');
      }
    } finally {
      pmSendingRef.current = false;
      if (mountedRef.current) {
        setPmSending(false);
      }
    }
  };

  const displayName = profile?.username || (isValidUid ? `UID:${uid}` : '未知用户');
  const honorText = cleanHonorText(profile?.honor);
  const regDateText = formatRegDate(profile?.regdate);
  const isMuted = Boolean(profile?.muteTime && profile.muteTime > Math.floor(Date.now() / 1000));
  const moneyLabel = formatNgaMoney(profile?.money);

  const handleSwitchTab = useCallback(
    (nextTab: ProfileTab) => {
      if (activeTab === nextTab) return;
      listReqIdRef.current += 1;
      itemsRef.current = [];
      setItems([]);
      setPage(1);
      setHasMore(false);
      setLoadingMore(false);
      setListError(null);
      setListLoading(true);
      setActiveTab(nextTab);
    },
    [activeTab]
  );

  const headerComponent = useMemo(
    () => (
      <View style={styles.headerWrap}>
        {/* Liquid Glass Profile Card */}
        <View
          style={[
            styles.profileCard,
            getCardShadow(palette, 'md'),
            { backgroundColor: palette.card, borderColor: palette.border },
          ]}
        >
          <View style={styles.topRow}>
            <Pressable
              disabled={!profile?.avatar}
              onPress={() => profile?.avatar && openImageViewer(profile.avatar)}
            >
              {profile?.avatar ? (
                <ExpoImage
                  source={{ uri: profile.avatar, headers: { Referer: 'https://bbs.nga.cn/' } }}
                  style={[styles.avatar, { borderColor: palette.accentSoft }]}
                  contentFit="cover"
                  cachePolicy="memory-disk"
                />
              ) : (
                <View style={[styles.avatarFallback, { backgroundColor: palette.accentSoft }]}>
                  <Ionicons name="person" size={30} color={palette.accent} />
                </View>
              )}
            </Pressable>

            <View style={styles.identityCol}>
              <View style={styles.nameRow}>
                <Text
                  {...ANDROID_SAFE_TEXT_PROPS}
                  numberOfLines={1}
                  style={[styles.username, textOutline, { color: palette.text }]}
                >
                  {displayName}
                </Text>
                {isMe ? (
                  <View style={[styles.badge, { backgroundColor: palette.accent }]}>
                    <Text style={styles.badgeText}>本人</Text>
                  </View>
                ) : null}
                {isMuted ? (
                  <View style={[styles.badge, { backgroundColor: palette.danger }]}>
                    <Text style={styles.badgeText}>禁言中</Text>
                  </View>
                ) : null}
              </View>

              <Pressable onPress={handleCopyUid} disabled={!isValidUid} hitSlop={6} style={styles.uidRow}>
                <Text
                  {...ANDROID_SAFE_TEXT_PROPS}
                  style={[styles.uidText, subtleOutline, { color: palette.textSecondary }]}
                >
                  UID: {isValidUid ? uid : '-'}
                </Text>
                {isValidUid ? (
                  <Ionicons name="copy-outline" size={12.5} color={palette.textMuted} />
                ) : null}
              </Pressable>

              <View style={styles.metaChips}>
                {profile?.group ? (
                  <View style={[styles.metaChip, { backgroundColor: palette.accentSoft }]}>
                    <Text style={{ fontSize: 11, fontWeight: '700', color: palette.accent }}>
                      {profile.group}
                    </Text>
                  </View>
                ) : null}
                {honorText ? (
                  <View style={[styles.metaChip, { backgroundColor: palette.surfaceAlt }]}>
                    <Text style={{ fontSize: 11, fontWeight: '600', color: palette.textSecondary }}>
                      {honorText}
                    </Text>
                  </View>
                ) : null}
                {profile?.ipLoc ? (
                  <View style={[styles.metaChip, { backgroundColor: palette.surfaceAlt }]}>
                    <Text style={{ fontSize: 11, color: palette.textMuted }}>
                      IP: {profile.ipLoc}
                    </Text>
                  </View>
                ) : null}
                {regDateText ? (
                  <View style={[styles.metaChip, { backgroundColor: palette.surfaceAlt }]}>
                    <Text style={{ fontSize: 11, color: palette.textMuted }}>
                      注册 {regDateText}
                    </Text>
                  </View>
                ) : null}
              </View>
            </View>
          </View>

          {/* Stats Row */}
          <View style={[styles.statsRow, { borderTopColor: palette.divider }]}>
            <View style={styles.statCell}>
              <Text style={[styles.statVal, { color: palette.text }]}>
                {profile?.posts !== undefined ? profile.posts : '-'}
              </Text>
              <Text style={[styles.statLbl, { color: palette.textMuted }]}>发帖数</Text>
            </View>
            <View style={styles.statCell}>
              <Text style={[styles.statVal, { color: palette.text }]}>
                {profile?.rvrc !== undefined ? (profile.rvrc / 10).toFixed(1) : '-'}
              </Text>
              <Text style={[styles.statLbl, { color: palette.textMuted }]}>威望</Text>
            </View>
            <View style={styles.statCell}>
              <Text style={[styles.statVal, { color: palette.text }]}>{moneyLabel}</Text>
              <Text style={[styles.statLbl, { color: palette.textMuted }]}>财产</Text>
            </View>
          </View>

          {/* Signature */}
          {profile?.sign && profile.sign.trim() ? (
            <View style={[styles.signBox, { backgroundColor: palette.surfaceAlt, borderColor: palette.divider }]}>
              <Text style={{ fontSize: 11, fontWeight: '700', color: palette.textMuted, marginBottom: 4 }}>
                个人签名
              </Text>
              <BBCodeRenderer
                content={profile.sign}
                onImagePress={openImageViewer}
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
          ) : null}

          {profileError && !profileLoading ? (
            <Text style={{ fontSize: 12, color: palette.danger }}>{profileError}</Text>
          ) : null}

          {/* Action Buttons */}
          {isValidUid && (!isMe || fromTid > 0) ? (
            <View style={styles.actionRow}>
              {!isMe ? (
                <Pressable
                  onPress={() => {
                    if (!session) {
                      ngaAlert('请先登录', '发送私信需要先登录 NGA 账号。', [
                        { text: '取消', style: 'cancel' },
                        { text: '去登录', onPress: () => router.push('/login') },
                      ]);
                      return;
                    }
                    setPmError(null);
                    setPmModalVisible(true);
                  }}
                  style={({ pressed }) => [
                    styles.primaryActionBtn,
                    { backgroundColor: palette.accent, opacity: pressed ? 0.8 : 1 },
                  ]}
                >
                  <Ionicons name="mail-outline" size={16} color={palette.accentText} />
                  <Text style={{ fontSize: 13.5, fontWeight: '700', color: palette.accentText }}>
                    发私信
                  </Text>
                </Pressable>
              ) : null}

              {fromTid > 0 ? (
                <Pressable
                  onPress={() =>
                    router.push({
                      pathname: '/thread/[tid]',
                      params: {
                        tid: String(fromTid),
                        authorid: String(uid),
                        authorName: displayName,
                      },
                    })
                  }
                  style={({ pressed }) => [
                    styles.secondaryActionBtn,
                    {
                      backgroundColor: palette.accentSoft,
                      borderColor: palette.border,
                      opacity: pressed ? 0.78 : 1,
                    },
                  ]}
                >
                  <Ionicons name="funnel-outline" size={15} color={palette.accent} />
                  <Text style={{ fontSize: 13, fontWeight: '700', color: palette.accent }}>
                    只看 TA 本帖发言
                  </Text>
                </Pressable>
              ) : null}
            </View>
          ) : null}
        </View>

        {/* Sub Tabs: TA 的主题 / TA 的回复 */}
        <View
          style={[
            styles.tabBar,
            getCardShadow(palette, 'sm'),
            { backgroundColor: palette.card, borderColor: palette.border },
          ]}
        >
          {(
            [
              { key: 'threads', label: isMe ? '我的主题' : 'TA 的主题' },
              { key: 'replies', label: isMe ? '我的回复' : 'TA 的回复' },
            ] as Array<{ key: ProfileTab; label: string }>
          ).map((t) => {
            const active = activeTab === t.key;
            return (
              <Pressable
                key={t.key}
                onPress={() => handleSwitchTab(t.key)}
                style={[
                  styles.tabItem,
                  active ? { backgroundColor: palette.accent } : null,
                ]}
              >
                <Text
                  {...ANDROID_SAFE_TEXT_PROPS}
                  style={{
                    fontSize: 13.5,
                    fontWeight: active ? '800' : '600',
                    color: active ? palette.accentText : palette.textSecondary,
                  }}
                >
                  {t.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    ),
    [
      palette,
      profile,
      profileLoading,
      profileError,
      displayName,
      isMe,
      isMuted,
      isValidUid,
      uid,
      honorText,
      regDateText,
      moneyLabel,
      fromTid,
      activeTab,
      session,
      textOutline,
      subtleOutline,
      router,
      handleCopyUid,
      handleSwitchTab,
      openImageViewer,
    ]
  );

  return (
    <View style={styles.container}>
      <CatgirlBackdrop />
      <Stack.Screen
        options={{
          title: isMe ? '我的主页' : displayName,
          headerRight: () => (
            <Pressable onPress={handleRefresh} hitSlop={8}>
              <Ionicons name="refresh-outline" size={20} color={palette.text} />
            </Pressable>
          ),
        }}
      />

      <FlatList
        data={items}
        keyExtractor={(item, idx) => `${activeTab}_${item.tid}_${item.replySnippet?.pid || idx}`}
        contentContainerStyle={[styles.listContent, { paddingBottom: Math.max(24, insets.bottom + 16) }]}
        ListHeaderComponent={headerComponent}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            colors={[palette.accent]}
            tintColor={palette.accent}
          />
        }
        renderItem={({ item }) => {
          const snippetPlain = item.replySnippet?.content
            ? bbCodeToPlainPreview(item.replySnippet.content, 140)
            : '';
          return (
            <Pressable
              onPress={() =>
                router.push({
                  pathname: '/thread/[tid]',
                  params: {
                    tid: String(item.tid),
                    pid: item.replySnippet?.pid ? String(item.replySnippet.pid) : undefined,
                    subject: item.subject,
                  },
                })
              }
              style={({ pressed }) => [
                styles.threadCard,
                getCardShadow(palette, 'sm'),
                {
                  backgroundColor: pressed ? palette.surfaceAlt : palette.card,
                  borderColor: palette.border,
                },
              ]}
            >
              <Text
                {...ANDROID_SAFE_TEXT_PROPS}
                numberOfLines={2}
                style={[styles.threadTitle, textOutline, { color: palette.text }]}
              >
                {item.subject}
              </Text>
              {snippetPlain ? (
                <Text
                  {...ANDROID_SAFE_TEXT_PROPS}
                  numberOfLines={3}
                  style={[styles.snippetText, { color: palette.textSecondary }]}
                >
                  {snippetPlain}
                </Text>
              ) : null}
              <View style={styles.threadMeta}>
                <Text style={{ fontSize: 11.5, color: palette.textMuted }}>
                  {formatNgaTime(item.replySnippet?.postdate || item.lastpost || item.postdate)}
                </Text>
                <View style={styles.threadMetaRight}>
                  <Ionicons name="chatbubble-outline" size={12} color={palette.textMuted} />
                  <Text style={{ fontSize: 11.5, color: palette.textMuted }}>{item.replies}</Text>
                </View>
              </View>
            </Pressable>
          );
        }}
        ListEmptyComponent={
          listLoading ? (
            <View style={styles.emptyWrap}>
              <ActivityIndicator size="small" color={palette.accent} />
              <Text style={{ fontSize: 13, color: palette.textSecondary }}>正在加载发言记录…</Text>
            </View>
          ) : (
            <View
              style={[
                styles.emptyCard,
                { backgroundColor: palette.card, borderColor: palette.border },
              ]}
            >
              <Ionicons
                name={!session ? 'lock-closed-outline' : 'document-text-outline'}
                size={28}
                color={palette.textMuted}
              />
              <Text
                {...ANDROID_SAFE_TEXT_PROPS}
                style={{ fontSize: 13.5, color: palette.textSecondary, textAlign: 'center', lineHeight: 20 }}
              >
                {listError || (activeTab === 'threads' ? '暂无公开的主题帖' : '暂无公开的回复记录')}
              </Text>
              {!session && isValidUid ? (
                <Pressable
                  onPress={() => router.push('/login')}
                  style={[styles.loginBtn, { backgroundColor: palette.accent }]}
                >
                  <Text style={{ color: palette.accentText, fontSize: 13, fontWeight: '700' }}>
                    去登录 NGA 账号
                  </Text>
                </Pressable>
              ) : null}
            </View>
          )
        }
        ListFooterComponent={
          hasMore ? (
            <Pressable
              disabled={loadingMore}
              onPress={() => loadList(activeTab, page + 1, true)}
              style={[
                styles.loadMoreBtn,
                { backgroundColor: palette.card, borderColor: palette.border },
              ]}
            >
              {loadingMore ? (
                <ActivityIndicator size="small" color={palette.accent} />
              ) : (
                <Text style={{ fontSize: 13, fontWeight: '700', color: palette.accent }}>
                  加载更多（第 {page + 1} 页）
                </Text>
              )}
            </Pressable>
          ) : undefined
        }
      />

      {toastMsg ? (
        <View pointerEvents="none" style={[styles.toastWrap, { bottom: Math.max(28, insets.bottom + 18) }]}>
          <View style={[styles.toastPill, { backgroundColor: palette.surface, borderColor: palette.border }]}>
            <Text style={{ fontSize: 12.5, fontWeight: '700', color: palette.text }}>{toastMsg}</Text>
          </View>
        </View>
      ) : null}

      {/* Fullscreen Avatar & Signature Image Preview */}
      <ImageViewerModal
        visible={viewerVisible && viewerImages.length > 0}
        images={viewerImages}
        currentIndex={0}
        onChangeIndex={() => undefined}
        onClose={() => setViewerVisible(false)}
      />

      {/* Send PM Modal */}
      <Modal
        visible={pmModalVisible}
        transparent
        animationType="slide"
        statusBarTranslucent
        onRequestClose={() => {
          setPmError(null);
          setPmModalVisible(false);
        }}
      >
        <KeyboardAvoidingView
          style={styles.modalRoot}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <Pressable
            style={styles.modalBackdrop}
            onPress={() => {
              setPmError(null);
              setPmModalVisible(false);
            }}
          />
          <View
            style={[
              styles.pmSheet,
              {
                backgroundColor: palette.surface,
                borderTopColor: palette.border,
                paddingBottom: Math.max(16, insets.bottom + 10),
              },
            ]}
          >
            <View style={styles.pmHeader}>
              <Text style={{ fontSize: 15.5, fontWeight: '800', color: palette.text }}>
                发私信给 {displayName}
              </Text>
              <Pressable
                onPress={() => {
                  setPmError(null);
                  setPmModalVisible(false);
                }}
                hitSlop={8}
              >
                <Ionicons name="close" size={22} color={palette.textSecondary} />
              </Pressable>
            </View>

            <TextInput
              value={pmSubject}
              onChangeText={(txt) => {
                setPmSubject(txt);
                if (pmError) setPmError(null);
              }}
              placeholder="私信标题（选填）"
              placeholderTextColor={palette.textMuted}
              maxLength={60}
              style={[
                styles.pmInput,
                { backgroundColor: palette.surfaceAlt, borderColor: palette.border, color: palette.text },
              ]}
            />

            <TextInput
              value={pmContent}
              onChangeText={(txt) => {
                setPmContent(txt);
                if (pmError) setPmError(null);
              }}
              placeholder="输入想对 TA 说的话…"
              placeholderTextColor={palette.textMuted}
              multiline
              textAlignVertical="top"
              style={[
                styles.pmTextarea,
                { backgroundColor: palette.surfaceAlt, borderColor: palette.border, color: palette.text },
              ]}
            />

            {pmError ? (
              <View
                style={[
                  styles.pmErrorBox,
                  {
                    backgroundColor: palette.isDark
                      ? 'rgba(217, 74, 74, 0.18)'
                      : 'rgba(217, 74, 74, 0.10)',
                    borderColor: palette.danger,
                  },
                ]}
              >
                <Ionicons name="alert-circle-outline" size={15} color={palette.danger} />
                <Text style={[styles.pmErrorText, { color: palette.danger }]}>{pmError}</Text>
              </View>
            ) : null}

            <Pressable
              disabled={pmSending || !pmContent.trim() || !isValidUid}
              onPress={handleSendPm}
              style={[
                styles.pmSendBtn,
                {
                  backgroundColor: pmContent.trim() && isValidUid ? palette.accent : palette.accentSoft,
                  opacity: pmSending ? 0.7 : 1,
                },
              ]}
            >
              {pmSending ? (
                <ActivityIndicator size="small" color={palette.accentText} />
              ) : (
                <Text
                  style={{
                    fontSize: 14,
                    fontWeight: '700',
                    color: pmContent.trim() && isValidUid ? palette.accentText : palette.accent,
                  }}
                >
                  发送私信
                </Text>
              )}
            </Pressable>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  listContent: {
    paddingHorizontal: 12,
    paddingTop: 10,
    gap: 8,
  },
  headerWrap: {
    gap: 10,
    marginBottom: 4,
  },
  profileCard: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 15,
    gap: 12,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  avatar: {
    width: 66,
    height: 66,
    borderRadius: 33,
    borderWidth: 2,
  },
  avatarFallback: {
    width: 66,
    height: 66,
    borderRadius: 33,
    alignItems: 'center',
    justifyContent: 'center',
  },
  identityCol: {
    flex: 1,
    gap: 5,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  username: {
    fontSize: 18,
    fontWeight: '800',
    flexShrink: 1,
  },
  badge: {
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 6,
  },
  badgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '700',
  },
  uidRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    alignSelf: 'flex-start',
  },
  uidText: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  metaChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 2,
  },
  metaChip: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  statsRow: {
    flexDirection: 'row',
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 12,
  },
  statCell: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
  },
  statVal: {
    fontSize: 15,
    fontWeight: '800',
  },
  statLbl: {
    fontSize: 11.5,
  },
  signBox: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 10,
  },
  actionRow: {
    flexDirection: 'row',
    gap: 10,
  },
  primaryActionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 14,
  },
  secondaryActionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 1,
  },
  tabBar: {
    flexDirection: 'row',
    borderRadius: 16,
    borderWidth: 1,
    padding: 4,
    gap: 6,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    borderRadius: 12,
  },
  threadCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 13,
    gap: 7,
  },
  threadTitle: {
    fontSize: 14.5,
    fontWeight: '700',
    lineHeight: 20,
  },
  snippetText: {
    fontSize: 13,
    lineHeight: 19,
  },
  threadMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 2,
  },
  threadMetaRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  emptyWrap: {
    paddingVertical: 32,
    alignItems: 'center',
    gap: 8,
  },
  emptyCard: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 24,
    alignItems: 'center',
    gap: 10,
  },
  loginBtn: {
    paddingHorizontal: 18,
    paddingVertical: 8,
    borderRadius: 14,
    marginTop: 4,
  },
  loadMoreBtn: {
    borderRadius: 14,
    borderWidth: 1,
    paddingVertical: 11,
    alignItems: 'center',
    marginTop: 4,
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
  modalRoot: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  modalBackdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(8, 12, 22, 0.45)',
  },
  pmSheet: {
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderTopWidth: StyleSheet.hairlineWidth,
    padding: 16,
    gap: 12,
  },
  pmHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  pmInput: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 14,
  },
  pmTextarea: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    minHeight: 110,
    maxHeight: 180,
  },
  pmSendBtn: {
    borderRadius: 14,
    paddingVertical: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pmErrorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  pmErrorText: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '600',
    lineHeight: 17,
  },
});
