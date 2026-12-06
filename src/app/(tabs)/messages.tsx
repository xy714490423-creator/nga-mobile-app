import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { AuthRequiredCard } from '@/components/AuthRequiredCard';
import { ThreadRow } from '@/components/ThreadRow';
import { getCardShadow } from '@/constants/ngaTheme';
import { useApp } from '@/context/AppContext';
import { NgaApiError, ngaApi } from '@/services/ngaApi';
import { formatNgaTime } from '@/services/ngaJson';
import type { NgaReplyNotification, NgaThreadItem } from '@/types/nga';

type MsgTab = 'repliesToMe' | 'myReplies' | 'myThreads';

export default function MessagesScreen() {
  const router = useRouter();
  const { session, palette, notiReadTs, markNotificationsRead } = useApp();

  const [activeTab, setActiveTab] = useState<MsgTab>('repliesToMe');
  const [notifications, setNotifications] = useState<NgaReplyNotification[]>([]);
  const [myThreads, setMyThreads] = useState<NgaThreadItem[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [authExpired, setAuthExpired] = useState(false);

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
          setHasMore(false);
        } else if (tab === 'myReplies') {
          const res = await ngaApi.fetchMyReplies(session, targetPage);
          setPage(targetPage);
          setHasMore(res.threads.length >= res.perPage);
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
          setHasMore(res.threads.length >= res.perPage);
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
    [session]
  );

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
        title="登录后查看回复与通知"
        description="登录 NGA 账号后，可在此集中查看「别人回复我的帖子」以及「我回复的帖子 / 发布的主题」。"
        iconName="chatbubbles-outline"
      />
    );
  }

  if (authExpired) {
    return (
      <AuthRequiredCard
        title="登录凭证已失效"
        description={errorMsg || '请重新登录 NGA 账号以同步最新回复通知。'}
        iconName="refresh-circle-outline"
      />
    );
  }

  const handleMarkAllRead = () => {
    markNotificationsRead();
  };

  const handleClearServerNoti = () => {
    Alert.alert('清空服务器提醒', '确定要清空 NGA 服务器上的未读提醒列表吗？', [
      { text: '取消', style: 'cancel' },
      {
        text: '清空',
        style: 'destructive',
        onPress: async () => {
          try {
            await ngaApi.clearNotifications(session);
            setNotifications([]);
          } catch (err) {
            Alert.alert('操作失败', err instanceof Error ? err.message : '清空失败');
          }
        },
      },
    ]);
  };

  return (
    <View style={[styles.container, { backgroundColor: palette.background }]}>
      {/* Segmented Tabs */}
      <View
        style={[
          styles.tabBar,
          { backgroundColor: palette.surface, borderBottomColor: palette.divider },
        ]}
      >
        <View style={[styles.segTrack, { backgroundColor: palette.surfaceAlt }]}>
          {(
            [
              { key: 'repliesToMe', label: '别人回复我' },
              { key: 'myReplies', label: '我回复的' },
              { key: 'myThreads', label: '我发布的' },
            ] as const
          ).map((tab) => {
            const active = activeTab === tab.key;
            return (
              <Pressable
                key={tab.key}
                onPress={() => {
                  setActiveTab(tab.key);
                  loadData(tab.key, 1, false);
                }}
                style={[
                  styles.segBtn,
                  active && getCardShadow(palette, 'sm'),
                  {
                    backgroundColor: active ? palette.card : 'transparent',
                  },
                ]}
              >
                <Text
                  style={[
                    styles.segText,
                    { color: active ? palette.accent : palette.textSecondary },
                  ]}
                >
                  {tab.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {activeTab === 'repliesToMe' && notifications.length > 0 ? (
        <View style={[styles.notiActions, { borderBottomColor: palette.border }]}>
          <Pressable onPress={handleMarkAllRead} style={styles.notiActionBtn}>
            <Ionicons name="checkmark-done-outline" size={16} color={palette.accent} />
            <Text style={[styles.notiActionText, { color: palette.accent }]}>全部标为已读</Text>
          </Pressable>
          <Pressable onPress={handleClearServerNoti} style={styles.notiActionBtn}>
            <Ionicons name="trash-outline" size={15} color={palette.textMuted} />
            <Text style={[styles.notiActionText, { color: palette.textMuted }]}>清空通知</Text>
          </Pressable>
        </View>
      ) : null}

      {loading && (activeTab === 'repliesToMe' ? notifications.length === 0 : myThreads.length === 0) ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={palette.accent} />
          <Text style={[styles.hintText, { color: palette.textMuted }]}>正在加载…</Text>
        </View>
      ) : activeTab === 'repliesToMe' ? (
        <FlatList
          data={notifications}
          keyExtractor={(item) => item.id}
          contentContainerStyle={notifications.length === 0 ? styles.emptyList : styles.listContent}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={async () => {
                setRefreshing(true);
                await loadData('repliesToMe', 1, false);
                setRefreshing(false);
              }}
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
                  if (item.tid > 0) {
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
                    borderColor: isUnread ? palette.accent : palette.border,
                  },
                ]}
              >
                <View style={styles.notiTop}>
                  <View style={styles.notiAuthorRow}>
                    {isUnread ? (
                      <View style={[styles.unreadDot, { backgroundColor: palette.accent }]} />
                    ) : null}
                    <Text style={[styles.notiAuthor, { color: palette.accent }]}>
                      {item.kind === 'approbation' ? '有坛友' : item.authorName}
                    </Text>
                    <Text style={[styles.notiVerb, { color: palette.textSecondary }]}>
                      {kindLabel}
                    </Text>
                  </View>
                  <Text style={[styles.notiTime, { color: palette.textMuted }]}>
                    {formatNgaTime(item.timestamp)}
                  </Text>
                </View>

                <Text style={[styles.notiSubject, { color: palette.text }]} numberOfLines={2}>
                  {item.threadSubject}
                </Text>

                {item.page > 1 || item.replyPid > 0 ? (
                  <Text style={[styles.notiFoot, { color: palette.textMuted }]}>
                    点击直达第 {item.page} 页 {item.replyPid ? `#${item.replyPid}` : ''}
                  </Text>
                ) : null}
              </Pressable>
            );
          }}
          ListEmptyComponent={
            <View style={styles.center}>
              <Ionicons name="notifications-off-outline" size={40} color={palette.textMuted} />
              <Text style={[styles.hintText, { color: palette.textMuted }]}>
                {errorMsg || '暂时没有收到新的回复通知'}
              </Text>
            </View>
          }
        />
      ) : (
        <FlatList
          data={myThreads}
          keyExtractor={(item, idx) => `${item.tid}_${item.replySnippet?.pid || 0}_${idx}`}
          contentContainerStyle={myThreads.length === 0 ? styles.emptyList : styles.listContent}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={async () => {
                setRefreshing(true);
                await loadData(activeTab, 1, false);
                setRefreshing(false);
              }}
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
              <Ionicons name="document-text-outline" size={40} color={palette.textMuted} />
              <Text style={[styles.hintText, { color: palette.textMuted }]}>
                {errorMsg ||
                  (activeTab === 'myReplies' ? '暂无回帖记录' : '暂无发布的主题帖')}
              </Text>
            </View>
          }
          ListFooterComponent={
            hasMore ? (
              <Pressable
                onPress={() => loadData(activeTab, page + 1, true)}
                style={[
                  styles.loadMoreBtn,
                  { backgroundColor: palette.surface, borderColor: palette.border },
                ]}
              >
                <Text style={[styles.loadMoreText, { color: palette.accent }]}>加载下一页</Text>
              </Pressable>
            ) : undefined
          }
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  tabBar: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  segTrack: {
    flexDirection: 'row',
    borderRadius: 18,
    padding: 3.5,
    gap: 3,
  },
  segBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 14,
    alignItems: 'center',
  },
  segText: {
    fontSize: 13,
    fontWeight: '700',
  },
  notiActions: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderBottomWidth: 1,
  },
  notiActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  notiActionText: {
    fontSize: 12,
    fontWeight: '600',
  },
  listContent: {
    paddingVertical: 8,
    paddingBottom: 98,
  },
  emptyList: {
    flexGrow: 1,
    paddingBottom: 80,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
    gap: 10,
  },
  hintText: {
    fontSize: 14,
    textAlign: 'center',
  },
  notiCard: {
    marginHorizontal: 12,
    marginVertical: 5,
    borderRadius: 18,
    borderWidth: 1,
    padding: 14,
    gap: 6,
  },
  notiTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  notiAuthorRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  unreadDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  notiAuthor: {
    fontSize: 13,
    fontWeight: '700',
  },
  notiVerb: {
    fontSize: 13,
  },
  notiTime: {
    fontSize: 11,
  },
  notiSubject: {
    fontSize: 15,
    fontWeight: '600',
    lineHeight: 22,
  },
  notiFoot: {
    fontSize: 12,
  },
  loadMoreBtn: {
    margin: 14,
    paddingVertical: 12,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
  },
  loadMoreText: {
    fontSize: 14,
    fontWeight: '600',
  },
});
