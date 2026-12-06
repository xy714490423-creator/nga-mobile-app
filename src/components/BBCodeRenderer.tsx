import { Ionicons } from '@expo/vector-icons';
import { Image as ExpoImage } from 'expo-image';
import React, { useMemo, useState } from 'react';
import {
  Image as RNImage,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type TextStyle,
} from 'react-native';

import { getTextOutlineStyle } from '../constants/ngaTheme';
import { useApp } from '../context/AppContext';
import { parseBbCode, parseNgaInternalLink, type BbNode } from '../services/bbcodeParser';
import { resolveImageCandidates } from '../services/ngaJson';

interface BBCodeRendererProps {
  content: string;
  attachBaseUrl?: string;
  onImagePress?: (url: string) => void;
  onThreadPress?: (tid: number, pid?: number) => void;
  onBoardPress?: (fid: string, stid?: string, label?: string) => void;
  compact?: boolean;
}

const BLOCK_NODE_TYPES = new Set<BbNode['type']>([
  'hr',
  'heading',
  'quote',
  'replyHeader',
  'collapse',
  'img',
  'code',
  'list',
  'table',
  'align',
]);

function SmileInline({
  url,
  label,
  textColor,
}: {
  url: string;
  label: string;
  textColor: string;
}) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return <Text style={{ color: textColor, fontSize: 13 }}>[{label}]</Text>;
  }
  return (
    <RNImage
      source={{ uri: url, headers: { Referer: 'https://bbs.nga.cn/' } }}
      style={styles.smileImg}
      resizeMode="contain"
      onError={() => setFailed(true)}
    />
  );
}

function CollapseBlock({
  title,
  childrenNodes,
  onImagePress,
  onThreadPress,
  onBoardPress,
}: {
  title: string;
  childrenNodes: BbNode[];
  onImagePress?: (url: string) => void;
  onThreadPress?: (tid: number, pid?: number) => void;
  onBoardPress?: (fid: string, stid?: string, label?: string) => void;
}) {
  const { palette } = useApp();
  const [expanded, setExpanded] = useState(false);

  return (
    <View
      style={[
        styles.collapseBox,
        { backgroundColor: palette.surfaceAlt, borderColor: palette.border },
      ]}
    >
      <Pressable
        onPress={() => setExpanded((prev) => !prev)}
        style={styles.collapseHeader}
      >
        <Ionicons
          name={expanded ? 'chevron-down' : 'chevron-forward'}
          size={16}
          color={palette.accent}
        />
        <Text style={[styles.collapseTitle, { color: palette.accent }]} numberOfLines={2}>
          {title || '折叠内容'}
        </Text>
      </Pressable>
      {expanded ? (
        <View style={[styles.collapseBody, { borderTopColor: palette.border }]}>
          <BbNodeList
            nodes={childrenNodes}
            onImagePress={onImagePress}
            onThreadPress={onThreadPress}
            onBoardPress={onBoardPress}
          />
        </View>
      ) : null}
    </View>
  );
}

export function PostImageBlock({
  url,
  onPress,
}: {
  url: string;
  onPress?: (url: string) => void;
}) {
  const { palette } = useApp();
  const candidates = useMemo(() => resolveImageCandidates(url), [url]);
  const [candidateIdx, setCandidateIdx] = useState(0);
  const [ratio, setRatio] = useState(1.5);
  const [failed, setFailed] = useState(false);
  const [retryTick, setRetryTick] = useState(0);

  const activeSource = candidates[candidateIdx] || { uri: url };

  if (failed || !activeSource.uri) {
    return (
      <View
        style={[
          styles.imgFallback,
          { backgroundColor: palette.surfaceAlt, borderColor: palette.border },
        ]}
      >
        <Ionicons name="image-outline" size={18} color={palette.textMuted} />
        <Pressable
          onPress={() => {
            setCandidateIdx(0);
            setFailed(false);
            setRetryTick((n) => n + 1);
          }}
          style={{ flex: 1 }}
        >
          <Text
            style={[
              styles.imgFallbackText,
              getTextOutlineStyle(palette, 'subtle'),
              { color: palette.accent },
            ]}
            numberOfLines={1}
          >
            图片加载失败，点此重试
          </Text>
        </Pressable>
        <Pressable onPress={() => Linking.openURL(activeSource.uri || url).catch(() => undefined)} hitSlop={8}>
          <Text
            style={[
              { color: palette.link, fontSize: 12, fontWeight: '600' },
              getTextOutlineStyle(palette, 'subtle'),
            ]}
          >
            原图
          </Text>
        </Pressable>
      </View>
    );
  }

  return (
    <Pressable
      onPress={() => onPress?.(activeSource.uri)}
      style={[
        styles.imgWrapper,
        {
          borderColor: palette.border,
          backgroundColor: palette.isDark ? 'rgba(30, 26, 36, 0.65)' : 'rgba(225, 218, 210, 0.45)',
        },
      ]}
    >
      <ExpoImage
        key={`${activeSource.uri}_${candidateIdx}_${retryTick}`}
        source={activeSource}
        style={[styles.postImg, { aspectRatio: Math.max(0.42, Math.min(2.6, ratio)) }]}
        contentFit="contain"
        cachePolicy="memory-disk"
        transition={120}
        onLoad={(e) => {
          const w = e.source?.width;
          const h = e.source?.height;
          if (w && h) setRatio(w / h);
        }}
        onError={() => {
          if (candidateIdx + 1 < candidates.length) {
            setCandidateIdx((prev) => prev + 1);
          } else {
            setFailed(true);
          }
        }}
      />
    </Pressable>
  );
}

