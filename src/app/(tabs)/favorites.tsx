import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { AuthRequiredCard } from '@/components/AuthRequiredCard';
import { ThreadRow } from '@/components/ThreadRow';
import { useApp } from '@/context/AppContext';
import { NgaApiError, ngaApi } from '@/services/ngaApi';
import type { NgaFavorFolder, NgaThreadItem } from '@/types/nga';

export default function FavoritesScreen() {
  const router = useRouter();
  const { session, palette } = useApp();

  const [folders, setFolders] = useState<NgaFavorFolder[]>([
    { id: '1', name: '默认收藏夹', isDefault: true },
  ]);
  const [selectedFolder, setSelectedFolder] = useState('1');
  const [threads, setThreads] = useState<NgaThreadItem[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [authExpired, setAuthExpired] = useState(false);

  const loadFavorites = useCallback(
    async (folderId: string, targetPage: number, append: boolean) => {
      if (!session) return;
      if (targetPage === 1 && !append) setLoading(true);
      setErrorMsg(null);
      setAuthExpired(false);

      try {
        if (targetPage === 1 && !append) {
          const list = await ngaApi.fetchFavoriteFolders(session);
          setFolders(list);
          if (!list.some((f) => f.id === folderId) && list[0]) {
            folderId = list[0].id;
            setSelectedFolder(folderId);
          }
        }
        const res = await ngaApi.fetchFavoriteThreads(session, folderId, targetPage);
        setPage(targetPage);
        setHasMore(res.threads.length >= res.perPage);
        setThreads((prev) => {
          if (!append) return res.threads;
          const existing = new Set(prev.map((x) => x.tid));
          return [...prev, ...res.threads.filter((x) => !existing.has(x.tid))];
        });
      } catch (err) {
        if (err instanceof NgaApiError && err.isAuthError) {
          setAuthExpired(true);
        }
        setErrorMsg(err instanceof Error ? err.message : '加载收藏夹失败');
      } finally {
        setLoading(false);
      }
    },
    [session]
  );

  useFocusEffect(
    useCallback(() => {
      if (session) {
        loadFavorites(selectedFolder, 1, false);
      }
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
    Alert.alert('取消收藏', `确定将《${item.subject}》从收藏夹移除吗？`, [
      { text: '取消', style: 'cancel' },
      {
        text: '移除',
        style: 'destructive',
        onPress: async () => {
          try {
            await ngaApi.removeFavoriteThread(session, item.tid, 0, page);
            setThreads((prev) => prev.filter((x) => x.tid !== item.tid));
          } catch (err) {
            Alert.alert('操作失败', err instanceof Error ? err.message : '移除收藏失败');
          }
        },
      },
    ]);
  };

  return (
    <View style={[styles.container, { backgroundColor: palette.background }]}>
      {folders.length > 1 ? (
        <View style={[styles.folderBar, { backgroundColor: palette.surface, borderBottomColor: palette.border }]}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.folderRow}>
            {folders.map((f) => {
              const active = f.id === selectedFolder;
              return (
                <Pressable
                  key={f.id}
                  onPress={() => {
                    setSelectedFolder(f.id);
                    loadFavorites(f.id, 1, false);
                  }}
                  style={[
                    styles.folderChip,
                    {
                      backgroundColor: active ? palette.accent : palette.surfaceAlt,
                      borderColor: active ? palette.accent : palette.border,
                    },
                  ]}
                >
                  <Text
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

      {loading && threads.length === 0 ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={palette.accent} />
          <Text style={[styles.hintText, { color: palette.textMuted }]}>正在加载收藏夹…</Text>
        </View>
      ) : (
        <FlatList
          data={threads}
          keyExtractor={(item, index) => `${item.tid}_${index}`}
          contentContainerStyle={threads.length === 0 ? styles.emptyList : styles.listContent}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={async () => {
                setRefreshing(true);
                await loadFavorites(selectedFolder, 1, false);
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
                  params: { tid: String(item.tid), subject: item.subject },
                })
              }
              onRemove={() => handleRemove(item)}
              removeLabel="取消收藏"
            />
          )}
          ListEmptyComponent={
            <View style={styles.center}>
              <Ionicons name="star-outline" size={40} color={palette.textMuted} />
              <Text style={[styles.hintText, { color: palette.textMuted }]}>
                {errorMsg || '当前收藏夹还没有收藏任何帖子'}
              </Text>
            </View>
          }
          ListFooterComponent={
            hasMore ? (
              <Pressable
                onPress={() => loadFavorites(selectedFolder, page + 1, true)}
                style={[styles.loadMoreBtn, { backgroundColor: palette.surface, borderColor: palette.border }]}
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
  folderBar: {
    borderBottomWidth: 1,
    paddingVertical: 8,
  },
  folderRow: {
    paddingHorizontal: 12,
    gap: 8,
  },
  folderChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
  },
  folderText: {
    fontSize: 13,
    fontWeight: '600',
  },
  listContent: {
    paddingVertical: 8,
    paddingBottom: 24,
  },
  emptyList: {
    flexGrow: 1,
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
