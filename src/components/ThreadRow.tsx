import { Ionicons } from '@expo/vector-icons';
import { Image as ExpoImage } from 'expo-image';
import { useRouter } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View, type ImageStyle, type StyleProp } from 'react-native';

import { getCardShadow, getTextOutlineStyle } from '../constants/ngaTheme';
import { ANDROID_SAFE_TEXT_PROPS } from '../constants/textSafety';
import { useApp } from '../context/AppContext';
import { bbCodeToPlainPreview } from '../services/bbcodeParser';
import {
  formatThreadRowTime,
  resolveImageCandidates,
  type ThreadRowTimeMode,
} from '../services/ngaJson';
import type { NgaThreadItem } from '../types/nga';
import { BoardIcon } from './BoardIcon';

function ThreadPreviewThumb({
  url,
  style,
}: {
  url: string;
  style: StyleProp<ImageStyle>;
}) {
  const candidates = useMemo(() => {
    const base = resolveImageCandidates(url);
    // Prefer lightweight NGA .thumb_s.jpg (~10KB) first, falling back to full image
    if (
      /^https:\/\/img\.nga\.cn\/attachments\/.+\.(?:jpe?g|png)$/i.test(url) &&
      !url.endsWith('.thumb_s.jpg')
    ) {
      return [
        { uri: `${url}.thumb_s.jpg`, headers: { Referer: 'https://bbs.nga.cn/' } },
        ...base,
      ];
    }
    return base;
  }, [url]);
  const [idx, setIdx] = useState(0);
  const [trackedUrl, setTrackedUrl] = useState(url);

  if (trackedUrl !== url) {
    setTrackedUrl(url);
    if (idx !== 0) {
      setIdx(0);
    }
  }

  useEffect(() => {
    setIdx(0);
  }, [url]);

  const effectiveIdx = trackedUrl === url ? idx : 0;
  const current = candidates[effectiveIdx];
  if (!current) return null;
  return (
    <ExpoImage
      source={current}
      style={style}
      contentFit="cover"
      cachePolicy="memory-disk"
      transition={100}
      onError={() => {
        setIdx((n) => (n + 1 < candidates.length ? n + 1 : candidates.length));
      }}
    />
  );
}

interface ThreadRowProps {
  item: NgaThreadItem;
  timeMode?: ThreadRowTimeMode;
  forumName?: string;
  onBoardPress?: (fid: number, forumName?: string) => void;
  onPress: () => void;
  onRemove?: () => void;
  removeLabel?: string;
}

