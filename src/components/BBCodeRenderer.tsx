import { Ionicons } from '@expo/vector-icons';
import { Image as ExpoImage } from 'expo-image';
import React, { useMemo, useState } from 'react';
import {
  Image as RNImage,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  View,
  type TextStyle,
} from 'react-native';

import { useApp } from '../context/AppContext';
import { parseBbCode, type BbNode } from '../services/bbcodeParser';

interface BBCodeRendererProps {
  content: string;
  attachBaseUrl?: string;
  onImagePress?: (url: string) => void;
  onThreadPress?: (tid: number, pid?: number) => void;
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
      source={{ uri: url }}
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
}: {
  title: string;
  childrenNodes: BbNode[];
  onImagePress?: (url: string) => void;
  onThreadPress?: (tid: number, pid?: number) => void;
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
          />
        </View>
      ) : null}
    </View>
  );
}

function PostImageBlock({
  url,
  onPress,
}: {
  url: string;
  onPress?: (url: string) => void;
}) {
  const { palette } = useApp();
  const [ratio, setRatio] = useState(1.5);
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <Pressable
        onPress={() => Linking.openURL(url).catch(() => undefined)}
        style={[
          styles.imgFallback,
          { backgroundColor: palette.surfaceAlt, borderColor: palette.border },
        ]}
      >
        <Ionicons name="image-outline" size={18} color={palette.textMuted} />
        <Text style={[styles.imgFallbackText, { color: palette.link }]} numberOfLines={1}>
          图片加载失败，点击查看原链接
        </Text>
      </Pressable>
    );
  }

  return (
    <Pressable
      onPress={() => onPress?.(url)}
      style={[styles.imgWrapper, { borderColor: palette.border }]}
    >
      <ExpoImage
        source={{ uri: url }}
        style={[styles.postImg, { aspectRatio: Math.max(0.5, Math.min(2.6, ratio)) }]}
        contentFit="contain"
        onLoad={(e) => {
          const w = e.source?.width;
          const h = e.source?.height;
          if (w && h) setRatio(w / h);
        }}
        onError={() => setFailed(true)}
      />
    </Pressable>
  );
}

function handleHrefPress(
  href: string,
  onThreadPress?: (tid: number, pid?: number) => void
) {
  const tidMatch = href.match(/(?:bbs\.nga\.cn|ngabbs\.com|nga\.178\.com)\/read\.php\?(?:[^#]*&)?tid=(\d+)/i);
  const pidMatch = href.match(/(?:bbs\.nga\.cn|ngabbs\.com|nga\.178\.com)\/read\.php\?(?:[^#]*&)?pid=(\d+)/i);
  if (tidMatch && onThreadPress) {
    onThreadPress(Number(tidMatch[1]), pidMatch ? Number(pidMatch[1]) : undefined);
    return;
  }
  const normalized = href.startsWith('http') ? href : `https://${href}`;
  Linking.openURL(normalized).catch(() => undefined);
}

function renderInlineNode(
  node: BbNode,
  key: string,
  inheritedStyle: TextStyle,
  palette: ReturnType<typeof useApp>['palette'],
  onThreadPress?: (tid: number, pid?: number) => void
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
            renderInlineNode(c, `${key}_${idx}`, { ...inheritedStyle, fontWeight: '700' }, palette, onThreadPress)
          )}
        </Text>
      );
    case 'italic':
      return (
        <Text key={key} style={[inheritedStyle, { fontStyle: 'italic' }]}>
          {node.children.map((c, idx) =>
            renderInlineNode(c, `${key}_${idx}`, { ...inheritedStyle, fontStyle: 'italic' }, palette, onThreadPress)
          )}
        </Text>
      );
    case 'underline':
      return (
        <Text key={key} style={[inheritedStyle, { textDecorationLine: 'underline' }]}>
          {node.children.map((c, idx) =>
            renderInlineNode(c, `${key}_${idx}`, { ...inheritedStyle, textDecorationLine: 'underline' }, palette, onThreadPress)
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
              onThreadPress
            )
          )}
        </Text>
      );
    case 'color':
      return (
        <Text key={key} style={[inheritedStyle, { color: node.color }]}>
          {node.children.map((c, idx) =>
            renderInlineNode(c, `${key}_${idx}`, { ...inheritedStyle, color: node.color }, palette, onThreadPress)
          )}
        </Text>
      );
    case 'size': {
      const baseSize = inheritedStyle.fontSize || 15;
      const fontSize = Math.round(baseSize * node.scale);
      return (
        <Text key={key} style={[inheritedStyle, { fontSize, lineHeight: Math.round(fontSize * 1.48) }]}>
          {node.children.map((c, idx) =>
            renderInlineNode(c, `${key}_${idx}`, { ...inheritedStyle, fontSize }, palette, onThreadPress)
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
    case 'url':
      return (
        <Text
          key={key}
          onPress={() => handleHrefPress(node.href, onThreadPress)}
          style={[
            inheritedStyle,
            { color: palette.link, textDecorationLine: 'underline' },
          ]}
        >
          {node.children.map((c, idx) =>
            renderInlineNode(c, `${key}_${idx}`, { ...inheritedStyle, color: palette.link }, palette, onThreadPress)
          )}
        </Text>
      );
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
  compact,
}: {
  nodes: BbNode[];
  onImagePress?: (url: string) => void;
  onThreadPress?: (tid: number, pid?: number) => void;
  compact?: boolean;
}) {
  const { palette } = useApp();
  const baseTextStyle: TextStyle = {
    color: palette.text,
    fontSize: compact ? 13 : 15,
    lineHeight: compact ? 20 : 23,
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
          renderInlineNode(n, `${suffix}_${idx}`, baseTextStyle, palette, onThreadPress)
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
            <Text style={[styles.headingText, { color: palette.text }]}>
              {node.children.map((c, ci) =>
                renderInlineNode(
                  c,
                  `h_${idx}_${ci}`,
                  { ...baseTextStyle, fontSize: 16, fontWeight: '700' },
                  palette,
                  onThreadPress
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
            <Text selectable style={[styles.codeText, { color: palette.text }]}>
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
                    compact={compact}
                  />
                </View>
              </View>
            ))}
          </View>
        );
        break;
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
      compact={compact}
    />
  );
}

const styles = StyleSheet.create({
  root: {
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
    borderRadius: 10,
    borderWidth: 1,
    overflow: 'hidden',
    backgroundColor: 'rgba(0,0,0,0.03)',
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
});