function extractPlainLabel(nodes: BbNode[]): string {
  let out = '';
  for (const n of nodes) {
    if (n.type === 'text') out += n.text;
    else if ('children' in n && Array.isArray(n.children)) {
      out += extractPlainLabel(n.children);
    }
  }
  return out.trim();
}

function handleHrefPress(
  href: string,
  onThreadPress?: (tid: number, pid?: number) => void,
  onBoardPress?: (fid: string, stid?: string, label?: string) => void,
  label?: string
) {
  const internal = parseNgaInternalLink(href);
  if (internal?.kind === 'thread' && onThreadPress) {
    onThreadPress(internal.tid, internal.pid);
    return;
  }
  if (internal?.kind === 'board' && onBoardPress) {
    onBoardPress(internal.fid || '0', internal.stid, label);
    return;
  }
  const normalized = href.startsWith('http')
    ? href
    : href.startsWith('/')
      ? `https://bbs.nga.cn${href}`
      : `https://${href}`;
  Linking.openURL(normalized).catch(() => undefined);
}

function renderInlineNode(
  node: BbNode,
  key: string,
  inheritedStyle: TextStyle,
  palette: ReturnType<typeof useApp>['palette'],
  onThreadPress?: (tid: number, pid?: number) => void,
  onBoardPress?: (fid: string, stid?: string, label?: string) => void
): React.ReactNode {
  switch (node.type) {
    case 'text':
      return (
        <Text key={key} style={inheritedStyle}>
          {node.text}
        </Text>
      );
    case 'br':
      return '\n';
    case 'bold':
      return (
        <Text key={key} style={[inheritedStyle, { fontWeight: '700' }]}>
          {node.children.map((c, idx) =>
            renderInlineNode(c, `${key}_${idx}`, { ...inheritedStyle, fontWeight: '700' }, palette, onThreadPress, onBoardPress)
          )}
        </Text>
      );
    case 'italic':
      return (
        <Text key={key} style={[inheritedStyle, { fontStyle: 'italic' }]}>
          {node.children.map((c, idx) =>
            renderInlineNode(c, `${key}_${idx}`, { ...inheritedStyle, fontStyle: 'italic' }, palette, onThreadPress, onBoardPress)
          )}
        </Text>
      );
    case 'underline':
      return (
        <Text key={key} style={[inheritedStyle, { textDecorationLine: 'underline' }]}>
          {node.children.map((c, idx) =>
            renderInlineNode(c, `${key}_${idx}`, { ...inheritedStyle, textDecorationLine: 'underline' }, palette, onThreadPress, onBoardPress)
          )}
        </Text>
      );
    case 'del':
      return (
        <Text
          key={key}
          style={[
            inheritedStyle,
            { textDecorationLine: 'line-through', color: palette.textMuted },
          ]}
        >
          {node.children.map((c, idx) =>
            renderInlineNode(
              c,
              `${key}_${idx}`,
              { ...inheritedStyle, textDecorationLine: 'line-through', color: palette.textMuted },
              palette,
              onThreadPress,
              onBoardPress
            )
          )}
        </Text>
      );
    case 'color':
      return (
        <Text key={key} style={[inheritedStyle, { color: node.color }]}>
          {node.children.map((c, idx) =>
            renderInlineNode(c, `${key}_${idx}`, { ...inheritedStyle, color: node.color }, palette, onThreadPress, onBoardPress)
          )}
        </Text>
      );
    case 'size': {
      const baseSize = inheritedStyle.fontSize || 15;
      const fontSize = Math.round(baseSize * node.scale);
      return (
        <Text key={key} style={[inheritedStyle, { fontSize, lineHeight: Math.round(fontSize * 1.48) }]}>
          {node.children.map((c, idx) =>
            renderInlineNode(c, `${key}_${idx}`, { ...inheritedStyle, fontSize }, palette, onThreadPress, onBoardPress)
          )}
        </Text>
      );
    }
    case 'smile':
      return (
        <SmileInline
          key={key}
          url={node.url}
          label={node.label}
          textColor={String(inheritedStyle.color || palette.text)}
        />
      );
    case 'url': {
      const linkLabel = extractPlainLabel(node.children);
      return (
        <Text
          key={key}
          onPress={() => handleHrefPress(node.href, onThreadPress, onBoardPress, linkLabel)}
          style={[
            inheritedStyle,
            { color: palette.link, textDecorationLine: 'underline' },
          ]}
        >
          {node.children.map((c, idx) =>
            renderInlineNode(c, `${key}_${idx}`, { ...inheritedStyle, color: palette.link }, palette, onThreadPress, onBoardPress)
          )}
        </Text>
      );
    }
    case 'tid':
      return (
        <Text
          key={key}
          onPress={() => onThreadPress?.(node.tid)}
          style={[inheritedStyle, { color: palette.link, fontWeight: '600' }]}
        >
          {node.label}
        </Text>
      );
    case 'pid':
      return (
        <Text
          key={key}
          onPress={() => {
            if (node.tid) onThreadPress?.(node.tid, node.pid);
          }}
          style={[inheritedStyle, { color: palette.link, fontWeight: '600' }]}
        >
          {node.label}
        </Text>
      );
    case 'uid':
      return (
        <Text key={key} style={[inheritedStyle, { color: palette.accent, fontWeight: '600' }]}>
          {node.label || `UID:${node.uid}`}
        </Text>
      );
    default:
      return null;
  }
}

