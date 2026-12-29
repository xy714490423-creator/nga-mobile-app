import { Ionicons } from '@expo/vector-icons';
import { Image as ExpoImage } from 'expo-image';
import React, { useEffect, useMemo, useState } from 'react';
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
import {
  bbCodeToPlainPreview,
  parseBbCode,
  parseNgaInternalLink,
  type BbNode,
} from '../services/bbcodeParser';
import { isSafeHttpUrl, resolveImageCandidates } from '../services/ngaJson';

interface BBCodeRendererProps {
  content: string;
  parsedNodes?: BbNode[];
  attachBaseUrl?: string;
  onImagePress?: (url: string) => void;
  onThreadPress?: (tid: number, pid?: number) => void;
  onBoardPress?: (fid: string, stid?: string, label?: string) => void;
  compact?: boolean;
}

const MIN_BB_FONT_SIZE = 10;
const MAX_BB_FONT_SIZE = 32;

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

function normalizeSafeExternalHttpUrl(rawHref: string): string | null {
  const trimmed = (rawHref || '').trim();
  if (!trimmed || /[\u0000-\u001f\u007f]/.test(trimmed)) return null;

  let candidate: string;
  if (/^https?:\/\//i.test(trimmed)) {
    candidate = trimmed.replace(
      /^(https?):\/\//i,
      (_, proto: string) => `${proto.toLowerCase()}://`
    );
  } else if (trimmed.startsWith('//')) {
    if (trimmed.startsWith('///')) return null;
    candidate = `https:${trimmed}`;
  } else if (trimmed.startsWith('/')) {
    candidate = `https://bbs.nga.cn${trimmed}`;
  } else {
    // Reject explicit non-http(s) URI schemes (intent:, file:, tel:, javascript:, httpcustom:, etc.)
    if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) {
      return null;
    }
    candidate = `https://${trimmed}`;
  }

  if (!/^https?:\/\//i.test(candidate) || !isSafeHttpUrl(candidate)) {
    return null;
  }
  return candidate;
}

