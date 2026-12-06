import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useApp } from '../context/AppContext';
import { bbCodeToPlainPreview } from '../services/bbcodeParser';
import { formatNgaTime } from '../services/ngaJson';
import type { NgaThreadItem } from '../types/nga';

interface ThreadRowProps {
  item: NgaThreadItem;
  onPress: () => void;
  onRemove?: () => void;
  removeLabel?: string;
  showBoardBadge?: boolean;
}

export function ThreadRow({
  item,
  onPress,
  onRemove,
  removeLabel = '移除',
}: ThreadRowProps) {
  const { palette } = useApp();

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        {
          backgroundColor: pressed ? palette.surfaceAlt : palette.card,
          borderColor: palette.border,
        },
      ]}
    >
      <View style={styles.titleLine}>
        <Text
          style={[
            styles.subject,
            {
              color: item.titleColor || palette.text,
              fontWeight: item.titleBold ? '800' : '600',
              fontStyle: item.titleItalic ? 'italic' : 'normal',
              textDecorationLine: item.titleStrike ? 'line-through' : 'none',
            },
          ]}
          numberOfLines={2}
        >
          {item.isTopped ? '[置顶] ' : ''}
          {item.isDigest ? '[精华] ' : ''}
          {item.isCollection ? '[合集] ' : ''}
          {item.subject}
        </Text>
      </View>

      {item.replySnippet?.content ? (
        <View
          style={[
            styles.snippetBox,
            { backgroundColor: palette.quoteBg, borderLeftColor: palette.accent },
          ]}
        >
          <Text style={[styles.snippetText, { color: palette.textSecondary }]} numberOfLines={2}>
            我的回复: {bbCodeToPlainPreview(item.replySnippet.content, 100)}
          </Text>
        </View>
      ) : null}

      <View style={styles.metaRow}>
        <View style={styles.metaLeft}>
          <Ionicons name="person-outline" size={13} color={palette.textMuted} />
          <Text style={[styles.metaText, { color: palette.textMuted }]} numberOfLines={1}>
            {item.author}
          </Text>
          <Text style={[styles.dot, { color: palette.textMuted }]}>·</Text>
          <Text style={[styles.metaText, { color: palette.textMuted }]}>
            {formatNgaTime(item.lastpost || item.postdate)}
          </Text>
        </View>

        <View style={styles.metaRight}>
          {item.isLocked ? (
            <Ionicons name="lock-closed" size={13} color={palette.textMuted} />
          ) : null}
          <View style={[styles.replyBadge, { backgroundColor: palette.surfaceAlt }]}>
            <Ionicons name="chatbubble-outline" size={12} color={palette.textSecondary} />
            <Text style={[styles.replyCount, { color: palette.textSecondary }]}>
              {item.replies}
            </Text>
          </View>
          {onRemove ? (
            <Pressable
              onPress={(e) => {
                e.stopPropagation();
                onRemove();
              }}
              hitSlop={8}
              style={[styles.removeBtn, { borderColor: palette.border }]}
            >
              <Text style={[styles.removeText, { color: palette.danger }]}>{removeLabel}</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    marginHorizontal: 12,
    marginVertical: 5,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 8,
  },
  titleLine: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  subject: {
    flex: 1,
    fontSize: 15,
    lineHeight: 22,
  },
  snippetBox: {
    borderLeftWidth: 3,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
  },
  snippetText: {
    fontSize: 13,
    lineHeight: 18,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  metaLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  metaRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  metaText: {
    fontSize: 12,
    flexShrink: 1,
  },
  dot: {
    fontSize: 12,
  },
  replyBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
  },
  replyCount: {
    fontSize: 12,
    fontWeight: '600',
  },
  removeBtn: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  removeText: {
    fontSize: 11,
    fontWeight: '600',
  },
});
