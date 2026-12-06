import { Ionicons } from '@expo/vector-icons';
import { Image as ExpoImage } from 'expo-image';
import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  BackHandler,
  Keyboard,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AddBoardModal } from '@/components/AddBoardModal';
import { BoardIcon } from '@/components/BoardIcon';
import {
  FALLBACK_CATEGORIES,
  getBoardKey,
  type BoardCategory,
  type BoardEntry,
} from '@/constants/boards';
import { getCardShadow } from '@/constants/ngaTheme';
import { ANDROID_SAFE_TEXT_PROPS } from '@/constants/textSafety';
import { useApp } from '@/context/AppContext';
import { ngaApi } from '@/services/ngaApi';
import { NGA_DEFAULT_BOARD_ICON_URL } from '@/services/ngaJson';

const FAVORITES_TAB_ID = '__favorites__';
const INITIAL_RECENT_LIMIT = 8;

export default function ForumHomeScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const {
    palette,
    session,
    profile,
    favoriteBoards,
    visitedBoards,
    isAccountBoardsSynced,
    refreshFavoriteBoards,
    togglePinBoard,
    removeFavoriteBoard,
    moveFavoriteBoard,
    isBoardPinned,
    clearVisitedBoards,
    checkInStat,
    performCheckInNow,
  } = useApp();

  const [categories, setCategories] = useState<BoardCategory[]>(FALLBACK_CATEGORIES);
  const [selectedRailId, setSelectedRailId] = useState<string>(FAVORITES_TAB_ID);
  const [searchText, setSearchText] = useState('');
  const [remoteSearchResults, setRemoteSearchResults] = useState<BoardEntry[] | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [searching, setSearching] = useState(false);

  const [editingFavorites, setEditingFavorites] = useState(false);
  const [selectedEditKey, setSelectedEditKey] = useState<string | null>(null);
  const [showAllRecent, setShowAllRecent] = useState(false);
  const [addModalVisible, setAddModalVisible] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [checkingIn, setCheckingIn] = useState(false);
  const checkedInToday = Boolean(checkInStat?.checkedInToday);

  // Spring-animated left category rail indicator + right pane switch transition
  const railRectsRef = useRef<Record<string, { y: number; height: number }>>({});
  const [railLayoutTick, setRailLayoutTick] = useState(0);
  const railBarY = useRef(new Animated.Value(0)).current;
  const railBarH = useRef(new Animated.Value(0)).current;
  const railReadyRef = useRef(false);
  const paneAnim = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    const rect = railRectsRef.current[selectedRailId];
    if (!rect || rect.height <= 0) return;
    if (!railReadyRef.current) {
      railReadyRef.current = true;
      railBarY.setValue(rect.y);
      railBarH.setValue(rect.height);
    } else {
      Animated.parallel([
        Animated.spring(railBarY, {
          toValue: rect.y,
          stiffness: 300,
          damping: 26,
          mass: 0.72,
          useNativeDriver: false,
        }),
        Animated.spring(railBarH, {
          toValue: rect.height,
          stiffness: 300,
          damping: 26,
          mass: 0.72,
          useNativeDriver: false,
        }),
      ]).start();
    }
  }, [selectedRailId, railLayoutTick, railBarY, railBarH]);

  const switchRailCategory = useCallback(
    (nextId: string) => {
      if (nextId === selectedRailId) return;
      setSelectedRailId(nextId);
      paneAnim.setValue(0);
      Animated.timing(paneAnim, {
        toValue: 1,
        duration: 210,
        useNativeDriver: true,
      }).start();
    },
    [selectedRailId, paneAnim]
  );

  const loadRemoteData = useCallback(async () => {
    try {
      const cats = await ngaApi.fetchCategories(session);
      setCategories(cats);
    } catch {
      // Keep fallback categories if offline
    }
    if (session) {
      try {
        await refreshFavoriteBoards();
      } catch {
        // ignore optional sync error
      }
    }
  }, [session, refreshFavoriteBoards]);

  const handleQuickCheckIn = useCallback(async () => {
    if (!session) {
      router.push('/login');
      return;
    }
    if (checkingIn) return;
    setCheckingIn(true);
    try {
      const res = await performCheckInNow();
      if (res) {
        const detailText = res.stat
          ? `${res.message}\n累计签到 ${res.stat.sum} 天 · 连续 ${res.stat.continued} 天`
          : res.message;
        Alert.alert(res.alreadyCheckedIn ? '今日已签到' : '签到成功', detailText);
      }
    } catch (err) {
      Alert.alert('签到失败', err instanceof Error ? err.message : '请稍后重试');
    } finally {
      setCheckingIn(false);
    }
  }, [session, checkingIn, router, performCheckInNow]);

  useEffect(() => {
    loadRemoteData();
  }, [loadRemoteData]);

  // Clear edit selection if board was removed
  useEffect(() => {
    if (selectedEditKey && !favoriteBoards.some((b) => getBoardKey(b) === selectedEditKey)) {
      setSelectedEditKey(null);
    }
  }, [favoriteBoards, selectedEditKey]);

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

  const handleToggleBoard = useCallback(
    async (board: BoardEntry) => {
      const key = getBoardKey(board);
      if (busyKey === key) return;
      setBusyKey(key);
      try {
        await togglePinBoard(board);
      } catch (err) {
        Alert.alert('操作失败', err instanceof Error ? err.message : '同步收藏版面失败');
      } finally {
        setBusyKey(null);
      }
    },
    [busyKey, togglePinBoard]
  );

  const handleRemoveBoard = useCallback(
    async (board: BoardEntry) => {
      const key = getBoardKey(board);
      if (busyKey === key) return;
      setBusyKey(key);
      try {
        await removeFavoriteBoard(board);
      } catch (err) {
        Alert.alert('取消收藏失败', err instanceof Error ? err.message : '请稍后重试');
      } finally {
        setBusyKey(null);
      }
    },
    [busyKey, removeFavoriteBoard]
  );

  const handleConfirmClearRecent = useCallback(() => {
    Alert.alert('清空最近访问', '确定要清空最近访问过的版面记录吗？', [
      { text: '取消', style: 'cancel' },
      {
        text: '清空',
        style: 'destructive',
        onPress: () => {
          clearVisitedBoards().catch(() => undefined);
        },
      },
    ]);
  }, [clearVisitedBoards]);

  const handleQuickAction = useCallback(async () => {
    const q = searchText.trim();
    if (!q) {
      setRemoteSearchResults(null);
      return;
    }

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
    if (/^\d{6,}$/.test(q)) {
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
          const key = getBoardKey(f);
          if (seen.has(key)) continue;
          if (
            f.name.toLowerCase().includes(q) ||
            (f.info && f.info.toLowerCase().includes(q)) ||
            f.fid === q ||
            (f.stid && f.stid === q)
          ) {
            seen.add(key);
            out.push(f);
          }
        }
      }
    }
    return out.slice(0, 50);
  }, [categories, searchText]);

  const activeCategory = useMemo(
    () =>
      selectedRailId === FAVORITES_TAB_ID
        ? null
        : categories.find((c) => c.id === selectedRailId) || categories[0] || null,
    [categories, selectedRailId]
  );

  const activeCategoryCount = useMemo(() => {
    if (!activeCategory) return 0;
    return activeCategory.groups.reduce((sum, g) => sum + g.forums.length, 0);
  }, [activeCategory]);

  const selectedEditIndex = useMemo(() => {
    if (!selectedEditKey) return -1;
    return favoriteBoards.findIndex((b) => getBoardKey(b) === selectedEditKey);
  }, [favoriteBoards, selectedEditKey]);

  const selectedEditBoard =
    selectedEditIndex >= 0 ? favoriteBoards[selectedEditIndex] : null;

  const trimmedQuery = searchText.trim();
  const isTidQuery = /^\d{5,}$/.test(trimmedQuery);
  const exitSearchMode = useCallback(() => {
    setSearchText('');
    setRemoteSearchResults(null);
    Keyboard.dismiss();
  }, []);

  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        if (searchText.length > 0 || remoteSearchResults !== null) {
          exitSearchMode();
          return true;
        }
        if (editingFavorites) {
          setEditingFavorites(false);
          setSelectedEditKey(null);
          return true;
        }
        if (selectedRailId !== FAVORITES_TAB_ID) {
          switchRailCategory(FAVORITES_TAB_ID);
          return true;
        }
        return false;
      });
      return () => sub.remove();
    }, [
      searchText,
      remoteSearchResults,
      editingFavorites,
      selectedRailId,
      exitSearchMode,
      switchRailCategory,
    ])
  );

  const isFidQuery = /^-?\d{1,9}$/.test(trimmedQuery) && trimmedQuery !== '0';
  const displayedRecent = showAllRecent
    ? visitedBoards
    : visitedBoards.slice(0, INITIAL_RECENT_LIMIT);
  const avatarUri = profile?.avatar || session?.avatar;

  return (
    <View style={[styles.container, { backgroundColor: palette.railActiveBg }]}>
      {/* Sleek Integrated Header & Pill Search Bar */}
      <View
        style={[
          styles.topHeader,
          {
            paddingTop: Math.max(insets.top, 10) + 6,
            backgroundColor: palette.surface,
            borderBottomColor: palette.divider,
          },
        ]}
      >
        {trimmedQuery ? (
          <Pressable
            onPress={exitSearchMode}
            accessibilityLabel="退出搜索"
            style={[
              styles.avatarBtn,
              { backgroundColor: palette.glassBg, borderColor: palette.glassBorder },
            ]}
            hitSlop={6}
          >
            <Ionicons name="chevron-back" size={20} color={palette.text} />
          </Pressable>
        ) : (
          <Pressable
            onPress={() => router.push(session ? '/(tabs)/profile' : '/login')}
            style={[
              styles.avatarBtn,
              { backgroundColor: palette.iconTileBg, borderColor: palette.border },
            ]}
            hitSlop={6}
          >
            {avatarUri ? (
              <ExpoImage
                source={{ uri: avatarUri }}
                style={styles.avatarImg}
                contentFit="cover"
                cachePolicy="memory-disk"
              />
            ) : (
              <Ionicons
                name={session ? 'person' : 'paw'}
                size={18}
                color={session ? palette.accent : palette.gold}
              />
            )}
          </Pressable>
        )}

        <View
          style={[
            styles.searchPill,
            { backgroundColor: palette.glassBg, borderColor: palette.glassBorder },
          ]}
        >
          <Ionicons name="search-outline" size={16} color={palette.textMuted} />
          <TextInput
            value={searchText}
            onChangeText={(t) => {
              setSearchText(t);
              if (!t.trim()) setRemoteSearchResults(null);
            }}
            onSubmitEditing={handleQuickAction}
            placeholder="搜索版块、FID 或帖子 TID 直达"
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
              <Ionicons name="close-circle" size={16} color={palette.textMuted} />
            </Pressable>
          ) : null}
          {trimmedQuery ? (
            <Pressable
              onPress={handleQuickAction}
              style={[styles.goBtn, { backgroundColor: palette.accent }]}
            >
              <Text style={[styles.goBtnText, { color: palette.accentText }]}>
                {/^\d{6,}$/.test(trimmedQuery) ? '直达' : '搜索'}
              </Text>
            </Pressable>
          ) : null}
        </View>

        {session ? (
          <Pressable
            onPress={handleQuickCheckIn}
            disabled={checkingIn}
            hitSlop={4}
            style={[
              styles.headerCheckInBtn,
              {
                backgroundColor: checkedInToday ? palette.surfaceAlt : palette.accent,
                borderColor: checkedInToday ? palette.glassBorder : palette.accent,
              },
            ]}
          >
            {checkingIn ? (
              <ActivityIndicator size="small" color={palette.accentText} />
            ) : (
              <Text
                style={[
                  styles.headerCheckInText,
                  { color: checkedInToday ? palette.textSecondary : palette.accentText },
                ]}
              >
                {checkedInToday ? '已签' : '签到'}
              </Text>
            )}
          </Pressable>
        ) : null}
      </View>

      {/* Search Mode */}
      {trimmedQuery ? (
        <ScrollView
          style={[styles.searchScroll, { backgroundColor: palette.background }]}
          contentContainerStyle={styles.searchScrollContent}
          keyboardShouldPersistTaps="handled"
        >
          {isTidQuery || isFidQuery ? (
            <View style={styles.directRowWrap}>
              {isTidQuery ? (
                <Pressable
                  onPress={() =>
                    router.push({
                      pathname: '/thread/[tid]',
                      params: { tid: trimmedQuery },
                    })
                  }
                  style={[
                    styles.directCard,
                    { backgroundColor: palette.accentSoft, borderColor: palette.accent },
                  ]}
                >
                  <Ionicons name="document-text-outline" size={17} color={palette.accent} />
                  <Text style={[styles.directText, { color: palette.accent }]}>
                    直达帖子 TID {trimmedQuery}
                  </Text>
                  <Ionicons name="chevron-forward" size={15} color={palette.accent} />
                </Pressable>
              ) : null}
              {isFidQuery ? (
                <Pressable
                  onPress={() =>
                    router.push({
                      pathname: '/board/[fid]',
                      params: { fid: trimmedQuery },
                    })
                  }
                  style={[
                    styles.directCard,
                    { backgroundColor: palette.goldSoft, borderColor: palette.gold },
                  ]}
                >
                  <Ionicons name="folder-open-outline" size={17} color={palette.gold} />
                  <Text style={[styles.directText, { color: palette.gold }]}>
                    直达版面 FID {trimmedQuery}
                  </Text>
                  <Ionicons name="chevron-forward" size={15} color={palette.gold} />
                </Pressable>
              ) : null}
            </View>
          ) : null}

          <View
            style={[
              styles.searchSectionHeader,
              styles.paneHeaderGlass,
              { backgroundColor: palette.glassBg, borderColor: palette.glassBorder, marginHorizontal: 0 },
            ]}
          >
            <Text {...ANDROID_SAFE_TEXT_PROPS} style={[styles.sectionTitle, { color: palette.text }]}>
              {remoteSearchResults ? '全站搜索结果' : '本地匹配版面'} (
              {(remoteSearchResults ?? localMatches).length})
            </Text>
            <Pressable
              onPress={handleQuickAction}
              disabled={searching}
              style={[
                styles.syncChip,
                { backgroundColor: palette.surface, borderColor: palette.border },
              ]}
            >
              {searching ? (
                <ActivityIndicator size="small" color={palette.accent} />
              ) : (
                <>
                  <Ionicons name="cloud-outline" size={13} color={palette.accent} />
                  <Text
                    {...ANDROID_SAFE_TEXT_PROPS}
                    style={{ fontSize: 11.5, fontWeight: '700', color: palette.accent, paddingRight: 2 }}
                  >
                    联网检索
                  </Text>
                </>
              )}
            </Pressable>
          </View>

          {(remoteSearchResults ?? localMatches).length === 0 ? (
            <View style={styles.emptyBlock}>
              <Ionicons name="compass-outline" size={40} color={palette.textMuted} />
              <Text style={[styles.emptyTitle, { color: palette.textSecondary }]}>
                未找到匹配的版面
              </Text>
              <Text style={[styles.emptyHint, { color: palette.textMuted }]}>
                点右上角「联网检索」搜索 NGA 全部子版面，或直接输入完整帖子 TID / 链接。
              </Text>
            </View>
          ) : (
            <View style={styles.listStack}>
              {(remoteSearchResults ?? localMatches).map((b, idx) => (
                <BoardListRow
                  key={`sr_${getBoardKey(b)}_${idx}`}
                  board={b}
                  pinned={isBoardPinned(b.fid, b.stid)}
                  busy={busyKey === getBoardKey(b)}
                  onPress={() => openBoard(b)}
                  onTogglePin={() => handleToggleBoard(b)}
                />
              ))}
            </View>
          )}
        </ScrollView>
      ) : (
        /* Official NGA APP Style Two-Pane Directory */
        <View style={styles.splitBody}>
          {/* Left Vertical Category Rail */}
          <View
            style={[
              styles.leftRailWrap,
              { backgroundColor: palette.railBg, borderRightColor: palette.divider },
            ]}
          >
            <ScrollView
              contentContainerStyle={styles.leftRailContent}
              showsVerticalScrollIndicator={false}
            >
            {/* Spring-animated sliding active highlight & crimson bar */}
            <Animated.View
              pointerEvents="none"
              style={[
                styles.railSlidingHighlight,
                {
                  top: railBarY,
                  height: railBarH,
                  backgroundColor: palette.card,
                },
              ]}
            >
              <View style={[styles.railIndicator, { backgroundColor: palette.accent }]} />
            </Animated.View>

            <Pressable
              onLayout={(e) => {
                const { y, height } = e.nativeEvent.layout;
                const prev = railRectsRef.current[FAVORITES_TAB_ID];
                if (!prev || Math.abs(prev.y - y) > 1 || Math.abs(prev.height - height) > 1) {
                  railRectsRef.current[FAVORITES_TAB_ID] = { y, height };
                  setRailLayoutTick((n) => n + 1);
                }
              }}
              onPress={() => {
                switchRailCategory(FAVORITES_TAB_ID);
              }}
              style={[styles.railItem, styles.railFavItem]}
            >
              <View
                style={[
                  styles.railBadgeCircle,
                  {
                    backgroundColor:
                      selectedRailId === FAVORITES_TAB_ID
                        ? palette.goldSoft
                        : palette.surfaceAlt,
                  },
                ]}
              >
                <ExpoImage
                  source={{
                    uri: NGA_DEFAULT_BOARD_ICON_URL,
                    headers: { Referer: 'https://bbs.nga.cn/' },
                  }}
                  style={styles.railPawImg}
                  contentFit="contain"
                  cachePolicy="memory-disk"
                />
              </View>
              <Text
                {...ANDROID_SAFE_TEXT_PROPS}
                style={[
                  styles.railText,
                  {
                    color:
                      selectedRailId === FAVORITES_TAB_ID
                        ? palette.accent
                        : palette.textSecondary,
                    fontWeight: selectedRailId === FAVORITES_TAB_ID ? '700' : '400',
                  },
                ]}
              >
                {'推荐\n收藏'}
              </Text>
            </Pressable>

            {categories.map((cat) => {
              const active = selectedRailId === cat.id;
              return (
                <Pressable
                  key={cat.id}
                  onLayout={(e) => {
                    const { y, height } = e.nativeEvent.layout;
                    const prev = railRectsRef.current[cat.id];
                    if (!prev || Math.abs(prev.y - y) > 1 || Math.abs(prev.height - height) > 1) {
                      railRectsRef.current[cat.id] = { y, height };
                      setRailLayoutTick((n) => n + 1);
                    }
                  }}
                  onPress={() => {
                    switchRailCategory(cat.id);
                    if (editingFavorites) {
                      setEditingFavorites(false);
                      setSelectedEditKey(null);
                    }
                  }}
                  style={styles.railItem}
                >
                  <Text
                    {...ANDROID_SAFE_TEXT_PROPS}
                    numberOfLines={2}
                    style={[
                      styles.railText,
                      {
                        color: active ? palette.accent : palette.textSecondary,
                        fontWeight: active ? '700' : '400',
                      },
                    ]}
                  >
                    {cat.name}
                  </Text>
                </Pressable>
              );
            })}
            </ScrollView>
          </View>

          {/* Right Scrollable Content Pane with smooth transition */}
          <Animated.View
            style={[
              styles.rightPane,
              {
                opacity: paneAnim,
                transform: [
                  {
                    translateY: paneAnim.interpolate({
                      inputRange: [0, 1],
                      outputRange: [12, 0],
                    }),
                  },
                ],
              },
            ]}
          >
          <ScrollView
            style={[styles.rightPane, { backgroundColor: palette.railActiveBg }]}
            contentContainerStyle={styles.rightPaneContent}
            showsVerticalScrollIndicator={false}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={onRefresh}
                colors={[palette.accent]}
                progressBackgroundColor={palette.surface}
                tintColor={palette.accent}
              />
            }
          >
            {selectedRailId === FAVORITES_TAB_ID ? (
              <>
                {/* 最近访问 */}
                {visitedBoards.length > 0 ? (
                  <View style={styles.paneSection}>
                    <View
                      style={[
                        styles.paneHeader,
                        styles.paneHeaderGlass,
                        { backgroundColor: palette.glassBg, borderColor: palette.glassBorder },
                      ]}
                    >
                      <View style={styles.paneTitleGroup}>
                        <Text
                          {...ANDROID_SAFE_TEXT_PROPS}
                          style={[styles.sectionTitle, { color: palette.text }]}
                        >
                          最近访问
                        </Text>
                        {visitedBoards.length > INITIAL_RECENT_LIMIT ? (
                          <Pressable
                            onPress={() => setShowAllRecent((v) => !v)}
                            hitSlop={6}
                          >
                            <Text
                              {...ANDROID_SAFE_TEXT_PROPS}
                              style={[styles.tinyLink, { color: palette.textMuted }]}
                            >
                              {showAllRecent ? '收起' : `全部(${visitedBoards.length})`}
                            </Text>
                          </Pressable>
                        ) : null}
                      </View>
                      <Pressable onPress={handleConfirmClearRecent} hitSlop={8}>
                        <Text
                          {...ANDROID_SAFE_TEXT_PROPS}
                          style={[styles.headerActionMuted, { color: palette.textMuted }]}
                        >
                          清空
                        </Text>
                      </Pressable>
                    </View>

                    <View style={styles.iconGrid}>
                      {displayedRecent.map((b, idx) => (
                        <BoardIconTile
                          key={`rec_${getBoardKey(b)}_${idx}`}
                          board={b}
                          onPress={() => openBoard(b)}
                        />
                      ))}
                    </View>

                    <View style={[styles.divider, { backgroundColor: palette.divider }]} />
                  </View>
                ) : null}

                {/* 我的收藏 */}
                <View style={styles.paneSection}>
                  <View
                    style={[
                      styles.paneHeader,
                      styles.paneHeaderGlass,
                      { backgroundColor: palette.glassBg, borderColor: palette.glassBorder },
                    ]}
                  >
                    <View style={styles.paneTitleGroup}>
                      <Text
                        {...ANDROID_SAFE_TEXT_PROPS}
                        style={[styles.sectionTitle, { color: palette.text }]}
                      >
                        我的收藏
                      </Text>
                      {isAccountBoardsSynced ? (
                        <View
                          style={[
                            styles.statusTag,
                            { backgroundColor: palette.successSoft },
                          ]}
                        >
                          <View
                            style={[styles.statusDot, { backgroundColor: palette.success }]}
                          />
                          <Text style={[styles.statusTagText, { color: palette.success }]}>
                            账号同步
                          </Text>
                        </View>
                      ) : session ? (
                        <Pressable
                          onPress={() => refreshFavoriteBoards().catch(() => undefined)}
                          style={[
                            styles.statusTag,
                            { backgroundColor: palette.surfaceAlt },
                          ]}
                        >
                          <Text
                            style={[styles.statusTagText, { color: palette.textSecondary }]}
                          >
                            点此同步
                          </Text>
                        </Pressable>
                      ) : (
                        <View
                          style={[
                            styles.statusTag,
                            { backgroundColor: palette.surfaceAlt },
                          ]}
                        >
                          <Text style={[styles.statusTagText, { color: palette.textMuted }]}>
                            本地
                          </Text>
                        </View>
                      )}
                    </View>

                    <Pressable
                      onPress={() => {
                        setEditingFavorites((prev) => {
                          if (prev) setSelectedEditKey(null);
                          return !prev;
                        });
                      }}
                      hitSlop={8}
                      style={[
                        styles.editBtn,
                        editingFavorites
                          ? { backgroundColor: palette.accent, borderColor: palette.accent }
                          : {
                              backgroundColor: 'transparent',
                              borderColor: 'transparent',
                            },
                      ]}
                    >
                      <Text
                        style={[
                          styles.editBtnText,
                          {
                            color: editingFavorites
                              ? palette.accentText
                              : palette.textSecondary,
                          },
                        ]}
                      >
                        {editingFavorites ? '完成' : '编辑'}
                      </Text>
                    </Pressable>
                  </View>

                  {/* Edit Control Bar */}
                  {editingFavorites ? (
                    <View
                      style={[
                        styles.editBar,
                        {
                          backgroundColor: palette.surfaceAlt,
                          borderColor: palette.border,
                        },
                      ]}
                    >
                      {selectedEditBoard ? (
                        <>
                          <View style={styles.editSelectedRow}>
                            <BoardIcon
                              fid={selectedEditBoard.fid}
                              stid={selectedEditBoard.stid}
                              icon={selectedEditBoard.icon}
                              size={20}
                              borderRadius={6}
                            />
                            <Text
                              style={[styles.editSelectedName, { color: palette.text }]}
                              numberOfLines={1}
                            >
                              {selectedEditBoard.name}
                            </Text>
                            <Text style={[styles.editSelectedPos, { color: palette.textMuted }]}>
                              {selectedEditIndex + 1}/{favoriteBoards.length}
                            </Text>
                          </View>
                          <View style={styles.editActionRow}>
                            <EditActionBtn
                              icon="arrow-up"
                              label="置顶"
                              disabled={selectedEditIndex <= 0}
                              onPress={() => moveFavoriteBoard(selectedEditBoard, 'top')}
                            />
                            <EditActionBtn
                              icon="chevron-back"
                              label="前移"
                              disabled={selectedEditIndex <= 0}
                              onPress={() => moveFavoriteBoard(selectedEditBoard, 'left')}
                            />
                            <EditActionBtn
                              icon="chevron-forward"
                              label="后移"
                              disabled={selectedEditIndex >= favoriteBoards.length - 1}
                              onPress={() => moveFavoriteBoard(selectedEditBoard, 'right')}
                            />
                            <EditActionBtn
                              icon="trash-outline"
                              label="移除"
                              danger
                              onPress={() => handleRemoveBoard(selectedEditBoard)}
                            />
                          </View>
                        </>
                      ) : (
                        <View style={styles.editTipRow}>
                          <Ionicons
                            name="information-circle-outline"
                            size={15}
                            color={palette.textSecondary}
                          />
                          <Text style={[styles.editTipText, { color: palette.textSecondary }]}>
                            点角标「−」移除版面 · 点图标选中后可调顺序
                          </Text>
                        </View>
                      )}
                    </View>
                  ) : null}

                  {favoriteBoards.length === 0 ? (
                    <View
                      style={[
                        styles.emptyFavCard,
                        { backgroundColor: palette.card, borderColor: palette.border },
                      ]}
                    >
                      <Ionicons name="star-outline" size={32} color={palette.gold} />
                      <Text style={[styles.emptyTitle, { color: palette.text }]}>
                        还没有收藏版面
                      </Text>
                      <Text style={[styles.emptyHint, { color: palette.textMuted }]}>
                        可从左侧分类挑选常去的版块，或点击下方按钮快速添加
                      </Text>
                      <View style={styles.emptyBtnRow}>
                        <Pressable
                          onPress={() => setAddModalVisible(true)}
                          style={[styles.primaryMiniBtn, { backgroundColor: palette.accent }]}
                        >
                          <Ionicons name="add" size={16} color={palette.accentText} />
                          <Text style={[styles.primaryMiniText, { color: palette.accentText }]}>
                            添加版面
                          </Text>
                        </Pressable>
                        {session ? (
                          <Pressable
                            onPress={() => refreshFavoriteBoards().catch(() => undefined)}
                            style={[
                              styles.outlineMiniBtn,
                              { borderColor: palette.border, backgroundColor: palette.surface },
                            ]}
                          >
                            <Text
                              {...ANDROID_SAFE_TEXT_PROPS}
                              style={{ fontSize: 12.5, fontWeight: '700', color: palette.text }}
                            >
                              重新同步
                            </Text>
                          </Pressable>
                        ) : null}
                      </View>
                    </View>
                  ) : (
                    <View style={styles.iconGrid}>
                      {favoriteBoards.map((b, idx) => {
                        const key = getBoardKey(b);
                        return (
                          <BoardIconTile
                            key={`fav_${key}_${idx}`}
                            board={b}
                            editing={editingFavorites}
                            selected={editingFavorites && selectedEditKey === key}
                            busy={busyKey === key}
                            onPress={() => {
                              if (editingFavorites) {
                                setSelectedEditKey((prev) => (prev === key ? null : key));
                              } else {
                                openBoard(b);
                              }
                            }}
                            onLongPress={() => {
                              setEditingFavorites(true);
                              setSelectedEditKey(key);
                            }}
                            onRemove={() => handleRemoveBoard(b)}
                          />
                        );
                      })}

                      {editingFavorites ? (
                        <View style={styles.tileSlot}>
                          <Pressable
                            onPress={() => setAddModalVisible(true)}
                            style={({ pressed }) => [
                              styles.tileCard,
                              styles.addTileCard,
                              {
                                borderColor: palette.glassBorder,
                                backgroundColor: palette.card,
                                opacity: pressed ? 0.68 : 1,
                              },
                            ]}
                          >
                            <View
                              style={[
                                styles.addTileIconBox,
                                {
                                  borderColor: palette.border,
                                  backgroundColor: palette.surfaceAlt,
                                },
                              ]}
                            >
                              <Ionicons name="add" size={22} color={palette.textSecondary} />
                            </View>
                            <Text
                              {...ANDROID_SAFE_TEXT_PROPS}
                              style={[styles.tileName, { color: palette.textSecondary }]}
                              numberOfLines={2}
                            >
                              添加版面
                            </Text>
                          </Pressable>
                        </View>
                      ) : null}
                    </View>
                  )}

                  {!editingFavorites && favoriteBoards.length > 0 ? (
                    <Text style={[styles.gestureHint, { color: palette.textMuted }]}>
                      长按任意版面图标即可快速编辑与排序
                    </Text>
                  ) : null}
                </View>

                {!session ? (
                  <Pressable
                    onPress={() => router.push('/login')}
                    style={({ pressed }) => [
                      styles.loginBanner,
                      {
                        backgroundColor: pressed ? palette.surfaceAlt : palette.card,
                        borderColor: palette.border,
                      },
                    ]}
                  >
                    <View
                      style={[styles.loginIconBox, { backgroundColor: palette.accentSoft }]}
                    >
                      <Ionicons name="cloud-done-outline" size={16} color={palette.accent} />
                    </View>
                    <Text style={[styles.loginBannerText, { color: palette.textSecondary }]}>
                      登录 NGA 账号，云端同步收藏版面
                    </Text>
                    <Ionicons name="chevron-forward" size={16} color={palette.textMuted} />
                  </Pressable>
                ) : null}
              </>
            ) : activeCategory ? (
              <View style={styles.catContent}>
                <View
                  style={[
                    styles.catHeroRow,
                    styles.paneHeaderGlass,
                    { backgroundColor: palette.glassBg, borderColor: palette.glassBorder },
                  ]}
                >
                  <Text
                    {...ANDROID_SAFE_TEXT_PROPS}
                    style={[styles.catHeroTitle, { color: palette.text }]}
                  >
                    {activeCategory.name}
                  </Text>
                  <Text
                    {...ANDROID_SAFE_TEXT_PROPS}
                    style={[styles.catHeroCount, { color: palette.textMuted }]}
                  >
                    {activeCategoryCount} 个版面
                  </Text>
                </View>

                {activeCategory.groups.map((grp) => (
                  <View key={grp.id} style={styles.groupBlock}>
                    <View style={styles.groupHeader}>
                      <View
                        style={[styles.groupBar, { backgroundColor: palette.accent }]}
                      />
                      <Text {...ANDROID_SAFE_TEXT_PROPS} style={[styles.groupTitle, { color: palette.textSecondary }]}>
                        {grp.name}
                      </Text>
                    </View>
                    <View style={styles.listStack}>
                      {grp.forums.map((f, idx) => (
                        <BoardListRow
                          key={`f_${grp.id}_${getBoardKey(f)}_${idx}`}
                          board={f}
                          pinned={isBoardPinned(f.fid, f.stid)}
                          busy={busyKey === getBoardKey(f)}
                          onPress={() => openBoard(f)}
                          onTogglePin={() => handleToggleBoard(f)}
                        />
                      ))}
                    </View>
                  </View>
                ))}
              </View>
            ) : null}
          </ScrollView>
          </Animated.View>
        </View>
      )}

      <AddBoardModal
        visible={addModalVisible}
        categories={categories}
        onClose={() => setAddModalVisible(false)}
      />
    </View>
  );
}

