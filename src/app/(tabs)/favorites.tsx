import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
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
import { getTextOutlineStyle } from '@/constants/ngaTheme';
import { useApp } from '@/context/AppContext';
import { NgaApiError, ngaApi } from '@/services/ngaApi';
import type { NgaFavorFolder, NgaThreadItem } from '@/types/nga';

export default function FavoritesScreen() {
  const router = useRouter();
  const { session, palette } = useApp();
  const textOutline = getTextOutlineStyle(palette, 'normal');
  const subtleOutline = getTextOutlineStyle(palette, 'subtle');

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

  // Spring-animated sliding pill behind folder chips + content fade/slide transition
  const chipLayoutsRef = useRef<Record<string, { x: number; width: number }>>({});
  const [layoutTick, setLayoutTick] = useState(0);
  const pillX = useRef(new Animated.Value(0)).current;
  const pillW = useRef(new Animated.Value(0)).current;
  const pillReadyRef = useRef(false);
  const listAnim = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    const rect = chipLayoutsRef.current[selectedFolder];
    if (!rect || rect.width <= 0) return;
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
        <View style={[styles.folderBar, { backgroundColor: palette.surface, borderBottomColor: palette.divider }]}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.folderRow}>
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
                  onPress={() => {
                    if (f.id === selectedFolder) return;
                    setSelectedFolder(f.id);
                    animateListSwitch();
                    loadFavorites(f.id, 1, false);
                  }}
                  style={[
                    styles.folderChip,
                    {
                      backgroundColor: active ? 'transparent' : palette.surfaceAlt,
                      borderColor: active ? 'transparent' : palette.glassBorder,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.folderText,
                      !active && subtleOutline,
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

      <Animated.View
        style={[
          styles.animatedBody,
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
        {loading && threads.length === 0 ? (
          <View style={styles.center}>
            <View style={[styles.emptyPill, { backgroundColor: palette.card, borderColor: palette.glassBorder }]}>
              <ActivityIndicator size="large" color={palette.accent} />
              <Text style={[styles.hintText, subtleOutline, { color: palette.textSecondary }]}>
                正在加载收藏夹…
              </Text>
            </View>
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
                  onPress={() => loadFavorites(selectedFolder, page + 1, true)}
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
    fontWeight: '600',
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