function openSafeExternalUrl(rawUrl: string): void {
  const trimmed = (rawUrl || '').trim();
  if (!/^https?:\/\//i.test(trimmed)) return;
  const normalized = trimmed.replace(
    /^(https?):\/\//i,
    (_, proto: string) => `${proto.toLowerCase()}://`
  );
  if (!isSafeHttpUrl(normalized)) return;
  Linking.openURL(normalized).catch(() => undefined);
}

class BbCodeErrorBoundary extends React.Component<
  { fallbackText: string; textColor: string; children: React.ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  componentDidUpdate(prevProps: { fallbackText: string }) {
    if (this.state.hasError && prevProps.fallbackText !== this.props.fallbackText) {
      this.setState({ hasError: false });
    }
  }

  render() {
    if (this.state.hasError) {
      const safeText =
        bbCodeToPlainPreview(this.props.fallbackText, 1200) || this.props.fallbackText;
      return (
        <View style={styles.root}>
          <Text selectable style={{ color: this.props.textColor, fontSize: 14, lineHeight: 21 }}>
            {safeText}
          </Text>
        </View>
      );
    }
    return this.props.children;
  }
}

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

  useEffect(() => {
    setFailed(false);
  }, [url]);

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
  compact,
}: {
  title: string;
  childrenNodes: BbNode[];
  onImagePress?: (url: string) => void;
  onThreadPress?: (tid: number, pid?: number) => void;
  onBoardPress?: (fid: string, stid?: string, label?: string) => void;
  compact?: boolean;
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
            compact={compact}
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

  useEffect(() => {
    setCandidateIdx(0);
    setRatio(1.5);
    setFailed(false);
  }, [url]);

  const activeSource = candidates[candidateIdx] || { uri: url };
  const safeOriginalUrl = useMemo(() => {
    const target = (activeSource.uri || url || '').trim();
    if (!/^https?:\/\//i.test(target)) return null;
    const normalized = target.replace(
      /^(https?):\/\//i,
      (_, proto: string) => `${proto.toLowerCase()}://`
    );
    return isSafeHttpUrl(normalized) ? normalized : null;
  }, [activeSource.uri, url]);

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
        {safeOriginalUrl ? (
          <Pressable onPress={() => openSafeExternalUrl(safeOriginalUrl)} hitSlop={8}>
            <Text
              style={[
                { color: palette.link, fontSize: 12, fontWeight: '600' },
                getTextOutlineStyle(palette, 'subtle'),
              ]}
            >
              原图
            </Text>
          </Pressable>
        ) : null}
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
  const normalized = normalizeSafeExternalHttpUrl(href);
  if (!normalized) return;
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
      const fontSize = Math.max(
        MIN_BB_FONT_SIZE,
        Math.min(MAX_BB_FONT_SIZE, Math.round(baseSize * node.scale))
      );
      const lineHeight = Math.round(fontSize * 1.48);
      return (
        <Text key={key} style={[inheritedStyle, { fontSize, lineHeight }]}>
          {node.children.map((c, idx) =>
            renderInlineNode(
              c,
              `${key}_${idx}`,
              { ...inheritedStyle, fontSize, lineHeight },
              palette,
              onThreadPress,
              onBoardPress
            )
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

    // Preserve outer link clickability for [url] wrapping block nodes (e.g. [url=...][img]...[/img][/url])
    if (node.type === 'url') {
      const linkLabel = extractPlainLabel(node.children);
      const onUrlPress = () =>
        handleHrefPress(node.href, onThreadPress, onBoardPress, linkLabel);
      elements.push(
        <Pressable
          key={`urlwrap_${idx}`}
          onPress={onUrlPress}
          style={({ pressed }) => [styles.urlBlockWrap, { opacity: pressed ? 0.84 : 1 }]}
        >
          <BbNodeList
            nodes={node.children}
            onImagePress={onUrlPress}
            onThreadPress={onThreadPress}
            onBoardPress={onBoardPress}
            compact={compact}
          />
          <View style={styles.urlBlockHint}>
            <Ionicons name="link-outline" size={12} color={palette.link} />
            <Text
              style={[styles.urlBlockHintText, { color: palette.link }]}
              numberOfLines={1}
            >
              {linkLabel || node.href}
            </Text>
          </View>
        </Pressable>
      );
      return;
    }

    // Unwrap other inline wrappers containing block nodes (e.g. [b][quote]...[/quote][/b])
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
      case 'heading': {
        const headingHasBlock = node.children.some(hasNestedBlock);
        elements.push(
          <View key={`h_${idx}`} style={[styles.headingBox, { borderBottomColor: palette.accent }]}>
            {headingHasBlock ? (
              <BbNodeList
                nodes={node.children}
                onImagePress={onImagePress}
                onThreadPress={onThreadPress}
                onBoardPress={onBoardPress}
                compact={compact}
              />
            ) : (
              <Text
                selectable
                style={[
                  styles.headingText,
                  {
                    color: palette.text,
                    fontSize: Math.round(16 * fontScale * 10) / 10,
                    lineHeight: Math.round(23 * fontScale * 10) / 10,
                  },
                ]}
              >
                {node.children.map((c, ci) =>
                  renderInlineNode(
                    c,
                    `h_${idx}_${ci}`,
                    {
                      ...baseTextStyle,
                      fontSize: Math.round(16 * fontScale * 10) / 10,
                      fontWeight: '700',
                    },
                    palette,
                    onThreadPress,
                    onBoardPress
                  )
                )}
              </Text>
            )}
          </View>
        );
        break;
      }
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
            compact={compact}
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
  parsedNodes,
  attachBaseUrl,
  onImagePress,
  onThreadPress,
  onBoardPress,
  compact,
}: BBCodeRendererProps) {
  const { palette } = useApp();
  const nodes = useMemo(() => {
    if (parsedNodes) return parsedNodes;
    try {
      return parseBbCode(content, attachBaseUrl);
    } catch {
      return [{ type: 'text', text: content } as BbNode];
    }
  }, [parsedNodes, content, attachBaseUrl]);
  return (
    <BbCodeErrorBoundary fallbackText={content} textColor={palette.text}>
      <BbNodeList
        nodes={nodes}
        onImagePress={onImagePress}
        onThreadPress={onThreadPress}
        onBoardPress={onBoardPress}
        compact={compact}
      />
    </BbCodeErrorBoundary>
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
  urlBlockWrap: {
    gap: 4,
  },
  urlBlockHint: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  urlBlockHintText: {
    fontSize: 11.5,
    textDecorationLine: 'underline',
    flexShrink: 1,
  },
});
