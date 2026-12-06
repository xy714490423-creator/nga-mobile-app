import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { getCardShadow, getTextOutlineStyle } from '../constants/ngaTheme';
import { ANDROID_SAFE_TEXT_PROPS } from '../constants/textSafety';
import { useApp } from '../context/AppContext';
import { bbCodeToPlainPreview } from '../services/bbcodeParser';
import { formatNgaTime } from '../services/ngaJson';
import type { NgaThreadItem } from '../types/nga';

interface ThreadRowProps {
  item: NgaThreadItem;
  onPress: () => void;
  onRemove?: () => void;
  removeLabel?: string;
}

export function ThreadRow({
  item,
  onPress,
  onRemove,
  removeLabel = '移除',
}: ThreadRowProps) {
  const { palette } = useApp();
  const isHot = item.replies >= 100;
  const hasBadges = Boolean(item.isTopped || item.isDigest || item.isCollection || item.isLocked);
  const textOutline = getTextOutlineStyle(palette, 'normal');
  const subtleOutline = getTextOutlineStyle(palette, 'subtle');

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        getCardShadow(palette, 'sm'),
        {
          backgroundColor: pressed ? palette.surfaceAlt : palette.card,
          borderColor: item.isTopped ? palette.accentSoft : palette.border,
        },
      ]}
    >
      {hasBadges ? (
        <View style={styles.badgeRow}>
          {item.isTopped ? (
            <View style={[styles.badge, { backgroundColor: palette.badgeTopSoft }]}>
              <Text style={[styles.badgeText, { color: palette.badgeTop }]}>置顶</Text>
            </View>
          ) : null}
          {item.isDigest ? (
            <View style={[styles.badge, { backgroundColor: palette.badgeDigestSoft }]}>
              <Text style={[styles.badgeText, { color: palette.badgeDigest }]}>精华</Text>
            </View>
          ) : null}
          {item.isCollection ? (
            <View style={[styles.badge, { backgroundColor: palette.goldSoft }]}>
              <Text style={[styles.badgeText, { color: palette.gold }]}>合集</Text>
            </View>
          ) : null}
          {item.isLocked ? (
            <View style={[styles.badge, { backgroundColor: palette.surfaceAlt }]}>
              <Ionicons name="lock-closed" size={10} color={palette.textMuted} />
              <Text style={[styles.badgeText, { color: palette.textMuted }]}>锁定</Text>
            </View>
          ) : null}
        </View>
      ) : null}

      <Text
        {...ANDROID_SAFE_TEXT_PROPS}
        style={[
          styles.subject,
          textOutline,
          {
            color: item.titleColor || palette.text,
            fontWeight: item.titleBold || item.isTopped ? '700' : '500',
            fontStyle: item.titleItalic ? 'italic' : 'normal',
            textDecorationLine: item.titleStrike ? 'line-through' : 'none',
          },
        ]}
        numberOfLines={2}
      >
        {item.subject}
      </Text>

      {item.replySnippet?.content ? (
        <View
          style={[
            styles.snippetBox,
            { backgroundColor: palette.quoteBg, borderLeftColor: palette.accent },
          ]}
        >
          <Text
            {...ANDROID_SAFE_TEXT_PROPS}
            style={[styles.snippetText, subtleOutline, { color: palette.textSecondary }]}
            numberOfLines={2}
          >
            我的回复：{bbCodeToPlainPreview(item.replySnippet.content, 100)}
          </Text>
        </View>
      ) : null}

      <View style={styles.metaRow}>
        <View style={styles.metaLeft}>
          <View style={[styles.authorDot, { backgroundColor: palette.surfaceAlt }]}>
            <Ionicons name="person" size={9} color={palette.textMuted} />
          </View>
          <Text
            {...ANDROID_SAFE_TEXT_PROPS}
            style={[styles.metaText, subtleOutline, { color: palette.textSecondary }]}
            numberOfLines={1}
          >
            {item.author}
          </Text>
          <Text style={[styles.dot, subtleOutline, { color: palette.textMuted }]}>·</Text>
          <Text style={[styles.metaTime, subtleOutline, { color: palette.textMuted }]}>
            {formatNgaTime(item.lastpost || item.postdate)}
          </Text>
        </View>

        <View style={styles.metaRight}>
          <View
            style={[
              styles.replyBadge,
              { backgroundColor: isHot ? palette.accentSoft : palette.surfaceAlt },
            ]}
          >
            <Ionicons
              name={isHot ? 'flame' : 'chatbubble-ellipses-outline'}
              size={11}
              color={isHot ? palette.accent : palette.textSecondary}
            />
            <Text
              style={[
                styles.replyCount,
                { color: isHot ? palette.accent : palette.textSecondary },
              ]}
            >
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
              style={[
                styles.removeBtn,
                { backgroundColor: palette.dangerSoft, borderColor: palette.dangerSoft },
              ]}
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
    borderRadius: 18,
    borderWidth: 1,
    paddingHorizontal: 15,
    paddingVertical: 13,
    gap: 7,
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 5,
    marginBottom: -1,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 5,
  },
  badgeText: {
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.2,
    paddingRight: 1,
  },
  subject: {
    fontSize: 15.5,
    lineHeight: 22.5,
    letterSpacing: 0.1,
  },
  snippetBox: {
    borderLeftWidth: 3,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
  },
  snippetText: {
    fontSize: 12.5,
    lineHeight: 18,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: 1,
  },
  metaLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  metaRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  authorDot: {
    width: 16,
    height: 16,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  metaText: {
    fontSize: 12,
    fontWeight: '500',
    flexShrink: 1,
    paddingRight: 2,
  },
  metaTime: {
    fontSize: 11.5,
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
    fontSize: 11.5,
    fontWeight: '700',
  },
  removeBtn: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  removeText: {
    fontSize: 11,
    fontWeight: '700',
  },
});
