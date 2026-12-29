import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useMemo, useState } from 'react';
import {
  BackHandler,
  FlatList,
  Keyboard,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BoardIcon } from '@/components/BoardIcon';
import { getCardShadow } from '@/constants/ngaTheme';
import { ANDROID_SAFE_TEXT_PROPS } from '@/constants/textSafety';
import { useApp } from '@/context/AppContext';
import { formatNgaTime } from '@/services/ngaJson';
import { ngaAlert } from '@/services/ngaDialog';

export default function HistoryScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { history, removeHistory, clearAllHistory, palette } = useApp();
  const [filter, setFilter] = useState('');
  const listBottomPad = 96 + Math.max(0, insets.bottom);

  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        if (filter.length > 0) {
          setFilter('');
          Keyboard.dismiss();
          return true;
        }
        return false;
      });
      return () => sub.remove();
    }, [filter])
  );

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return history;
    return history.filter(
      (h) =>
        (h.subject || '').toLowerCase().includes(q) ||
        (h.author || '').toLowerCase().includes(q) ||
        (h.forumName || '').toLowerCase().includes(q) ||
        String(h.tid ?? '').includes(q)
    );
  }, [history, filter]);

  const confirmClear = () => {
    if (history.length === 0) return;
    ngaAlert('清空历史浏览', '确定要删除所有本地浏览记录吗？此操作无法撤销。', [
      { text: '取消', style: 'cancel' },
      {
        text: '清空',
        style: 'destructive',
        onPress: () => clearAllHistory(),
      },
    ]);
  };

  return (
    <View style={[styles.container, { backgroundColor: palette.background }]}>
      <View
        style={[
          styles.toolbar,
          { backgroundColor: palette.surface, borderBottomColor: palette.border },
        ]}
      >
        <View
          style={[
            styles.searchBox,
            { backgroundColor: palette.glassBg, borderColor: palette.glassBorder },
          ]}
        >
          <Ionicons name="search-outline" size={16} color={palette.textMuted} />
          <TextInput
            value={filter}
            onChangeText={setFilter}
            placeholder="筛选浏览记录（标题 / 作者 / 版面）"
            placeholderTextColor={palette.textMuted}
            style={[styles.searchInput, { color: palette.text }]}
          />
          {filter ? (
            <Pressable onPress={() => setFilter('')} hitSlop={8}>
              <Ionicons name="close-circle" size={16} color={palette.textMuted} />
            </Pressable>
          ) : null}
        </View>

        <Pressable
          onPress={confirmClear}
          disabled={history.length === 0}
          style={[
            styles.clearBtn,
            {
              borderColor: palette.border,
              opacity: history.length === 0 ? 0.45 : 1,
            },
          ]}
        >
          <Ionicons name="trash-outline" size={16} color={palette.danger} />
          <Text style={[styles.clearText, { color: palette.danger }]}>清空</Text>
        </Pressable>
      </View>

      <FlatList
        data={filtered}
        keyExtractor={(item) => String(item.tid)}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={[
          filtered.length === 0 ? styles.emptyContainer : styles.listContent,
          { paddingBottom: listBottomPad },
        ]}
        renderItem={({ item }) => (
          <Pressable
            onPress={() =>
              router.push({
                pathname: '/thread/[tid]',
                params: {
                  tid: String(item.tid),
                  page: String(item.lastReadPage || 1),
                  subject: item.subject,
                },
              })
            }
            style={({ pressed }) => [
              styles.card,
              getCardShadow(palette, 'sm'),
              {
                backgroundColor: pressed ? palette.surfaceAlt : palette.card,
                borderColor: palette.border,
              },
            ]}
          >
            <View style={styles.cardTop}>
              <View style={[styles.boardTag, { backgroundColor: palette.surfaceAlt }]}>
                <BoardIcon fid={item.fid} size={17} borderRadius={5} />
                <Text {...ANDROID_SAFE_TEXT_PROPS} style={[styles.boardTagText, { color: palette.textSecondary }]}>
                  {item.forumName || `版面 ${item.fid}`}
                </Text>
              </View>
              <Text style={[styles.timeText, { color: palette.textMuted }]}>
                {formatNgaTime(Math.floor(item.visitedAt / 1000))}
              </Text>
            </View>

            <Text {...ANDROID_SAFE_TEXT_PROPS} style={[styles.subject, { color: palette.text }]} numberOfLines={2}>
              {item.subject}
            </Text>

            <View style={styles.cardBottom}>
              <Text style={[styles.meta, { color: palette.textMuted }]}>
                {item.author} · {item.replies} 回复 · 上次看到第 {item.lastReadPage || 1} 页
              </Text>
              <Pressable
                onPress={(e) => {
                  e.stopPropagation();
                  removeHistory(item.tid);
                }}
                hitSlop={8}
              >
                <Ionicons name="close-outline" size={18} color={palette.textMuted} />
              </Pressable>
            </View>
          </Pressable>
        )}
        ListEmptyComponent={
          <View style={styles.emptyBox}>
            <Ionicons name="time-outline" size={44} color={palette.textMuted} />
            <Text style={[styles.emptyTitle, { color: palette.textSecondary }]}>
              {filter ? '没有匹配的浏览记录' : '暂无历史浏览记录'}
            </Text>
            <Text style={[styles.emptyDesc, { color: palette.textMuted }]}>
              阅读帖子时会自动记录在本地，方便随时续读上次看到的页码。
            </Text>
          </View>
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  searchBox: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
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
  clearBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderRadius: 18,
    paddingHorizontal: 11,
    height: 36,
  },
  clearText: {
    fontSize: 12.5,
    fontWeight: '700',
  },
  listContent: {
    paddingVertical: 8,
    paddingBottom: 94,
  },
  emptyContainer: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingBottom: 80,
  },
  card: {
    marginHorizontal: 12,
    marginVertical: 5,
    borderRadius: 18,
    borderWidth: 1,
    padding: 14,
    gap: 8,
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  boardTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingLeft: 3,
    paddingRight: 8,
    paddingVertical: 2.5,
    borderRadius: 8,
  },
  boardTagText: {
    fontSize: 11,
    fontWeight: '500',
    paddingRight: 2,
  },
  timeText: {
    fontSize: 11,
  },
  subject: {
    fontSize: 15,
    fontWeight: '500',
    lineHeight: 22,
  },
  cardBottom: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  meta: {
    flex: 1,
    fontSize: 12,
  },
  emptyBox: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
    gap: 10,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  emptyDesc: {
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 20,
  },
});
