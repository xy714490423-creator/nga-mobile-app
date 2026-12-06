import { Ionicons } from '@expo/vector-icons';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { BoardIcon } from '@/components/BoardIcon';
import { CatgirlBackdrop } from '@/components/CatgirlBackdrop';
import { ThreadRow } from '@/components/ThreadRow';
import { getTextOutlineStyle } from '@/constants/ngaTheme';
import { useApp } from '@/context/AppContext';
import { ngaApi } from '@/services/ngaApi';
import type { NgaSubForum, NgaThreadItem } from '@/types/nga';

export default function BoardScreen() {
  const params = useLocalSearchParams<{ fid: string; stid?: string; name?: string }>();
  const router = useRouter();
  const { session, palette, isBoardPinned, togglePinBoard, recordVisitedBoard, postMutationSignal } = useApp();
  const lastHandledPostTsRef = useRef<number>(postMutationSignal?.ts || 0);

  const fid = params.fid || '';
  const stid = params.stid || '';
  const [boardName, setBoardName] = useState(params.name || (stid ? `合集 ${stid}` : `版面 ${fid}`));

  const [threads, setThreads] = useState<NgaThreadItem[]>([]);
  const [subForums, setSubForums] = useState<NgaSubForum[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [orderBy, setOrderBy] = useState<'lastpostdesc' | 'postdatedesc'>('lastpostdesc');
  const [recommendOnly, setRecommendOnly] = useState(false);
  const [searchKey, setSearchKey] = useState('');
  const [activeQuery, setActiveQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const listRef = useRef<FlatList<NgaThreadItem>>(null);

  const loadThreads = useCallback(
    async (targetPage: number, append: boolean, qOverride?: string) => {
      const q = qOverride !== undefined ? qOverride : activeQuery;
      if (targetPage === 1 && !append) setLoading(true);
      else if (append) setLoadingMore(true);
      setErrorMsg(null);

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
        setSubForums(res.subForums);
        setPage(targetPage);
        setHasMore(res.threads.length >= Math.min(20, res.perPage));
        setThreads((prev) => {
          if (!append) return res.threads;
          const existing = new Set(prev.map((x) => x.tid));
          return [...prev, ...res.threads.filter((x) => !existing.has(x.tid))];
        });
        if (targetPage === 1 && !append) {
          listRef.current?.scrollToOffset({ offset: 0, animated: false });
        }
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : '加载版面失败');
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [fid, stid, params.name, recommendOnly, orderBy, activeQuery, session, recordVisitedBoard]
  );

  useEffect(() => {
    loadThreads(1, false);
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
        loadThreads(1, false);
      }
    }, [postMutationSignal, fid, loadThreads])
  );

  const pinned = isBoardPinned(fid, stid || undefined);

  const handleOpenCompose = () => {
    if (!session) {
      Alert.alert('需要登录', '发新帖需要登录 NGA 账号，是否前往登录？', [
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
                  getTextOutlineStyle(palette, 'subtle'),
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
                onPress={() => {
                  togglePinBoard({
                    fid: fid || '0',
                    stid: stid || undefined,
                    name: boardName,
                  }).catch((err) => {
                    Alert.alert('操作失败', err instanceof Error ? err.message : '更新收藏版面失败');
                  });
                }}
                hitSlop={8}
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

      {/* Search + Filters */}
      <View
        style={[
          styles.controlBox,
          { backgroundColor: palette.surface, borderBottomColor: palette.border },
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
              setActiveQuery(searchKey.trim());
              loadThreads(1, false, searchKey.trim());
            }}
            placeholder="版内关键词搜索…"
            placeholderTextColor={palette.textMuted}
            style={[styles.searchInput, { color: palette.text }]}
            returnKeyType="search"
          />
          {searchKey || activeQuery ? (
            <Pressable
              onPress={() => {
                setSearchKey('');
                setActiveQuery('');
                loadThreads(1, false, '');
              }}
              hitSlop={8}
            >
              <Ionicons name="close-circle" size={16} color={palette.textMuted} />
            </Pressable>
          ) : null}
        </View>

        <View style={styles.filterRow}>
          <Pressable
            onPress={() => {
              setRecommendOnly(false);
              setOrderBy('lastpostdesc');
            }}
            style={[
              styles.filterChip,
              {
                backgroundColor:
                  orderBy === 'lastpostdesc' && !recommendOnly ? palette.accent : palette.surfaceAlt,
              },
            ]}
          >
            <Text
              style={[
                styles.filterText,
                {
                  color:
                    orderBy === 'lastpostdesc' && !recommendOnly
                      ? palette.accentText
                      : palette.textSecondary,
                },
              ]}
            >
              最新回复
            </Text>
          </Pressable>
          <Pressable
            onPress={() => {
              setRecommendOnly(false);
              setOrderBy('postdatedesc');
            }}
            style={[
              styles.filterChip,
              {
                backgroundColor:
                  orderBy === 'postdatedesc' && !recommendOnly ? palette.accent : palette.surfaceAlt,
              },
            ]}
          >
            <Text
              style={[
                styles.filterText,
                {
                  color:
                    orderBy === 'postdatedesc' && !recommendOnly
                      ? palette.accentText
                      : palette.textSecondary,
                },
              ]}
            >
              最新发布
            </Text>
          </Pressable>
          <Pressable
            onPress={() => setRecommendOnly((v) => !v)}
            style={[
              styles.filterChip,
              {
                backgroundColor: recommendOnly ? palette.badgeDigest : palette.surfaceAlt,
              },
            ]}
          >
            <Text
              style={[
                styles.filterText,
                { color: recommendOnly ? '#FFFFFF' : palette.textSecondary },
              ]}
            >
              只看精华
            </Text>
          </Pressable>
        </View>

        {subForums.length > 0 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.subForumRow}
          >
            {subForums.map((sf) => (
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
                  { backgroundColor: palette.card, borderColor: palette.border },
                ]}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                  <BoardIcon
                    fid={sf.fid || fid}
                    stid={sf.stid}
                    size={16}
                    borderRadius={4}
                  />
                  <Text style={[styles.subText, { color: palette.textSecondary }]}>
                    {sf.name}
                  </Text>
                </View>
              </Pressable>
            ))}
          </ScrollView>
        ) : null}
      </View>

      {loading && threads.length === 0 ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={palette.accent} />
          <Text style={[styles.hintText, { color: palette.textMuted }]}>正在加载帖子列表…</Text>
        </View>
      ) : (
        <FlatList
          ref={listRef}
          data={threads}
          keyExtractor={(item, idx) => `${item.tid}_${idx}`}
          contentContainerStyle={threads.length === 0 ? styles.emptyList : styles.listContent}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={async () => {
                setRefreshing(true);
                await loadThreads(1, false);
                setRefreshing(false);
              }}
              tintColor={palette.accent}
            />
          }
          renderItem={({ item }) => (
            <ThreadRow
              item={item}
              onPress={() => {
                if (item.isCollection) {
                  router.push({
                    pathname: '/board/[fid]',
                    params: { fid: '0', stid: String(item.tid), name: item.subject },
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
          onEndReachedThreshold={0.4}
          onEndReached={() => {
            if (hasMore && !loadingMore && !loading) {
              loadThreads(page + 1, true);
            }
          }}
          ListEmptyComponent={
            <View style={styles.center}>
              <Ionicons name="newspaper-outline" size={40} color={palette.textMuted} />
              <Text style={[styles.hintText, { color: palette.textMuted }]}>
                {errorMsg || '该版面暂无可显示的帖子'}
              </Text>
              <Pressable
                onPress={() => loadThreads(1, false)}
                style={[styles.retryBtn, { borderColor: palette.accent }]}
              >
                <Text style={{ color: palette.accent, fontWeight: '600' }}>重新加载</Text>
              </Pressable>
            </View>
          }
          ListFooterComponent={
            loadingMore ? (
              <View style={styles.footerLoader}>
                <ActivityIndicator size="small" color={palette.accent} />
                <Text style={[styles.hintText, { color: palette.textMuted }]}>加载下一页…</Text>
              </View>
            ) : undefined
          }
        />
      )}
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
  filterRow: {
    flexDirection: 'row',
    gap: 8,
  },
  filterChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 14,
  },
  filterText: {
    fontSize: 12,
    fontWeight: '600',
  },
  subForumRow: {
    gap: 6,
    paddingTop: 2,
  },
  subChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
  },
  subText: {
    fontSize: 12,
    fontWeight: '500',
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
    gap: 10,
  },
  hintText: {
    fontSize: 13,
    textAlign: 'center',
  },
  retryBtn: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 16,
    paddingVertical: 8,
    marginTop: 4,
  },
  footerLoader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 16,
  },
});