function hasNestedBlock(node: BbNode): boolean {
  if (BLOCK_NODE_TYPES.has(node.type)) return true;
  if ('children' in node && Array.isArray(node.children)) {
    return node.children.some(hasNestedBlock);
  }
  return false;
}

function BbNodeList({
  nodes,
  onImagePress,
  onThreadPress,
  onBoardPress,
  compact,
}: {
  nodes: BbNode[];
  onImagePress?: (url: string) => void;
  onThreadPress?: (tid: number, pid?: number) => void;
  onBoardPress?: (fid: string, stid?: string, label?: string) => void;
  compact?: boolean;
}) {
  const { palette, fontScale } = useApp();
  const baseFontSize = Math.round((compact ? 13 : 15) * fontScale * 10) / 10;
  const baseLineHeight = Math.round((compact ? 20 : 23) * fontScale * 10) / 10;
  const baseTextStyle: TextStyle = {
    color: palette.text,
    fontSize: baseFontSize,
    lineHeight: baseLineHeight,
    ...getTextOutlineStyle(palette, 'normal'),
  };

  // Group contiguous inline nodes into a single <Text> container
  const elements: React.ReactNode[] = [];
  let inlineBuffer: BbNode[] = [];

  const flushInline = (suffix: string) => {
    if (inlineBuffer.length === 0) return;
    // Trim leading/trailing pure line breaks around block boundaries
    while (inlineBuffer.length > 0 && inlineBuffer[0].type === 'br') {
      inlineBuffer.shift();
    }
    while (inlineBuffer.length > 0 && inlineBuffer[inlineBuffer.length - 1].type === 'br') {
      inlineBuffer.pop();
    }
    if (inlineBuffer.length === 0) return;
    const chunk = inlineBuffer;
    inlineBuffer = [];
    elements.push(
      <Text key={`txt_${suffix}`} selectable style={baseTextStyle}>
        {chunk.map((n, idx) =>
          renderInlineNode(n, `${suffix}_${idx}`, baseTextStyle, palette, onThreadPress, onBoardPress)
        )}
      </Text>
    );
  };

  nodes.forEach((node, idx) => {
    if (!hasNestedBlock(node)) {
      inlineBuffer.push(node);
      return;
    }

    flushInline(`pre_${idx}`);

    // Unwrap inline wrapper containing block nodes (e.g. [b][quote]...[/quote][/b])
    if (!BLOCK_NODE_TYPES.has(node.type) && 'children' in node) {
      elements.push(
        <BbNodeList
          key={`wrap_${idx}`}
          nodes={node.children}
          onImagePress={onImagePress}
          onThreadPress={onThreadPress}
          onBoardPress={onBoardPress}
          compact={compact}
        />
      );
      return;
    }

    switch (node.type) {
      case 'hr':
        elements.push(
          <View key={`hr_${idx}`} style={[styles.hr, { backgroundColor: palette.border }]} />
        );
        break;
      case 'heading':
        elements.push(
          <View key={`h_${idx}`} style={[styles.headingBox, { borderBottomColor: palette.accent }]}>
            <Text style={[styles.headingText, { color: palette.text, fontSize: Math.round(16 * fontScale * 10) / 10, lineHeight: Math.round(23 * fontScale * 10) / 10 }]}>
              {node.children.map((c, ci) =>
                renderInlineNode(
                  c,
                  `h_${idx}_${ci}`,
                  { ...baseTextStyle, fontSize: Math.round(16 * fontScale * 10) / 10, fontWeight: '700' },
                  palette,
                  onThreadPress,
                  onBoardPress
                )
              )}
            </Text>
          </View>
        );
        break;
      case 'replyHeader':
        elements.push(
          <Pressable
            key={`rh_${idx}`}
            onPress={() => {
              if (node.tid && node.pid) onThreadPress?.(node.tid, node.pid);
            }}
            style={[
              styles.replyHeaderBox,
              { backgroundColor: palette.accentSoft, borderColor: palette.border },
            ]}
          >
            <Ionicons name="return-down-forward" size={14} color={palette.accent} />
            <Text style={[styles.replyHeaderText, { color: palette.accent }]}>
              回复 {node.author}
              {node.time ? ` · ${node.time}` : ''}
            </Text>
          </Pressable>
        );
        break;
      case 'quote':
        elements.push(
          <View
            key={`q_${idx}`}
            style={[
              styles.quoteBox,
              { backgroundColor: palette.quoteBg, borderLeftColor: palette.accent },
            ]}
          >
            <BbNodeList
              nodes={node.children}
              onImagePress={onImagePress}
              onThreadPress={onThreadPress}
              onBoardPress={onBoardPress}
              compact
            />
          </View>
        );
        break;
      case 'collapse':
        elements.push(
          <CollapseBlock
            key={`col_${idx}`}
            title={node.title}
            childrenNodes={node.children}
            onImagePress={onImagePress}
            onThreadPress={onThreadPress}
            onBoardPress={onBoardPress}
          />
        );
        break;
      case 'img':
        elements.push(
          <PostImageBlock key={`img_${idx}`} url={node.url} onPress={onImagePress} />
        );
        break;
      case 'code':
        elements.push(
          <View
            key={`code_${idx}`}
            style={[
              styles.codeBox,
              { backgroundColor: palette.surfaceAlt, borderColor: palette.border },
            ]}
          >
            <Text
              selectable
              style={[
                styles.codeText,
                getTextOutlineStyle(palette, 'subtle'),
                {
                  color: palette.text,
                  fontSize: Math.round(12.5 * fontScale * 10) / 10,
                  lineHeight: Math.round(18 * fontScale * 10) / 10,
                },
              ]}
            >
              {node.code}
            </Text>
          </View>
        );
        break;
      case 'align':
        elements.push(
          <View
            key={`al_${idx}`}
            style={{
              alignItems:
                node.align === 'center'
                  ? 'center'
                  : node.align === 'right'
                  ? 'flex-end'
                  : 'flex-start',
            }}
          >
            <BbNodeList
              nodes={node.children}
              onImagePress={onImagePress}
              onThreadPress={onThreadPress}
              onBoardPress={onBoardPress}
              compact={compact}
            />
          </View>
        );
        break;
      case 'list':
        elements.push(
          <View key={`list_${idx}`} style={styles.listBox}>
            {node.items.map((itemNodes, li) => (
              <View key={`li_${idx}_${li}`} style={styles.listItem}>
                <Text style={{ color: palette.accent, fontWeight: '700' }}>•</Text>
                <View style={styles.listItemBody}>
                  <BbNodeList
                    nodes={itemNodes}
                    onImagePress={onImagePress}
                    onThreadPress={onThreadPress}
                    onBoardPress={onBoardPress}
                    compact={compact}
                  />
                </View>
              </View>
            ))}
          </View>
        );
        break;
      case 'table': {
        const maxCols = node.rows.reduce(
          (max, row) => Math.max(max, row.reduce((s, c) => s + c.colspan, 0)),
          1
        );
        const wide = maxCols > 4;
        const tableInner = (
          <View
            style={[
              styles.tableBox,
              {
                borderColor: palette.border,
                minWidth: wide ? maxCols * 96 : undefined,
              },
            ]}
          >
            {node.rows.map((row, ri) => {
              const isHeader = ri === 0 && node.rows.length > 1;
              return (
                <View
                  key={`tr_${idx}_${ri}`}
                  style={[
                    styles.tableRow,
                    {
                      borderTopWidth: ri === 0 ? 0 : StyleSheet.hairlineWidth,
                      borderTopColor: palette.border,
                      backgroundColor: isHeader
                        ? palette.surfaceAlt
                        : ri % 2 === 1
                          ? palette.card
                          : palette.surface,
                    },
                  ]}
                >
                  {row.map((cell, ci) => (
                    <View
                      key={`td_${idx}_${ri}_${ci}`}
                      style={[
                        styles.tableCell,
                        {
                          flex: cell.widthWeight ?? cell.colspan,
                          borderLeftWidth: ci === 0 ? 0 : StyleSheet.hairlineWidth,
                          borderLeftColor: palette.border,
                        },
                      ]}
                    >
                      <BbNodeList
                        nodes={cell.children}
                        onImagePress={onImagePress}
                        onThreadPress={onThreadPress}
                        onBoardPress={onBoardPress}
                        compact
                      />
                    </View>
                  ))}
                </View>
              );
            })}
          </View>
        );

        elements.push(
          wide ? (
            <ScrollView
              key={`tbl_${idx}`}
              horizontal
              showsHorizontalScrollIndicator
              style={styles.tableScroll}
            >
              {tableInner}
            </ScrollView>
          ) : (
            <View key={`tbl_${idx}`} style={styles.tableWrap}>
              {tableInner}
            </View>
          )
        );
        break;
      }
    }
  });

  flushInline('end');

  return <View style={styles.root}>{elements}</View>;
}

