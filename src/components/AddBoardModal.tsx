import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { getBoardKey, type BoardCategory, type BoardEntry } from '@/constants/boards';
import { ANDROID_SAFE_TEXT_PROPS } from '@/constants/textSafety';
import { useApp } from '@/context/AppContext';
import { ngaApi } from '@/services/ngaApi';
import { BoardIcon } from './BoardIcon';

interface AddBoardModalProps {
  visible: boolean;
  categories: BoardCategory[];
  onClose: () => void;
}

export function AddBoardModal({ visible, categories, onClose }: AddBoardModalProps) {
  const { palette, session, isBoardPinned, togglePinBoard } = useApp();
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState('');
  const [remoteResults, setRemoteResults] = useState<BoardEntry[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [inlineNotice, setInlineNotice] = useState<string | null>(null);

  const reqIdRef = useRef(0);
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      reqIdRef.current += 1;
    };
  }, []);

  useEffect(() => {
    if (!visible) {
      reqIdRef.current += 1;
      setSearching(false);
      setInlineNotice(null);
    }
  }, [visible]);

  const allBoards = useMemo(() => {
    const seen = new Set<string>();
    const list: BoardEntry[] = [];
    for (const cat of categories) {
      for (const grp of cat.groups) {
        for (const f of grp.forums) {
          const key = getBoardKey(f);
          if (seen.has(key)) continue;
          seen.add(key);
          list.push(f);
        }
      }
    }
    return list;
  }, [categories]);

  const localResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allBoards.slice(0, 60);
    return allBoards
      .filter(
        (b) =>
          b.name.toLowerCase().includes(q) ||
          (b.info && b.info.toLowerCase().includes(q)) ||
          b.fid === q ||
          (b.stid && b.stid === q)
      )
      .slice(0, 60);
  }, [allBoards, query]);

  const displayed = useMemo(() => {
    const src = remoteResults ?? localResults;
    const seen = new Set<string>();
    const out: BoardEntry[] = [];
    for (const item of src) {
      const key = getBoardKey(item);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(item);
    }
    return out;
  }, [remoteResults, localResults]);

  const trimmed = query.trim();
  const isDirectFid = /^-?\d{1,9}$/.test(trimmed) && trimmed !== '0';
  const hasExactFid = isDirectFid && displayed.some((b) => b.fid === trimmed && !b.stid);
  const directFidPinned = isDirectFid ? isBoardPinned(trimmed) : false;
  const directFidBoard = useMemo(
    () => (isDirectFid ? { fid: trimmed, name: `版面 ${trimmed}` } : null),
    [isDirectFid, trimmed]
  );
  const directFidBusy = Boolean(directFidBoard && busyKey === getBoardKey(directFidBoard));

  const handleRemoteSearch = async () => {
    if (searching) return;
    if (!trimmed) {
      reqIdRef.current += 1;
      setRemoteResults(null);
      setInlineNotice(null);
      return;
    }
    const reqId = ++reqIdRef.current;
    setSearching(true);
    setInlineNotice(null);
    try {
      const res = await ngaApi.searchBoards(trimmed, 1, session);
      if (!mountedRef.current || !visibleRef.current || reqId !== reqIdRef.current) return;
      setRemoteResults(res);
    } catch (err) {
      if (!mountedRef.current || !visibleRef.current || reqId !== reqIdRef.current) return;
      setInlineNotice(err instanceof Error ? err.message : '搜索版面失败，请稍后重试');
    } finally {
      if (mountedRef.current && reqId === reqIdRef.current) {
        setSearching(false);
      }
    }
  };

  const handleToggle = async (board: BoardEntry) => {
    const key = getBoardKey(board);
    if (busyKey === key) return;
    setBusyKey(key);
    setInlineNotice(null);
    try {
      await togglePinBoard(board);
    } catch (err) {
      if (mountedRef.current && visibleRef.current) {
        setInlineNotice(err instanceof Error ? err.message : '更新收藏版面失败');
      }
    } finally {
      if (mountedRef.current) {
        setBusyKey(null);
      }
    }
  };

  const handleClose = () => {
    reqIdRef.current += 1;
    setQuery('');
    setRemoteResults(null);
    setSearching(false);
    setInlineNotice(null);
    onClose();
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={handleClose}
    >
      <KeyboardAvoidingView
        style={styles.backdrop}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <Pressable style={styles.backdropTouch} onPress={handleClose} />
        <View
          style={[
            styles.sheet,
            { backgroundColor: palette.surface, borderColor: palette.border },
          ]}
        >
          <View style={[styles.handle, { backgroundColor: palette.border }]} />

          <View style={styles.header}>
            <View>
              <Text style={[styles.title, { color: palette.text }]}>添加收藏版面</Text>
              <Text style={[styles.subtitle, { color: palette.textMuted }]}>
                {session ? '添加后将自动同步至 NGA 账号' : '未登录状态将暂存于本地'}
              </Text>
            </View>
            <Pressable
              onPress={handleClose}
              style={[styles.closeBtn, { backgroundColor: palette.surfaceAlt }]}
              hitSlop={8}
            >
              <Ionicons name="close" size={18} color={palette.textSecondary} />
            </Pressable>
          </View>

          <View
            style={[
              styles.searchRow,
              { backgroundColor: palette.background, borderColor: palette.border },
            ]}
          >
            <Ionicons name="search-outline" size={16} color={palette.textMuted} />
            <TextInput
              value={query}
              onChangeText={(t) => {
                reqIdRef.current += 1;
                setQuery(t);
                setRemoteResults(null);
                setSearching(false);
                setInlineNotice(null);
              }}
              onSubmitEditing={handleRemoteSearch}
              placeholder="输入版面名称、简介或 FID（如 854 / -7）"
              placeholderTextColor={palette.textMuted}
              style={[styles.searchInput, { color: palette.text }]}
              returnKeyType="search"
            />
            {query ? (
              <Pressable
                onPress={() => {
                  reqIdRef.current += 1;
                  setQuery('');
                  setRemoteResults(null);
                  setSearching(false);
                  setInlineNotice(null);
                }}
                hitSlop={8}
              >
                <Ionicons name="close-circle" size={16} color={palette.textMuted} />
              </Pressable>
            ) : null}
            {trimmed ? (
              <Pressable
                disabled={searching}
                onPress={handleRemoteSearch}
                style={[
                  styles.remoteBtn,
                  { backgroundColor: palette.accent, opacity: searching ? 0.65 : 1 },
                ]}
              >
                {searching ? (
                  <ActivityIndicator size="small" color={palette.accentText} />
                ) : (
                  <Text style={[styles.remoteBtnText, { color: palette.accentText }]}>联网搜</Text>
                )}
              </Pressable>
            ) : null}
          </View>

          {inlineNotice ? (
            <View
              style={[
                styles.noticeBar,
                { backgroundColor: palette.dangerSoft, borderColor: palette.danger },
              ]}
            >
              <Ionicons name="alert-circle-outline" size={16} color={palette.danger} />
              <Text
                {...ANDROID_SAFE_TEXT_PROPS}
                style={[styles.noticeText, { color: palette.danger }]}
                numberOfLines={3}
              >
                {inlineNotice}
              </Text>
              <Pressable onPress={() => setInlineNotice(null)} hitSlop={8}>
                <Ionicons name="close" size={15} color={palette.danger} />
              </Pressable>
            </View>
          ) : null}

          {isDirectFid && !hasExactFid && directFidBoard ? (
            <Pressable
              disabled={directFidBusy}
              onPress={() => handleToggle(directFidBoard)}
              style={[
                styles.directRow,
                {
                  backgroundColor: directFidPinned ? palette.goldSoft : palette.accentSoft,
                  borderColor: directFidPinned ? palette.gold : palette.accent,
                  opacity: directFidBusy ? 0.65 : 1,
                },
              ]}
            >
              <BoardIcon fid={trimmed} size={34} borderRadius={10} variant="tile" tilePadding={3} />
              <View style={styles.rowText}>
                <Text
                  {...ANDROID_SAFE_TEXT_PROPS}
                  style={[
                    styles.rowName,
                    { color: directFidPinned ? palette.gold : palette.accent },
                  ]}
                >
                  {directFidPinned
                    ? `已收藏版面 FID: ${trimmed}`
                    : `直接收藏版面 FID: ${trimmed}`}
                </Text>
                <Text
                  {...ANDROID_SAFE_TEXT_PROPS}
                  style={[styles.rowInfo, { color: palette.textSecondary }]}
                >
                  {directFidPinned
                    ? '点击可取消收藏该版面'
                    : '适用于未收录在导航里的子版面或隐藏版面'}
                </Text>
              </View>
              {directFidBusy ? (
                <ActivityIndicator
                  size="small"
                  color={directFidPinned ? palette.gold : palette.accent}
                />
              ) : (
                <Ionicons
                  name={directFidPinned ? 'checkmark-circle' : 'add-circle'}
                  size={22}
                  color={directFidPinned ? palette.gold : palette.accent}
                />
              )}
            </Pressable>
          ) : null}

          <FlatList
            data={displayed}
            keyExtractor={(item) => getBoardKey(item)}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            contentContainerStyle={[
              styles.listContent,
              { paddingBottom: 28 + Math.max(0, insets.bottom) },
            ]}
            renderItem={({ item }) => {
              const key = getBoardKey(item);
              const pinned = isBoardPinned(item.fid, item.stid);
              const isBusy = busyKey === key;
              return (
                <View
                  style={[
                    styles.row,
                    { backgroundColor: palette.card, borderColor: palette.divider },
                  ]}
                >
                  <BoardIcon
                    fid={item.fid}
                    stid={item.stid}
                    icon={item.icon}
                    size={38}
                    borderRadius={10}
                    variant="tile"
                    tilePadding={3}
                  />
                  <View style={styles.rowText}>
                    <Text {...ANDROID_SAFE_TEXT_PROPS} style={[styles.rowName, { color: palette.text }]} numberOfLines={1}>
                      {item.name}
                    </Text>
                    <Text {...ANDROID_SAFE_TEXT_PROPS} style={[styles.rowInfo, { color: palette.textMuted }]} numberOfLines={1}>
                      {item.info || (item.stid ? `合集 ${item.stid}` : `FID ${item.fid}`)}
                    </Text>
                  </View>
                  <Pressable
                    disabled={isBusy}
                    onPress={() => handleToggle(item)}
                    style={[
                      styles.addPill,
                      {
                        backgroundColor: pinned ? palette.goldSoft : palette.accent,
                        borderColor: pinned ? palette.gold : palette.accent,
                      },
                    ]}
                  >
                    {isBusy ? (
                      <ActivityIndicator
                        size="small"
                        color={pinned ? palette.gold : palette.accentText}
                      />
                    ) : (
                      <>
                        <Ionicons
                          name={pinned ? 'checkmark' : 'add'}
                          size={14}
                          color={pinned ? palette.gold : palette.accentText}
                        />
                        <Text
                          style={[
                            styles.addPillText,
                            { color: pinned ? palette.gold : palette.accentText },
                          ]}
                        >
                          {pinned ? '已收藏' : '添加'}
                        </Text>
                      </>
                    )}
                  </Pressable>
                </View>
              );
            }}
            ListEmptyComponent={
              <View style={styles.emptyBox}>
                <Ionicons name="search-outline" size={32} color={palette.textMuted} />
                <Text style={[styles.emptyText, { color: palette.textMuted }]}>
                  本地未找到匹配版面，可点右上「联网搜」向 NGA 检索
                </Text>
              </View>
            }
          />
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(18, 12, 6, 0.45)',
    justifyContent: 'flex-end',
  },
  backdropTouch: {
    flex: 1,
  },
  sheet: {
    height: '78%',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 16,
    paddingTop: 10,
    gap: 12,
  },
  handle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: {
    fontSize: 17,
    fontWeight: '700',
  },
  subtitle: {
    fontSize: 11.5,
    marginTop: 2,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 19,
    borderWidth: 1,
    paddingLeft: 12,
    paddingRight: 5,
    height: 38,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 13.5,
    paddingVertical: 0,
  },
  remoteBtn: {
    borderRadius: 14,
    paddingHorizontal: 11,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 54,
  },
  remoteBtnText: {
    fontSize: 12,
    fontWeight: '700',
  },
  directRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 12,
    borderWidth: 1,
    gap: 10,
  },
  noticeBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
  },
  noticeText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '600',
  },
  listContent: {
    paddingBottom: 28,
    gap: 7,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 11,
    paddingVertical: 9,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 10,
  },
  rowText: {
    flex: 1,
    gap: 2,
  },
  rowName: {
    fontSize: 14,
    fontWeight: '700',
  },
  rowInfo: {
    fontSize: 11.5,
  },
  addPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    paddingHorizontal: 10,
    height: 28,
    minWidth: 64,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
  },
  addPillText: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  emptyBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 48,
    gap: 10,
  },
  emptyText: {
    fontSize: 13,
    textAlign: 'center',
  },
});
