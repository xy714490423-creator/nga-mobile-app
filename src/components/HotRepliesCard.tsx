import { Ionicons } from '@expo/vector-icons';
import { Image as ExpoImage } from 'expo-image';
import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { BBCodeRenderer, PostImageBlock } from '@/components/BBCodeRenderer';
import { getCardShadow, getTextOutlineStyle } from '@/constants/ngaTheme';
import { ANDROID_SAFE_TEXT_PROPS } from '@/constants/textSafety';
import { useApp } from '@/context/AppContext';
import { extractImagesFromBbNodes, parseBbCode } from '@/services/bbcodeParser';
import { formatNgaTime, resolveImageUrl } from '@/services/ngaJson';
import type { NgaPostAttachment, NgaPostItem } from '@/types/nga';

const INITIAL_VISIBLE_COUNT = 3;
const FLAME_COLOR = '#D95B2B';

function normalizeHotReplyImageKey(rawUrl: string, attachBaseUrl?: string): string {
  const resolved = resolveImageUrl(rawUrl, attachBaseUrl) || rawUrl.trim();
  if (!resolved) return '';
  const queryOrHashIdx = resolved.search(/[?#]/);
  const pathPart = queryOrHashIdx >= 0 ? resolved.slice(0, queryOrHashIdx) : resolved;
  const suffixPart = queryOrHashIdx >= 0 ? resolved.slice(queryOrHashIdx) : '';
  const strippedPath = pathPart.replace(/\.(medium|thumb|thumb_s|thumb_ss)\.jpg$/i, '');
  return `${strippedPath}${suffixPart}`;
}

export interface HotRepliesCardProps {
  tid?: number;
  hotReplies: NgaPostItem[];
  opAuthorId: number;
  attachBaseUrl?: string;
  fontScale: number;
  voteDeltas?: Record<number, number>;
  onImagePress: (url: string) => void;
  onUserPress: (uid: number, name?: string, avatar?: string) => void;
  onJumpToPost: (post: NgaPostItem) => void;
  onThreadPress: (tid: number, pid?: number) => void;
  onBoardPress?: (fid: string, stid?: string, label?: string) => void;
}

const HotReplyItemRow = React.memo(function HotReplyItemRow({
  item,
  opAuthorId,
  attachBaseUrl,
  fontScale,
  voteDelta,
  onImagePress,
  onUserPress,
  onJumpToPost,
  onThreadPress,
  onBoardPress,
}: {
  item: NgaPostItem;
  opAuthorId: number;
  attachBaseUrl?: string;
  fontScale: number;
  voteDelta?: number;
  onImagePress: (url: string) => void;
  onUserPress: (uid: number, name?: string, avatar?: string) => void;
  onJumpToPost: (post: NgaPostItem) => void;
  onThreadPress: (tid: number, pid?: number) => void;
  onBoardPress?: (fid: string, stid?: string, label?: string) => void;
}) {
  const { palette } = useApp();
  const textOutline = getTextOutlineStyle(palette, 'normal');
  const subtleOutline = getTextOutlineStyle(palette, 'subtle');

  const isOp = opAuthorId > 0 && item.authorid === opAuthorId;
  const upvotes = (item.score || item.recommend || 0) + (voteDelta || 0);
  const timeLabel = item.postdate || formatNgaTime(item.postTimestamp);
  const clampedScale = Math.min(1.2, Math.max(0.9, fontScale || 1));

  const parsedNodes = useMemo(
    () => (item.content ? parseBbCode(item.content, attachBaseUrl) : []),
    [item.content, attachBaseUrl]
  );

  const extraImgs = useMemo(() => {
    const seen = new Set<string>();
    for (const u of extractImagesFromBbNodes(parsedNodes)) {
      const key = normalizeHotReplyImageKey(u, attachBaseUrl);
      if (key) seen.add(key);
    }
    const result: NgaPostAttachment[] = [];
    for (const a of item.attachs || []) {
      if (a.type !== 'img' || !a.url) continue;
      const key = normalizeHotReplyImageKey(a.url, attachBaseUrl);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      result.push(a);
    }
    return result;
  }, [parsedNodes, item.attachs, attachBaseUrl]);

  const authorInitial = (item.author || '?').trim().slice(0, 1).toUpperCase() || '?';
  const flameTint = palette.isDark ? '#F07142' : FLAME_COLOR;
  const flameSoftBg = palette.isDark
    ? 'rgba(240, 113, 66, 0.18)'
    : 'rgba(217, 91, 43, 0.13)';

  return (
    <View
      style={[
        styles.itemCard,
        {
          backgroundColor: palette.card,
          borderColor: palette.glassBorder,
        },
      ]}
    >
      {/* Item Header */}
      <View style={styles.itemHeader}>
        <Pressable
          onPress={() => onUserPress(item.authorid, item.author, item.avatar)}
          hitSlop={4}
          style={({ pressed }) => [
            styles.authorPress,
            { opacity: pressed ? 0.72 : 1 },
          ]}
        >
          {item.avatar ? (
            <ExpoImage
              source={{ uri: item.avatar, headers: { Referer: 'https://bbs.nga.cn/' } }}
              style={styles.avatar}
              contentFit="cover"
              cachePolicy="memory-disk"
            />
          ) : (
            <View
              style={[styles.avatarFallback, { backgroundColor: palette.surfaceAlt }]}
            >
              <Text
                {...ANDROID_SAFE_TEXT_PROPS}
                style={[styles.avatarFallbackText, { color: palette.textSecondary }]}
              >
                {authorInitial}
              </Text>
            </View>
          )}

          <View style={styles.authorNameRow}>
            <Text
              {...ANDROID_SAFE_TEXT_PROPS}
              numberOfLines={1}
              style={[
                styles.authorName,
                textOutline,
                {
                  color: palette.text,
                  fontSize: Math.round(13.5 * clampedScale * 10) / 10,
                },
              ]}
            >
              {item.author}
            </Text>
            {isOp ? (
              <View style={[styles.opBadge, { backgroundColor: palette.badgeOp }]}>
                <Text {...ANDROID_SAFE_TEXT_PROPS} style={styles.opBadgeText}>
                  楼主
                </Text>
              </View>
            ) : null}
          </View>
        </Pressable>

        {/* Right Badges: Upvotes + Floor */}
        <View style={styles.rightBadges}>
          {upvotes > 0 ? (
            <View style={[styles.upvotePill, { backgroundColor: flameSoftBg }]}>
              <Ionicons name="thumbs-up" size={11} color={flameTint} />
              <Text
                {...ANDROID_SAFE_TEXT_PROPS}
                style={[styles.upvoteText, { color: flameTint }]}
              >
                {upvotes}
              </Text>
            </View>
          ) : null}

          <View style={[styles.louPill, { backgroundColor: palette.surfaceAlt }]}>
            <Text
              {...ANDROID_SAFE_TEXT_PROPS}
              style={[styles.louText, { color: palette.textSecondary }]}
            >
              {item.lou > 0 ? `#${item.lou}` : '热评'}
            </Text>
          </View>
        </View>
      </View>

      {/* Item Body */}
      <View style={styles.itemBody}>
        {item.content ? (
          <BBCodeRenderer
            content={item.content}
            parsedNodes={parsedNodes}
            attachBaseUrl={attachBaseUrl}
            onImagePress={onImagePress}
            onThreadPress={onThreadPress}
            onBoardPress={onBoardPress}
          />
        ) : extraImgs.length === 0 ? (
          <Text
            {...ANDROID_SAFE_TEXT_PROPS}
            style={[
              styles.emptyContent,
              {
                color: palette.textMuted,
                fontSize: Math.round(13 * clampedScale * 10) / 10,
              },
            ]}
          >
            (该热评正文为空)
          </Text>
        ) : null}

        {extraImgs.map((att, ai) => (
          <PostImageBlock
            key={`hr_att_${item.pid}_${ai}`}
            url={att.url}
            onPress={onImagePress}
          />
        ))}
      </View>

      {/* Item Footer */}
      <View style={[styles.itemFooter, { borderTopColor: palette.divider }]}>
        <Text
          {...ANDROID_SAFE_TEXT_PROPS}
          numberOfLines={1}
          style={[styles.timeText, subtleOutline, { color: palette.textMuted }]}
        >
          {timeLabel}
        </Text>

        {item.pid > 0 ? (
          <Pressable
            onPress={() => onJumpToPost(item)}
            hitSlop={6}
            style={({ pressed }) => [
              styles.jumpBtn,
              {
                backgroundColor: palette.accentSoft,
                opacity: pressed ? 0.72 : 1,
              },
            ]}
          >
            <Text
              {...ANDROID_SAFE_TEXT_PROPS}
              style={[styles.jumpBtnText, { color: palette.accent }]}
            >
              定位原楼 →
            </Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
});

export function HotRepliesCard({
  tid,
  hotReplies,
  opAuthorId,
  attachBaseUrl,
  fontScale,
  voteDeltas,
  onImagePress,
  onUserPress,
  onJumpToPost,
  onThreadPress,
  onBoardPress,
}: HotRepliesCardProps) {
  const { palette } = useApp();
  const subtleOutline = getTextOutlineStyle(palette, 'subtle');
  const [collapsed, setCollapsed] = useState(false);
  const [showAll, setShowAll] = useState(false);

  const effectiveTid = tid ?? hotReplies?.[0]?.tid ?? 0;
  useEffect(() => {
    setCollapsed(false);
    setShowAll(false);
  }, [effectiveTid]);

  if (!hotReplies || hotReplies.length === 0) return null;

  const flameTint = palette.isDark ? '#F07142' : FLAME_COLOR;
  const flameSoftBg = palette.isDark
    ? 'rgba(240, 113, 66, 0.20)'
    : 'rgba(217, 91, 43, 0.14)';
  const cardBorderColor = palette.isDark
    ? 'rgba(240, 113, 66, 0.52)'
    : 'rgba(217, 91, 43, 0.42)';

  const hasOverflow = hotReplies.length > INITIAL_VISIBLE_COUNT;
  const visibleReplies =
    hasOverflow && !showAll ? hotReplies.slice(0, INITIAL_VISIBLE_COUNT) : hotReplies;

  return (
    <View
      style={[
        styles.card,
        getCardShadow(palette, 'sm'),
        {
          backgroundColor: palette.glassStrongBg,
          borderColor: cardBorderColor,
        },
      ]}
    >
      {/* Compact Header Bar */}
      <Pressable
        onPress={() => setCollapsed((prev) => !prev)}
        style={styles.headerRow}
      >
        <View style={styles.titleLeft}>
          <Ionicons name="flame" size={16} color={flameTint} />
          <Text
            {...ANDROID_SAFE_TEXT_PROPS}
            style={[styles.title, subtleOutline, { color: palette.text }]}
          >
            热门回复
          </Text>
          <View style={[styles.countBadge, { backgroundColor: flameSoftBg }]}>
            <Text
              {...ANDROID_SAFE_TEXT_PROPS}
              style={[styles.countText, { color: flameTint }]}
            >
              {hotReplies.length} 条
            </Text>
          </View>
        </View>

        <View style={styles.collapseBtn}>
          <Text
            {...ANDROID_SAFE_TEXT_PROPS}
            style={[styles.collapseText, { color: palette.textMuted }]}
          >
            {collapsed ? '展开' : '收起'}
          </Text>
          <Ionicons
            name={collapsed ? 'chevron-down' : 'chevron-up'}
            size={14}
            color={palette.textMuted}
          />
        </View>
      </Pressable>

      {/* Hot Replies List */}
      {!collapsed ? (
        <View style={styles.listBox}>
          {visibleReplies.map((hr, idx) => (
            <HotReplyItemRow
              key={`hot_${hr.pid}_${hr.lou}_${idx}`}
              item={hr}
              opAuthorId={opAuthorId}
              attachBaseUrl={attachBaseUrl}
              fontScale={fontScale}
              voteDelta={voteDeltas?.[hr.pid] || 0}
              onImagePress={onImagePress}
              onUserPress={onUserPress}
              onJumpToPost={onJumpToPost}
              onThreadPress={onThreadPress}
              onBoardPress={onBoardPress}
            />
          ))}

          {hasOverflow ? (
            <Pressable
              onPress={() => setShowAll((prev) => !prev)}
              style={({ pressed }) => [
                styles.expandAllBtn,
                {
                  backgroundColor: palette.surfaceAlt,
                  borderColor: palette.divider,
                  opacity: pressed ? 0.76 : 1,
                },
              ]}
            >
              <Text
                {...ANDROID_SAFE_TEXT_PROPS}
                style={[styles.expandAllText, { color: flameTint }]}
              >
                {showAll
                  ? '收起部分热评'
                  : `展开全部 ${hotReplies.length} 条热评`}
              </Text>
              <Ionicons
                name={showAll ? 'chevron-up' : 'chevron-down'}
                size={14}
                color={flameTint}
              />
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginHorizontal: 12,
    marginTop: 10,
    marginBottom: 4,
    borderRadius: 16,
    borderWidth: 1,
    padding: 13,
    gap: 10,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  titleLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
  },
  title: {
    fontSize: 13.5,
    fontWeight: '800',
  },
  countBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
  },
  countText: {
    fontSize: 11,
    fontWeight: '700',
  },
  collapseBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: 4,
    paddingVertical: 2,
  },
  collapseText: {
    fontSize: 12,
    fontWeight: '600',
  },
  listBox: {
    gap: 9,
  },
  itemCard: {
    borderRadius: 13,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 11,
    gap: 8,
  },
  itemHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  authorPress: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
    minWidth: 0,
  },
  avatar: {
    width: 28,
    height: 28,
    borderRadius: 14,
  },
  avatarFallback: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarFallbackText: {
    fontSize: 12,
    fontWeight: '700',
  },
  authorNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    flex: 1,
    minWidth: 0,
  },
  authorName: {
    fontSize: 13.5,
    fontWeight: '700',
    flexShrink: 1,
  },
  opBadge: {
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
  },
  opBadgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '700',
  },
  rightBadges: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    flexShrink: 0,
  },
  upvotePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderRadius: 999,
  },
  upvoteText: {
    fontSize: 11,
    fontWeight: '800',
  },
  louPill: {
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderRadius: 8,
  },
  louText: {
    fontSize: 11,
    fontWeight: '700',
  },
  itemBody: {
    gap: 7,
  },
  emptyContent: {
    fontSize: 13,
    fontStyle: 'italic',
  },
  itemFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 7,
  },
  timeText: {
    fontSize: 11.5,
    flex: 1,
  },
  jumpBtn: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  jumpBtnText: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  expandAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 8,
    borderRadius: 11,
    borderWidth: StyleSheet.hairlineWidth,
  },
  expandAllText: {
    fontSize: 12.5,
    fontWeight: '700',
  },
});