function BoardIconTile({
  board,
  editing = false,
  selected = false,
  busy = false,
  onPress,
  onLongPress,
  onRemove,
}: {
  board: BoardEntry;
  editing?: boolean;
  selected?: boolean;
  busy?: boolean;
  onPress: () => void;
  onLongPress?: () => void;
  onRemove?: () => void;
}) {
  const { palette } = useApp();
  return (
    <View style={styles.tileSlot}>
      <Pressable
        onPress={onPress}
        onLongPress={onLongPress}
        delayLongPress={280}
        style={({ pressed }) => [
          styles.tileCard,
          getCardShadow(palette, 'sm'),
          {
            backgroundColor: selected
              ? palette.accentSoft
              : pressed
                ? palette.surfaceAlt
                : palette.card,
            borderColor: selected ? palette.accent : palette.glassBorder,
            borderWidth: selected ? 1.8 : 1,
            opacity: pressed ? 0.82 : 1,
          },
        ]}
      >
        {/* Subtle Liquid Glass top sheen inside the unified card */}
        <View
          pointerEvents="none"
          style={[styles.tileCardSheen, { backgroundColor: palette.glassSheen }]}
        />
        <BoardIcon
          fid={board.fid}
          stid={board.stid}
          icon={board.icon}
          size={40}
          borderRadius={11}
          variant="bare"
        />
        <Text
          {...ANDROID_SAFE_TEXT_PROPS}
          style={[
            styles.tileName,
            {
              color: selected ? palette.accent : palette.text,
              fontWeight: selected ? '700' : '400',
            },
          ]}
          numberOfLines={2}
        >
          {board.name}
        </Text>
      </Pressable>

      {editing && onRemove ? (
        <Pressable
          onPress={(e) => {
            e.stopPropagation();
            onRemove();
          }}
          disabled={busy}
          hitSlop={6}
          style={[
            styles.removeBadge,
            {
              backgroundColor: palette.danger,
              borderColor: palette.surface,
            },
          ]}
        >
          {busy ? (
            <ActivityIndicator size={9} color="#FFFFFF" />
          ) : (
            <Ionicons name="remove" size={12} color="#FFFFFF" />
          )}
        </Pressable>
      ) : null}
    </View>
  );
}