export function BBCodeRenderer({
  content,
  attachBaseUrl,
  onImagePress,
  onThreadPress,
  onBoardPress,
  compact,
}: BBCodeRendererProps) {
  const nodes = useMemo(
    () => parseBbCode(content, attachBaseUrl),
    [content, attachBaseUrl]
  );
  return (
    <BbNodeList
      nodes={nodes}
      onImagePress={onImagePress}
      onThreadPress={onThreadPress}
      onBoardPress={onBoardPress}
      compact={compact}
    />
  );
}

const styles = StyleSheet.create({
  root: {
    width: '100%',
    gap: 8,
  },
  smileImg: {
    width: 26,
    height: 26,
  },
  hr: {
    height: 1,
    marginVertical: 6,
  },
  headingBox: {
    borderBottomWidth: 2,
    paddingBottom: 4,
    marginTop: 4,
  },
  headingText: {
    fontSize: 16,
    fontWeight: '700',
  },
  replyHeaderBox: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
  },
  replyHeaderText: {
    fontSize: 12,
    fontWeight: '600',
  },
  quoteBox: {
    borderLeftWidth: 3,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  collapseBox: {
    borderRadius: 10,
    borderWidth: 1,
    overflow: 'hidden',
  },
  collapseHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  collapseTitle: {
    flex: 1,
    fontSize: 13,
    fontWeight: '700',
  },
  collapseBody: {
    borderTopWidth: 1,
    padding: 12,
  },
  imgWrapper: {
    width: '100%',
    alignSelf: 'stretch',
    borderRadius: 10,
    borderWidth: 1,
    overflow: 'hidden',
  },
  postImg: {
    width: '100%',
    maxHeight: 420,
  },
  imgFallback: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 8,
    borderWidth: 1,
  },
  imgFallbackText: {
    flex: 1,
    fontSize: 13,
  },
  codeBox: {
    borderRadius: 8,
    borderWidth: 1,
    padding: 10,
  },
  codeText: {
    fontFamily: 'monospace',
    fontSize: 12,
    lineHeight: 18,
  },
  listBox: {
    gap: 4,
    paddingLeft: 4,
  },
  listItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  listItemBody: {
    flex: 1,
  },
  tableWrap: {
    width: '100%',
  },
  tableScroll: {
    width: '100%',
  },
  tableBox: {
    width: '100%',
    borderRadius: 10,
    borderWidth: 1,
    overflow: 'hidden',
  },
  tableRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  tableCell: {
    paddingHorizontal: 7,
    paddingVertical: 7,
    justifyContent: 'center',
  },
});