export const ThreadRow = React.memo(function ThreadRow({
  item,
  timeMode = 'lastpost',
  forumName,
  onBoardPress,
  onPress,
  onRemove,
  removeLabel = '移除',
}: ThreadRowProps) {
  const router = useRouter();
  const { palette, fontScale } = useApp();
  const isHot = item.replies >= 100;
  const hotRank = typeof item.hotRank === 'number' && item.hotRank > 0 ? item.hotRank : null;
  const resolvedBoardName = (forumName || item.forumName || '').trim();
  const showBoardPill = Boolean(resolvedBoardName || (onBoardPress && item.fid));
  const hasBadges = Boolean(
    hotRank !== null ||
      showBoardPill ||
      item.isTopped ||
      item.isDigest ||
      item.isCollection ||
      item.isForumMirror ||
      item.isLocked
  );
  const timeLabel = formatThreadRowTime(item, timeMode);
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
          {hotRank !== null ? (
            <View
              style={[
                styles.badge,
                {
                  backgroundColor:
                    hotRank === 1
                      ? palette.badgeTopSoft
                      : hotRank <= 3
                        ? palette.goldSoft
                        : palette.surfaceAlt,
                },
              ]}
            >
              {hotRank <= 3 ? (
                <Ionicons
                  name="flame"
                  size={10.5}
                  color={hotRank === 1 ? palette.badgeTop : palette.gold}
                />
              ) : null}
              <Text
                {...ANDROID_SAFE_TEXT_PROPS}
                style={[
                  styles.badgeText,
                  styles.hotRankText,
                  {
                    color:
                      hotRank === 1
                        ? palette.badgeTop
                        : hotRank <= 3
                          ? palette.gold
                          : palette.textSecondary,
                  },
                ]}
              >
                {hotRank <= 3 ? `热榜 #${hotRank}` : `热 #${hotRank}`}
              </Text>
            </View>
          ) : null}
          {showBoardPill ? (
            <Pressable
              disabled={!item.fid}
              onPress={(e) => {
                e.stopPropagation();
                if (!item.fid) return;
                if (onBoardPress) {
                  onBoardPress(item.fid, resolvedBoardName || undefined);
                } else {
                  router.push({
                    pathname: '/board/[fid]',
                    params: {
                      fid: String(item.fid),
                      name: resolvedBoardName || `版面 ${item.fid}`,
                    },
                  });
                }
              }}
              hitSlop={6}
              style={({ pressed }) => [
                styles.boardPill,
                {
                  backgroundColor: palette.accentSoft,
                  borderColor: palette.border,
                  opacity: pressed ? 0.72 : 1,
                },
              ]}
            >
              {item.fid ? (
                <BoardIcon
                  fid={String(item.fid)}
                  size={13}
                  borderRadius={4}
                  variant="bare"
                />
              ) : null}
              <Text
                {...ANDROID_SAFE_TEXT_PROPS}
                style={[styles.boardPillText, { color: palette.accent }]}
                numberOfLines={1}
              >
                {resolvedBoardName || `FID ${item.fid}`}
              </Text>
            </Pressable>
          ) : null}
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
          {item.isForumMirror ? (
            <View style={[styles.badge, { backgroundColor: palette.goldSoft }]}>
              <Text style={[styles.badgeText, { color: palette.gold }]}>子版</Text>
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
            fontSize: Math.round(15.5 * fontScale * 10) / 10,
            lineHeight: Math.round(22 * fontScale * 10) / 10,
            fontWeight: item.titleBold || item.isTopped ? '700' : '500',
            fontStyle: item.titleItalic ? 'italic' : 'normal',
            textDecorationLine: item.titleStrike ? 'line-through' : 'none',
          },
        ]}
        numberOfLines={2}
      >
        {item.subject}
      </Text>

      {item.previewImages && item.previewImages.length > 0 ? (
        <View style={styles.previewRow}>
          {item.previewImages.slice(0, 3).map((imgUrl, idx, arr) => {
            const count = arr.length;
            const extraCount =
              idx === 2 && (item.totalImageCount || count) > 3
                ? (item.totalImageCount || count) - 3
                : 0;
            return (
              <View
                key={`${item.tid}_img_${idx}`}
                style={[
                  count === 1
                    ? styles.previewSingleWrap
                    : count === 2
                      ? styles.previewDoubleWrap
                      : styles.previewTripleWrap,
                  {
                    backgroundColor: palette.surfaceAlt,
                    borderColor: palette.glassBorder,
                  },
                ]}
              >
                <ThreadPreviewThumb url={imgUrl} style={styles.previewImg} />
                {extraCount > 0 ? (
                  <View style={styles.previewMoreBadge}>
                    <Text style={styles.previewMoreText}>+{extraCount}</Text>
                  </View>
                ) : null}
              </View>
            );
          })}
        </View>
      ) : null}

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
          <Pressable
            disabled={!item.authorid || item.authorid <= 0}
            onPress={(e) => {
              e.stopPropagation();
              if (item.authorid > 0) {
                router.push({
                  pathname: '/user/[uid]',
                  params: {
                    uid: String(item.authorid),
                    username: item.author,
                  },
                });
              }
            }}
            hitSlop={6}
            style={({ pressed }) => [
              styles.authorBtn,
              { opacity: pressed ? 0.65 : 1 },
            ]}
          >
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
          </Pressable>
          {timeLabel ? (
            <>
              <Text style={[styles.dot, subtleOutline, { color: palette.textMuted }]}>·</Text>
              <Text
                {...ANDROID_SAFE_TEXT_PROPS}
                numberOfLines={1}
                style={[styles.metaTime, subtleOutline, { color: palette.textMuted }]}
              >
                {timeLabel}
              </Text>
            </>
          ) : null}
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
});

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
  boardPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    maxWidth: 168,
  },
  boardPillText: {
    fontSize: 10.5,
    fontWeight: '700',
    paddingRight: 2,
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
  hotRankText: {
    fontVariant: ['tabular-nums'],
  },
  subject: {
    fontSize: 15.5,
    lineHeight: 22.5,
    letterSpacing: 0.1,
  },
  previewRow: {
    flexDirection: 'row',
    gap: 6,
    marginTop: 2,
  },
  previewSingleWrap: {
    width: '62%',
    height: 142,
    borderRadius: 11,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    position: 'relative',
  },
  previewDoubleWrap: {
    flex: 1,
    height: 114,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    position: 'relative',
  },
  previewTripleWrap: {
    flex: 1,
    height: 92,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    position: 'relative',
  },
  previewImg: {
    width: '100%',
    height: '100%',
  },
  previewMoreBadge: {
    position: 'absolute',
    right: 6,
    bottom: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 8,
    backgroundColor: 'rgba(15, 13, 18, 0.72)',
  },
  previewMoreText: {
    color: '#FFFFFF',
    fontSize: 10.5,
    fontWeight: '700',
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
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  authorBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    flexShrink: 1,
    minWidth: 0,
  },
  metaRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 0,
  },
  authorDot: {
    width: 16,
    height: 16,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  metaText: {
    fontSize: 12,
    fontWeight: '500',
    flexShrink: 1,
    paddingRight: 2,
  },
  metaTime: {
    fontSize: 11.5,
    flexShrink: 0,
    paddingRight: 1,
  },
  dot: {
    fontSize: 12,
    flexShrink: 0,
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