function BoardListRow({
  board,
  pinned,
  busy = false,
  onPress,
  onTogglePin,
}: {
  board: BoardEntry;
  pinned: boolean;
  busy?: boolean;
  onPress: () => void;
  onTogglePin: () => void;
}) {
  const { palette } = useApp();
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onTogglePin}
      style={({ pressed }) => [
        styles.boardRow,
        getCardShadow(palette, 'sm'),
        {
          backgroundColor: pressed ? palette.surfaceAlt : palette.card,
          borderColor: palette.border,
        },
      ]}
    >
      <BoardIcon
        fid={board.fid}
        stid={board.stid}
        icon={board.icon}
        size={40}
        borderRadius={11}
        variant="tile"
        tilePadding={3}
      />
      <View style={styles.boardRowText}>
        <Text
          {...ANDROID_SAFE_TEXT_PROPS}
          style={[styles.boardRowName, { color: palette.text }]}
          numberOfLines={1}
        >
          {board.name}
        </Text>
        <Text
          {...ANDROID_SAFE_TEXT_PROPS}
          style={[styles.boardRowInfo, { color: palette.textMuted }]}
          numberOfLines={1}
        >
          {board.info || (board.stid ? `合集 ${board.stid}` : `FID ${board.fid}`)}
        </Text>
      </View>
      <Pressable
        onPress={(e) => {
          e.stopPropagation();
          onTogglePin();
        }}
        disabled={busy}
        hitSlop={6}
        style={[
          styles.favPill,
          pinned
            ? { backgroundColor: palette.goldSoft, borderColor: palette.goldSoft }
            : { backgroundColor: palette.surfaceAlt, borderColor: palette.border },
        ]}
      >
        {busy ? (
          <ActivityIndicator size="small" color={pinned ? palette.gold : palette.textSecondary} />
        ) : (
          <>
            <Ionicons
              name={pinned ? 'star' : 'add'}
              size={12}
              color={pinned ? palette.gold : palette.textSecondary}
            />
            <Text
              style={[
                styles.favPillText,
                { color: pinned ? palette.gold : palette.textSecondary },
              ]}
            >
              {pinned ? '已藏' : '收藏'}
            </Text>
          </>
        )}
      </Pressable>
    </Pressable>
  );
}

