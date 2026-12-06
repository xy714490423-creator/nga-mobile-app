import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { FALLBACK_CATEGORIES, type BoardCategory, type BoardEntry } from '@/constants/boards';
import { useApp } from '@/context/AppContext';
import { ngaApi } from '@/services/ngaApi';

export default function ForumHomeScreen() {
  const router = useRouter();
  const { palette, session, pinnedBoards, togglePinBoard, isBoardPinned } = useApp();

  const [categories, setCategories] = useState<BoardCategory[]>(FALLBACK_CATEGORIES);
  const [selectedCatId, setSelectedCatId] = useState<string>(FALLBACK_CATEGORIES[0]?.id || 'other');
  const [searchText, setSearchText] = useState('');
  const [remoteSearchResults, setRemoteSearchResults] = useState<BoardEntry[] | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [searching, setSearching] = useState(false);
  const [accountBoards, setAccountBoards] = useState<BoardEntry[]>([]);

  const loadRemoteData = useCallback(async () => {
    try {
      const cats = await ngaApi.fetchCategories(session);
      setCategories(cats);
      if (session) {
        try {
          const favBoards = await ngaApi.fetchFavoriteBoards(session);
          setAccountBoards(favBoards);
        } catch {
          // ignore optional sync error
        }
      } else {
        setAccountBoards([]);
      }
    } catch {
      // Keep fallback categories if offline
    }
  }, [session]);

  useEffect(() => {
    loadRemoteData();
  }, [loadRemoteData]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await loadRemoteData();
    setRefreshing(false);
  }, [loadRemoteData]);

  const openBoard = useCallback(
    (board: BoardEntry) => {
      router.push({
        pathname: '/board/[fid]',
        params: {
          fid: board.fid || '0',
          stid: board.stid || '',
          name: board.name,
        },
      });
    },
    [router]
  );

  const handleQuickAction = useCallback(async () => {
    const q = searchText.trim();
    if (!q) {
      setRemoteSearchResults(null);
      return;
    }

    // Parse NGA URL or pure numeric TID directly
    const urlTid = q.match(/read\.php\?(?:[^#]*&)?tid=(\d+)/i);
    const urlFid = q.match(/thread\.php\?(?:[^#]*&)?fid=(-?\d+)/i);
    if (urlTid) {
      router.push({ pathname: '/thread/[tid]', params: { tid: urlTid[1] } });
      return;
    }
    if (urlFid) {
      router.push({ pathname: '/board/[fid]', params: { fid: urlFid[1] } });
      return;
    }
    if (/^\d{5,}$/.test(q)) {
      router.push({ pathname: '/thread/[tid]', params: { tid: q } });
      return;
    }

    setSearching(true);
    try {
      const remote = await ngaApi.searchBoards(q, 1, session);
      setRemoteSearchResults(remote);
    } catch (err) {
      Alert.alert('搜索提示', err instanceof Error ? err.message : '搜索版面失败');
    } finally {
      setSearching(false);
    }
  }, [router, searchText, session]);

  const localMatches = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    if (!q) return [];
    const seen = new Set<string>();
    const out: BoardEntry[] = [];
    for (const cat of categories) {
      for (const grp of cat.groups) {
        for (const f of grp.forums) {
          const key = `${f.fid}_${f.stid || ''}`;
          if (seen.has(key)) continue;
          if (
            f.name.toLowerCase().includes(q) ||
            (f.info && f.info.toLowerCase().includes(q)) ||
            f.fid === q
          ) {
            seen.add(key);
            out.push(f);
          }
        }
      }
    }
    return out.slice(0, 40);
  }, [categories, searchText]);

  const activeCategory = useMemo(
    () => categories.find((c) => c.id === selectedCatId) || categories[0],
    [categories, selectedCatId]
  );

  const isNumericQuery = /^\d{5,}$/.test(searchText.trim());

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: palette.background }]}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={palette.accent} />
      }
    >
      {/* Search & TID Jump Bar */}
      <View
        style={[
          styles.searchBar,
          { backgroundColor: palette.surface, borderColor: palette.border },
        ]}
      >
        <Ionicons name="search-outline" size={18} color={palette.textMuted} />
        <TextInput
          value={searchText}
          onChangeText={(t) => {
            setSearchText(t);
            if (!t.trim()) setRemoteSearchResults(null);
          }}
          onSubmitEditing={handleQuickAction}
          placeholder="搜索版块名称 / 版面FID / 输入帖子TID直达"
          placeholderTextColor={palette.textMuted}
          style={[styles.searchInput, { color: palette.text }]}
          returnKeyType="search"
        />
        {searchText ? (
          <Pressable
            onPress={() => {
              setSearchText('');
              setRemoteSearchResults(null);
            }}
            hitSlop={8}
          >
            <Ionicons name="close-circle" size={18} color={palette.textMuted} />
          </Pressable>
        ) : null}
        <Pressable
          onPress={handleQuickAction}
          style={[styles.goBtn, { backgroundColor: palette.accent }]}
        >
          <Text style={[styles.goBtnText, { color: palette.accentText }]}>
            {isNumericQuery ? '直达' : '搜索'}
          </Text>
        </Pressable>
      </View>

      {/* Direct TID Shortcut Hint */}
      {isNumericQuery ? (
        <Pressable
          onPress={() =>
            router.push({
              pathname: '/thread/[tid]',
              params: { tid: searchText.trim() },
            })
          }
          style={[
            styles.directCard,
            { backgroundColor: palette.accentSoft, borderColor: palette.accent },
          ]}
        >
          <Ionicons name="arrow-forward-circle-outline" size={20} color={palette.accent} />
          <Text style={[styles.directText, { color: palette.accent }]}>
            点击直达帖子 TID: {searchText.trim()}
          </Text>
        </Pressable>
      ) : null}

      {/* Search Results Mode */}
      {searchText.trim() ? (
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={[styles.sectionTitle, { color: palette.text }]}>
              匹配版面 ({(remoteSearchResults ?? localMatches).length})
            </Text>
            {searching ? <ActivityIndicator size="small" color={palette.accent} /> : null}
          </View>
          {(remoteSearchResults ?? localMatches).length === 0 ? (
            <Text style={[styles.emptyHint, { color: palette.textMuted }]}>
              本地未匹配到版面，可点右侧“搜索”向服务器检索，或直接输入完整帖子 TID。
            </Text>
          ) : (
            <View style={styles.boardGrid}>
              {(remoteSearchResults ?? localMatches).map((b, idx) => (
                <BoardCard
                  key={`sr_${b.fid}_${b.stid || ''}_${idx}`}
                  board={b}
                  pinned={isBoardPinned(b.fid, b.stid)}
                  onPress={() => openBoard(b)}
                  onTogglePin={() => togglePinBoard(b)}
                />
              ))}
            </View>
          )}
        </View>
      ) : (
        <>
          {/* Pinned Boards */}
          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <Text style={[styles.sectionTitle, { color: palette.text }]}>常用版面</Text>
              <Text style={[styles.sectionSub, { color: palette.textMuted }]}>
                长按或点星标收藏版面
              </Text>
            </View>
            <View style={styles.boardGrid}>
              {pinnedBoards.map((b, idx) => (
                <BoardCard
                  key={`pin_${b.fid}_${b.stid || ''}_${idx}`}
                  board={b}
                  pinned
                  onPress={() => openBoard(b)}
                  onTogglePin={() => togglePinBoard(b)}
                />
              ))}
            </View>
          </View>

          {/* Account Synced Boards (when logged in) */}
          {accountBoards.length > 0 ? (
            <View style={styles.section}>
              <View style={styles.sectionHeader}>
                <Text style={[styles.sectionTitle, { color: palette.text }]}>账号订阅版面</Text>
                <Text style={[styles.sectionSub, { color: palette.textMuted }]}>
                  来自 NGA 账号同步
                </Text>
              </View>
              <View style={styles.boardGrid}>
                {accountBoards.map((b, idx) => (
                  <BoardCard
                    key={`acc_${b.fid}_${idx}`}
                    board={b}
                    pinned={isBoardPinned(b.fid, b.stid)}
                    onPress={() => openBoard(b)}
                    onTogglePin={() => togglePinBoard(b)}
                  />
                ))}
              </View>
            </View>
          ) : null}

          {/* Full Directory Category Tabs */}
          <View style={styles.section}>
            <Text style={[styles.sectionTitle, { color: palette.text }]}>全站版块导航</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.catTabs}
            >
              {categories.map((cat) => {
                const active = cat.id === activeCategory?.id;
                return (
                  <Pressable
                    key={cat.id}
                    onPress={() => setSelectedCatId(cat.id)}
                    style={[
                      styles.catPill,
                      {
                        backgroundColor: active ? palette.accent : palette.surface,
                        borderColor: active ? palette.accent : palette.border,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.catPillText,
                        { color: active ? palette.accentText : palette.textSecondary },
                      ]}
                    >
                      {cat.name}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            {activeCategory?.groups.map((grp) => (
              <View key={grp.id} style={styles.groupBlock}>
                <Text style={[styles.groupTitle, { color: palette.textSecondary }]}>
                  {grp.name}
                </Text>
                <View style={styles.boardGrid}>
                  {grp.forums.map((f, idx) => (
                    <BoardCard
                      key={`f_${grp.id}_${f.fid}_${f.stid || ''}_${idx}`}
                      board={f}
                      pinned={isBoardPinned(f.fid, f.stid)}
                      onPress={() => openBoard(f)}
                      onTogglePin={() => togglePinBoard(f)}
                    />
                  ))}
                </View>
              </View>
            ))}
          </View>
        </>
      )}
    </ScrollView>
  );
}

function BoardCard({
  board,
  pinned,
  onPress,
  onTogglePin,
}: {
  board: BoardEntry;
  pinned: boolean;
  onPress: () => void;
  onTogglePin: () => void;
}) {
  const { palette } = useApp();
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onTogglePin}
      style={({ pressed }) => [
        styles.boardCard,
        {
          backgroundColor: pressed ? palette.surfaceAlt : palette.card,
          borderColor: palette.border,
        },
      ]}
    >
      <View style={styles.boardCardTop}>
        <Text style={[styles.boardName, { color: palette.text }]} numberOfLines={1}>
          {board.name}
        </Text>
        <Pressable onPress={onTogglePin} hitSlop={8}>
          <Ionicons
            name={pinned ? 'star' : 'star-outline'}
            size={15}
            color={pinned ? palette.accent : palette.textMuted}
          />
        </Pressable>
      </View>
      <Text style={[styles.boardInfo, { color: palette.textMuted }]} numberOfLines={1}>
        {board.info || (board.stid ? `合集 ${board.stid}` : `FID ${board.fid}`)}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    padding: 12,
    paddingBottom: 28,
    gap: 16,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 12,
    borderWidth: 1,
    paddingLeft: 12,
    paddingRight: 6,
    paddingVertical: 6,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    paddingVertical: 6,
  },
  goBtn: {
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  goBtnText: {
    fontSize: 13,
    fontWeight: '700',
  },
  directCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
  },
  directText: {
    fontSize: 14,
    fontWeight: '700',
  },
  section: {
    gap: 10,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  sectionSub: {
    fontSize: 12,
  },
  catTabs: {
    gap: 8,
    paddingVertical: 2,
  },
  catPill: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 18,
    borderWidth: 1,
  },
  catPillText: {
    fontSize: 13,
    fontWeight: '600',
  },
  groupBlock: {
    gap: 8,
    marginTop: 4,
  },
  groupTitle: {
    fontSize: 13,
    fontWeight: '700',
    paddingLeft: 2,
  },
  boardGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  boardCard: {
    width: '48.7%',
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 11,
    paddingVertical: 10,
    gap: 4,
  },
  boardCardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  boardName: {
    flex: 1,
    fontSize: 14,
    fontWeight: '700',
  },
  boardInfo: {
    fontSize: 11,
  },
  emptyHint: {
    fontSize: 13,
    lineHeight: 20,
    paddingVertical: 12,
  },
});