function EditActionBtn({
  icon,
  label,
  disabled = false,
  danger = false,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  disabled?: boolean;
  danger?: boolean;
  onPress: () => void;
}) {
  const { palette } = useApp();
  const fg = danger ? palette.danger : palette.text;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.editActionBtn,
        {
          backgroundColor: danger
            ? palette.dangerSoft
            : pressed
              ? palette.border
              : palette.card,
          borderColor: danger ? palette.dangerSoft : palette.border,
          opacity: disabled ? 0.38 : 1,
        },
      ]}
    >
      <Ionicons name={icon} size={13} color={fg} />
      <Text style={[styles.editActionLabel, { color: fg }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 9,
  },
  avatarBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  avatarImg: {
    width: 36,
    height: 36,
    borderRadius: 18,
  },
  searchPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    paddingLeft: 12,
    paddingRight: 5,
    gap: 7,
  },
  searchInput: {
    flex: 1,
    fontSize: 13.5,
    paddingVertical: 0,
  },
  goBtn: {
    borderRadius: 14,
    paddingHorizontal: 12,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  goBtnText: {
    fontSize: 12,
    fontWeight: '700',
  },
  splitBody: {
    flex: 1,
    flexDirection: 'row',
  },
  leftRailWrap: {
    width: 84,
    borderRightWidth: StyleSheet.hairlineWidth,
  },
  leftRailContent: {
    paddingBottom: 94,
    position: 'relative',
  },
  railSlidingHighlight: {
    position: 'absolute',
    left: 0,
    right: 0,
    justifyContent: 'center',
    zIndex: 0,
  },
  railItem: {
    minHeight: 54,
    paddingHorizontal: 4,
    paddingVertical: 11,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    gap: 4,
  },
  railFavItem: {
    paddingVertical: 14,
  },
  railIndicator: {
    position: 'absolute',
    left: 0,
    width: 3.5,
    height: 24,
    borderTopRightRadius: 3,
    borderBottomRightRadius: 3,
  },
  railBadgeCircle: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  railPawImg: {
    width: 22,
    height: 22,
  },
  railText: {
    width: '100%',
    fontSize: 12,
    lineHeight: 16,
    textAlign: 'center',
  },
  rightPane: {
    flex: 1,
  },
  rightPaneContent: {
    paddingHorizontal: 8,
    paddingTop: 12,
    paddingBottom: 94,
    gap: 12,
  },
  paneSection: {
    gap: 8,
  },
  paneHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
  },
  paneHeaderGlass: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 13,
    borderWidth: StyleSheet.hairlineWidth,
    marginHorizontal: 3,
  },
  paneTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  sectionTitle: {
    fontSize: 15.5,
    fontWeight: '800',
    letterSpacing: 0.1,
  },
  tinyLink: {
    fontSize: 11.5,
    fontWeight: '500',
  },
  headerActionMuted: {
    fontSize: 12.5,
    fontWeight: '500',
  },
  statusTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 10,
  },
  statusDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
  },
  statusTagText: {
    fontSize: 10,
    fontWeight: '700',
  },
  editBtn: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
  },
  editBtnText: {
    fontSize: 12.5,
    fontWeight: '700',
  },
  editBar: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 9,
    gap: 8,
    marginHorizontal: 2,
  },
  editTipRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  editTipText: {
    fontSize: 11.5,
    fontWeight: '500',
  },
  editSelectedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  editSelectedName: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '700',
  },
  editSelectedPos: {
    fontSize: 11,
    fontWeight: '500',
  },
  editActionRow: {
    flexDirection: 'row',
    gap: 6,
  },
  editActionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
  },
  editActionLabel: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  iconGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  tileSlot: {
    width: '25%',
    padding: 3.5,
    position: 'relative',
  },
  tileCard: {
    width: '100%',
    minHeight: 88,
    borderRadius: 15,
    paddingTop: 8,
    paddingBottom: 6,
    paddingHorizontal: 3,
    alignItems: 'center',
    justifyContent: 'flex-start',
    overflow: 'hidden',
    position: 'relative',
  },
  tileCardSheen: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: '38%',
  },
  addTileCard: {
    borderStyle: 'dashed',
    borderWidth: 1.4,
    justifyContent: 'center',
  },
  addTileIconBox: {
    width: 40,
    height: 40,
    borderRadius: 11,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  removeBadge: {
    position: 'absolute',
    top: 0,
    right: 0,
    width: 19,
    height: 19,
    borderRadius: 9.5,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 5,
  },
  tileName: {
    width: '100%',
    marginTop: 5,
    paddingHorizontal: 1,
    fontSize: 10.5,
    lineHeight: 14,
    textAlign: 'center',
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    marginTop: 4,
    marginHorizontal: 4,
  },
  gestureHint: {
    fontSize: 11,
    textAlign: 'center',
    marginTop: 2,
  },
  emptyFavCard: {
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: 24,
    paddingHorizontal: 16,
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 2,
  },
  emptyBtnRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 6,
  },
  primaryMiniBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 18,
  },
  primaryMiniText: {
    fontSize: 12.5,
    fontWeight: '700',
  },
  outlineMiniBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 18,
    borderWidth: 1,
  },
  loginBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 9,
    marginHorizontal: 2,
    marginTop: 4,
  },
  loginIconBox: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loginBannerText: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '500',
  },
  catContent: {
    gap: 14,
    paddingHorizontal: 2,
  },
  catHeroRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
  },
  catHeroTitle: {
    fontSize: 17,
    fontWeight: '800',
  },
  catHeroCount: {
    fontSize: 11.5,
  },
  groupBlock: {
    gap: 8,
  },
  groupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 2,
  },
  groupBar: {
    width: 3,
    height: 13,
    borderRadius: 1.5,
  },
  groupTitle: {
    fontSize: 12.5,
    fontWeight: '700',
  },
  listStack: {
    gap: 7,
  },
  boardRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 11,
    paddingVertical: 9.5,
    gap: 10,
  },
  boardRowText: {
    flex: 1,
    gap: 2,
  },
  boardRowName: {
    fontSize: 13.5,
    fontWeight: '700',
  },
  boardRowInfo: {
    fontSize: 11,
  },
  favPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2.5,
    paddingHorizontal: 9,
    height: 26,
    minWidth: 52,
    borderRadius: 13,
    borderWidth: StyleSheet.hairlineWidth,
  },
  favPillText: {
    fontSize: 11,
    fontWeight: '700',
  },
  searchScroll: {
    flex: 1,
  },
  searchScrollContent: {
    padding: 12,
    paddingBottom: 94,
    gap: 12,
  },
  directRowWrap: {
    gap: 8,
  },
  directCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 13,
    paddingVertical: 11,
    borderRadius: 12,
    borderWidth: 1,
  },
  directText: {
    flex: 1,
    fontSize: 13.5,
    fontWeight: '700',
  },
  searchSectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
  },
  syncChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
    borderWidth: 1,
  },
  emptyBlock: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 52,
    paddingHorizontal: 24,
    gap: 8,
  },
  emptyTitle: {
    fontSize: 14.5,
    fontWeight: '700',
  },
  emptyHint: {
    fontSize: 12.5,
    lineHeight: 18,
    textAlign: 'center',
  },
  headerCheckInBtn: {
    height: 34,
    paddingHorizontal: 11,
    borderRadius: 17,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerCheckInText: {
    fontSize: 12,
    fontWeight: '800',
  },
});
