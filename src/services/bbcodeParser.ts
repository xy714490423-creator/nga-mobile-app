import { resolveNgaSmileUrl } from '../constants/smiles';
import { isSafeHttpUrl, resolveImageUrl, unescapeNgaHtml } from './ngaJson';

export interface BbTableCell {
  colspan: number;
  widthWeight?: number;
  children: BbNode[];
}

export type BbNode =
  | { type: 'text'; text: string }
  | { type: 'br' }
  | { type: 'hr' }
  | { type: 'bold'; children: BbNode[] }
  | { type: 'italic'; children: BbNode[] }
  | { type: 'underline'; children: BbNode[] }
  | { type: 'del'; children: BbNode[] }
  | { type: 'color'; color: string; children: BbNode[] }
  | { type: 'size'; scale: number; children: BbNode[] }
  | { type: 'align'; align: 'left' | 'center' | 'right'; children: BbNode[] }
  | { type: 'heading'; children: BbNode[] }
  | { type: 'quote'; children: BbNode[] }
  | {
      type: 'replyHeader';
      pid?: number;
      tid?: number;
      uid?: number;
      author: string;
      time?: string;
    }
  | { type: 'collapse'; title: string; children: BbNode[] }
  | { type: 'img'; url: string }
  | { type: 'smile'; url: string; code: string; label: string }
  | { type: 'url'; href: string; children: BbNode[] }
  | { type: 'tid'; tid: number; label: string }
  | { type: 'pid'; pid: number; tid?: number; label: string }
  | { type: 'uid'; uid: number; label: string }
  | { type: 'code'; code: string }
  | { type: 'list'; items: BbNode[][] }
  | { type: 'table'; rows: BbTableCell[][] };

const MAX_DEPTH = 10;
const MAX_PARSE_STEPS = 200_000;

interface ParseBudget {
  steps: number;
  maxSteps: number;
}

const SUPPORTED_PAIR_TAGS = new Set([
  'b',
  'i',
  'u',
  'del',
  's',
  'color',
  'size',
  'align',
  'heading',
  'quote',
  'collapse',
  'img',
  'url',
  'tid',
  'pid',
  'uid',
  'code',
  'list',
  'table',
  'flash',
]);

const NESTABLE_TAG_PATTERN =
  'b|i|u|del|s|color|size|align|heading|quote|collapse|img|url|tid|pid|uid|list|table|flash';

const REPLY_HEADER_RE =
  /\[b\]Reply to \[pid=(\d+)(?:,(\d+))?(?:,\d+)?\](?:Reply|Topic)\[\/pid\] Post by \[uid=(-?\d+)\]([^\[]*?)\[\/uid\](?:\s*\(([^)]+)\))?\[\/b\]\n*/iy;

const SAFE_COLOR_MAP: Record<string, string> = {
  skyblue: '#3498DB',
  royalblue: '#2E5AAC',
  blue: '#1D5B9B',
  darkblue: '#143B6E',
  orange: '#D97706',
  orangered: '#E04F26',
  crimson: '#C02942',
  red: '#C0392B',
  firebrick: '#A93226',
  darkred: '#7B241C',
  green: '#1F7A53',
  limegreen: '#2E9E4B',
  seagreen: '#2E8B57',
  teal: '#0D9488',
  deeppink: '#D63384',
  tomato: '#E5533D',
  coral: '#E66B4C',
  purple: '#7D3C98',
  indigo: '#4B369D',
  burlywood: '#A67C52',
  sandybrown: '#C67B3E',
  sienna: '#8D4925',
  chocolate: '#A0522D',
  silver: '#7A7A7A',
  gray: '#7A7A7A',
};

export function normalizeBbColor(raw: string): string {
  const c = raw.trim().toLowerCase().replace(/['"]/g, '');
  if (/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(c)) return c;
  return Object.prototype.hasOwnProperty.call(SAFE_COLOR_MAP, c) ? SAFE_COLOR_MAP[c] : '#C0392B';
}

function normalizeTextChunk(raw: string): string {
  return unescapeNgaHtml(raw);
}

/**
 * Lowercase ASCII A-Z -> a-z only, guaranteeing `out.length === input.length`
 * so indices found in the lowercased string map 1:1 to `input` (immune to
 * Unicode case expansions such as Turkish U+0130 'İ' -> 'i\u0307').
 */
function toAsciiLower(input: string): string {
  return input.replace(/[A-Z]+/g, (seg) => seg.toLowerCase());
}

function hasUnsafeRelativePath(raw: string): boolean {
  if (/\\|%5c|%2f|%2e%2e|\.%2e|%2e\./i.test(raw)) return true;
  let decoded = raw;
  for (let i = 0; i < 2; i++) {
    try {
      const next = decodeURIComponent(decoded);
      if (next === decoded) break;
      decoded = next;
    } catch {
      break;
    }
    if (/\\|%5c|%2f|%2e%2e|\.%2e|%2e\./i.test(decoded)) return true;
  }
  if (decoded.startsWith('//')) return true;
  const pathPart = decoded.split(/[?#]/)[0];
  return (
    /(?:^|[\\/])\.\.(?:[\\/]|$)/.test(pathPart) ||
    /(?:^|[\\/])\.\.(?:[\\/]|$)/.test(decoded)
  );
}

function sanitizeBbLinkHref(rawHref: string): string | null {
  const trimmed = unescapeNgaHtml(rawHref).trim();
  if (!trimmed || /[\u0000-\u001f\u007f]/.test(trimmed)) return null;
  if (trimmed.startsWith('//')) {
    const upgraded = `https:${trimmed}`;
    return isSafeHttpUrl(upgraded) ? upgraded : null;
  }
  if (trimmed.startsWith('/') || /^(?:read|thread|forum|nuke)\.php\?/i.test(trimmed)) {
    const normalizedRel = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
    if (hasUnsafeRelativePath(normalizedRel)) return null;
    return normalizedRel;
  }
  if (!/^https?:\/\//i.test(trimmed)) return null;
  const normalized = trimmed.replace(
    /^(https?):\/\//i,
    (_, proto: string) => `${proto.toLowerCase()}://`
  );
  return isSafeHttpUrl(normalized) ? normalized : null;
}

interface CloseSpan {
  closeStart: number;
  closeEnd: number;
}

/**
 * Find non-nested [code]...[/code] ranges in linear O(N) time so tags inside code blocks
 * do not interfere with outer tag matching or table/list splitting.
 */
function findCodeRanges(textLower: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  if (!textLower.includes('[code')) return ranges;

  const openRe = /\[code(?:=[^\]]*)?\]/g;
  let pos = 0;
  while (pos < textLower.length) {
    openRe.lastIndex = pos;
    const m = openRe.exec(textLower);
    if (!m) break;
    const afterOpen = m.index + m[0].length;
    const closeIdx = textLower.indexOf('[/code]', afterOpen);
    if (closeIdx === -1) break;
    const closeEnd = closeIdx + '[/code]'.length;
    ranges.push([m.index, closeEnd]);
    pos = closeEnd;
  }
  return ranges;
}

/**
 * Pre-index matching closing tags for all nestable BBCode tags in a single O(N) stack pass,
 * completely eliminating O(N^2) backtracking on large unclosed tag sequences.
 */
function buildTagCloseIndex(
  text: string,
  textLower: string,
  codeRanges: Array<[number, number]>,
  budget: ParseBudget
): Map<number, CloseSpan> {
  const closeMap = new Map<number, CloseSpan>();
  const stacks = new Map<string, number[]>();
  const tagRe = new RegExp(
    `\\[(?:\\/(${NESTABLE_TAG_PATTERN})|(${NESTABLE_TAG_PATTERN})(?:=[^\\]]*)?)\\]`,
    'gi'
  );

  let codeIdx = 0;
  let m: RegExpExecArray | null;
  while ((m = tagRe.exec(text)) !== null) {
    budget.steps += 1;
    if (budget.steps > budget.maxSteps) break;

    const start = m.index;
    while (codeIdx < codeRanges.length && codeRanges[codeIdx][1] <= start) {
      codeIdx += 1;
    }
    if (codeIdx < codeRanges.length && start >= codeRanges[codeIdx][0]) {
      tagRe.lastIndex = codeRanges[codeIdx][1];
      continue;
    }

    if (m[1]) {
      const closeTag = m[1].toLowerCase();
      const stack = stacks.get(closeTag);
      if (stack && stack.length > 0) {
        const openEnd = stack.pop()!;
        closeMap.set(openEnd, { closeStart: start, closeEnd: start + m[0].length });
      }
    } else if (m[2]) {
      const openTag = m[2].toLowerCase();
      let stack = stacks.get(openTag);
      if (!stack) {
        stack = [];
        stacks.set(openTag, stack);
      }
      stack.push(start + m[0].length);
    }
  }

  void textLower;
  return closeMap;
}

export type NgaInternalLink =
  | { kind: 'thread'; tid: number; pid?: number }
  | { kind: 'board'; fid?: string; stid?: string };

export function parseNgaInternalLink(rawHref: string): NgaInternalLink | null {
  const href = rawHref.trim();
  if (!href) return null;
  const hostPrefix =
    '(?:https?:\\/\\/(?:[a-z0-9-]+\\.)?(?:nga\\.cn|ngabbs\\.com|nga\\.178\\.com|ngacn\\.cc))?\\/?';

  const readRe = new RegExp(`^${hostPrefix}read\\.php\\?([^#]+)`, 'i');
  const readMatch = href.match(readRe);
  if (readMatch) {
    const qs = readMatch[1];
    const tidM = qs.match(/(?:^|&)tid=(\d+)/i);
    const pidM = qs.match(/(?:^|&)pid=(\d+)/i);
    if (tidM) {
      return {
        kind: 'thread',
        tid: Number(tidM[1]),
        pid: pidM ? Number(pidM[1]) : undefined,
      };
    }
  }

  const threadRe = new RegExp(`^${hostPrefix}thread\\.php\\?([^#]+)`, 'i');
  const threadMatch = href.match(threadRe);
  if (threadMatch) {
    const qs = threadMatch[1];
    const fidM = qs.match(/(?:^|&)fid=(-?\d+)/i);
    const stidM = qs.match(/(?:^|&)stid=(\d+)/i);
    if (fidM || stidM) {
      return {
        kind: 'board',
        fid: fidM ? fidM[1] : undefined,
        stid: stidM ? stidM[1] : undefined,
      };
    }
  }

  return null;
}

function convertHtmlListsToBbCode(input: string): string {
  if (!/<\/?(?:ul|ol|li)\b/i.test(input)) return input;
  let depth = 0;
  let out = '';
  const tagRe = /<(\/?)(ul|ol|li)\b[^>]*>/gi;
  let lastIdx = 0;
  let m: RegExpExecArray | null;

  while ((m = tagRe.exec(input)) !== null) {
    out += input.slice(lastIdx, m.index);
    lastIdx = tagRe.lastIndex;
    const isClose = m[1] === '/';
    const tag = m[2].toLowerCase();

    if (tag === 'ul' || tag === 'ol') {
      if (!isClose) {
        if (depth === 0) out += '\n[list]';
        depth += 1;
      } else if (depth > 0) {
        depth -= 1;
        if (depth === 0) out += '[/list]\n';
      }
    } else if (tag === 'li') {
      if (!isClose) {
        if (depth === 0) {
          out += '\n• ';
        } else {
          out += '[*]';
        }
      }
    }
  }

  out += input.slice(lastIdx);
  if (depth > 0) {
    out += '[/list]\n';
  }
  return out;
}

/**
 * Linear O(N) stack-based HTML paired tag rewriter.
 * Avoids catastrophic backtracking on unclosed or deeply nested HTML tags.
 */
function replaceHtmlPairsLinear(
  input: string,
  tagPattern: string,
  format: (attrs: string, inner: string, tagName: string) => string
): string {
  const lastGt = input.lastIndexOf('>');
  if (lastGt === -1 || !input.includes('</')) return input;
  const scanTarget = input.slice(0, lastGt + 1);
  const trailing = input.slice(lastGt + 1);

  const closeCheck = new RegExp(`<\\/(?:${tagPattern})\\s*>`, 'i');
  if (!closeCheck.test(scanTarget)) return input;

  // Disjoint \s+ and [^>\s] prevents quadratic NFA backtracking on unclosed tags with spaces.
  const tokenRe = new RegExp(`<(\\/)?(${tagPattern})(?:\\s+([^>\\s][^>]*)?)?>`, 'gi');
  const stack: Array<{ tag: string; attrs: string; outStart: number; contentStart: number }> = [];
  let out = '';
  let lastIdx = 0;
  let m: RegExpExecArray | null;

  while ((m = tokenRe.exec(scanTarget)) !== null) {
    out += scanTarget.slice(lastIdx, m.index);
    lastIdx = tokenRe.lastIndex;
    const isClose = Boolean(m[1]);
    const tag = m[2].toLowerCase();
    const attrs = m[3] || '';

    if (!isClose) {
      if (m[0].endsWith('/>')) continue;
      const outStart = out.length;
      out += m[0];
      stack.push({ tag, attrs, outStart, contentStart: out.length });
    } else {
      let matchIdx = -1;
      for (let k = stack.length - 1; k >= 0; k--) {
        if (stack[k].tag === tag) {
          matchIdx = k;
          break;
        }
      }
      if (matchIdx === -1) {
        out += m[0];
        continue;
      }
      const entry = stack[matchIdx];
      stack.length = matchIdx;
      const inner = out.slice(entry.contentStart);
      out = out.slice(0, entry.outStart) + format(entry.attrs, inner, tag);
    }
  }

  out += scanTarget.slice(lastIdx) + trailing;
  return out;
}

/**
 * Protect non-nested [code]...[/code] blocks using a linear scan and collision-proof nonce.
 */
function protectBbCodeBlocks(
  input: string,
  nonce: string,
  codeBlocks: string[]
): string {
  const lower = toAsciiLower(input);
  if (!lower.includes('[code')) return input;

  const openRe = /\[code(?:=[^\]]*)?\]/gi;
  let out = '';
  let pos = 0;
  let m: RegExpExecArray | null;
  while ((m = openRe.exec(input)) !== null) {
    const afterOpen = m.index + m[0].length;
    const closeIdx = lower.indexOf('[/code]', afterOpen);
    if (closeIdx === -1) break;
    const closeEnd = closeIdx + '[/code]'.length;
    out += input.slice(pos, m.index);
    const idx = codeBlocks.length;
    codeBlocks.push(input.slice(m.index, closeEnd));
    out += `${nonce}${idx}${nonce}`;
    pos = closeEnd;
    openRe.lastIndex = pos;
  }
  out += input.slice(pos);
  return out;
}

/**
 * Protect non-nested HTML <pre>...</pre> or <code>...</code> blocks before HTML tag conversion
 * so literal HTML inside code blocks stays intact.
 */
function protectHtmlCodeTag(
  input: string,
  tagName: 'pre' | 'code',
  nonce: string,
  codeBlocks: string[],
  wrapNewlines: boolean
): string {
  const lower = toAsciiLower(input);
  const closeToken = `</${tagName}>`;
  if (!lower.includes(`<${tagName}`) || !lower.includes(closeToken)) return input;

  const openRe = new RegExp(`<${tagName}\\b[^>]*>`, 'gi');
  let out = '';
  let pos = 0;
  let m: RegExpExecArray | null;
  while ((m = openRe.exec(input)) !== null) {
    const afterOpen = m.index + m[0].length;
    const closeIdx = lower.indexOf(closeToken, afterOpen);
    if (closeIdx === -1) break;
    const closeEnd = closeIdx + closeToken.length;
    const inner = input.slice(afterOpen, closeIdx);
    out += input.slice(pos, m.index);
    const idx = codeBlocks.length;
    codeBlocks.push(wrapNewlines ? `\n[code]${inner}[/code]\n` : `[code]${inner}[/code]`);
    out += `${nonce}${idx}${nonce}`;
    pos = closeEnd;
    openRe.lastIndex = pos;
  }
  out += input.slice(pos);
  return out;
}

/**
 * Linear O(N) rewriter for single-line [h]...[/h] headings (eliminates ReDoS on repeated unclosed [h]).
 */
function replaceShortHeadingTagsLinear(input: string): string {
  const lower = toAsciiLower(input);
  if (!lower.includes('[h]') || !lower.includes('[/h]')) return input;

  let out = '';
  let pos = 0;
  while (pos < input.length) {
    const openIdx = lower.indexOf('[h]', pos);
    if (openIdx === -1) {
      out += input.slice(pos);
      break;
    }
    const afterOpen = openIdx + 3;
    const closeIdx = lower.indexOf('[/h]', afterOpen);
    if (closeIdx === -1) {
      out += input.slice(pos);
      break;
    }
    const nlIdx = input.indexOf('\n', afterOpen);
    if (nlIdx !== -1 && nlIdx < closeIdx) {
      // No [/h] exists on this line before the newline; skip past newline in O(1)
      out += input.slice(pos, nlIdx + 1);
      pos = nlIdx + 1;
      continue;
    }
    out += input.slice(pos, openIdx);
    const trimmed = input.slice(afterOpen, closeIdx).trim();
    if (trimmed) {
      out += `[heading]${trimmed}[/heading]`;
    }
    pos = closeIdx + 4;
  }
  return out;
}

function normalizeNgaHtmlToBbCode(input: string): string {
  // Generate a collision-proof nonce guaranteed not to occur anywhere in input
  let nonce = `\uE000NGACODE_${Math.random().toString(36).slice(2, 10)}\uE001`;
  while (input.includes(nonce)) {
    nonce = `\uE000NGACODE_${Math.random().toString(36).slice(2, 10)}_${Date.now().toString(36)}\uE001`;
  }

  // Protect [code], <pre>, and <code> upfront so literal HTML inside them is never mangled
  const codeBlocks: string[] = [];
  let text = input.replace(/\r\n/g, '\n');
  text = protectBbCodeBlocks(text, nonce, codeBlocks);
  text = protectHtmlCodeTag(text, 'pre', nonce, codeBlocks, true);
  text = protectHtmlCodeTag(text, 'code', nonce, codeBlocks, false);

  text = convertHtmlListsToBbCode(text);

  text = text
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<hr\b[^>]*\/?>/gi, '\n[hr]\n')
    // Strip table structural wrappers that NGA app_api emits around rows
    .replace(/<\/?(?:tbody|thead|tfoot)\b[^>]*>/gi, '');

  text = replaceHtmlPairsLinear(text, 'colgroup', () => '');

  // Convert HTML <table>/<tr>/<td>/<th> emitted by app_api.php back to BBCode
  text = text
    .replace(/<table\b[^>]*>/gi, '[table]')
    .replace(/<\/table\s*>/gi, '[/table]')
    .replace(/<tr\b[^>]*>/gi, '[tr]')
    .replace(/<\/tr\s*>/gi, '[/tr]')
    .replace(/<(?:td|th)\b([^>]*)>/gi, (_, attrs: string) => {
      const colM = attrs.match(/(?:^|\s)colspan\s*=\s*["']?(\d+)["']?/i);
      const wM = attrs.match(/(?:^|[\s;"'])width\s*[:=]\s*["']?(\d+)%?["']?(?=[\s;"']|$)/i);
      if (colM && wM) return `[td colspan=${colM[1]} width=${wM[1]}]`;
      if (colM) return `[td colspan=${colM[1]}]`;
      if (wM) return `[td${wM[1]}]`;
      return '[td]';
    })
    .replace(/<\/(?:td|th)\s*>/gi, '[/td]')
    .replace(/<img\b([^>]*)>/gi, (full, attrs: string) => {
      const srcM = attrs.match(/(?:^|\s)src\s*=\s*(?:"([^"]+)"|'([^']+)')/i);
      const src = srcM?.[1] || srcM?.[2];
      return src ? `[img]${src}[/img]` : full;
    });

  // Linear stack-based conversions for paired HTML tags (ReDoS-safe)
  text = replaceHtmlPairsLinear(text, 'h[1-6]', (_, inner) => {
    const trimmed = inner.trim();
    return trimmed ? `\n[heading]${trimmed}[/heading]\n` : '';
  });
  text = replaceHtmlPairsLinear(text, 'blockquote', (_, inner) => `\n[quote]${inner}[/quote]\n`);
  text = replaceHtmlPairsLinear(text, 'center', (_, inner) => `\n[align=center]${inner}[/align]\n`);
  text = replaceHtmlPairsLinear(text, 'b|strong', (_, inner) => `[b]${inner}[/b]`);
  text = replaceHtmlPairsLinear(text, 'i|em', (_, inner) => `[i]${inner}[/i]`);
  text = replaceHtmlPairsLinear(text, 'u', (_, inner) => `[u]${inner}[/u]`);
  text = replaceHtmlPairsLinear(text, 'del|s', (_, inner) => `[del]${inner}[/del]`);
  text = replaceHtmlPairsLinear(text, 'a', (attrs, inner) => {
    const hrefM = attrs.match(/(?:^|\s)href\s*=\s*(?:"([^"]+)"|'([^']+)')/i);
    const href = hrefM?.[1] || hrefM?.[2];
    return href ? `[url=${href}]${inner}[/url]` : inner;
  });
  text = replaceHtmlPairsLinear(text, 'font', (attrs, inner) => {
    const colorM = attrs.match(/(?:^|\s)color\s*=\s*["']?([^"'\s>]+)["']?/i);
    return colorM?.[1] ? `[color=${colorM[1]}]${inner}[/color]` : inner;
  });
  text = replaceHtmlPairsLinear(text, 'span', (attrs, inner) => {
    const classM = attrs.match(/(?:^|\s)class\s*=\s*(?:"([^"]+)"|'([^']+)')/i);
    const classVal = classM?.[1] || classM?.[2];
    if (classVal) {
      const tokens = classVal.toLowerCase().split(/\s+/);
      const colorToken = tokens.find((t) =>
        Object.prototype.hasOwnProperty.call(SAFE_COLOR_MAP, t)
      );
      if (colorToken) {
        return `[color=${colorToken}]${inner}[/color]`;
      }
    }
    const styleM = attrs.match(/(?:^|\s)style\s*=\s*(?:"([^"]+)"|'([^']+)')/i);
    const styleVal = styleM?.[1] || styleM?.[2];
    if (styleVal) {
      const styleColorM = styleVal.match(/(?:^|;|\s)color\s*:\s*([^;"'\s]+)/i);
      if (styleColorM?.[1]) {
        return `[color=${styleColorM[1]}]${inner}[/color]`;
      }
      const styleSizeM = styleVal.match(/(?:^|;|\s)font-size\s*:\s*(\d+)%/i);
      if (styleSizeM?.[1]) {
        return `[size=${styleSizeM[1]}%]${inner}[/size]`;
      }
    }
    return inner;
  });

  // Strip stray block/inline wrapper tags emitted by app_api.php
  text = replaceShortHeadingTagsLinear(
    text.replace(/<\/?(?:font|div|p|span|sub|sup|dl|dt|dd)\b[^>]*>/gi, '')
  )
    .replace(/^====+[ \t]*$/gm, '[hr]')
    .replace(/^===([^\n=][^\n]*?)===[ \t]*$/gm, '[heading]$1[/heading]');

  // Restore protected code blocks iteratively (up to 4 passes) so nested code wrappers
  // like <pre>[code]...[/code]</pre> never leak raw nonce placeholders.
  if (codeBlocks.length > 0) {
    for (let pass = 0; pass < 4 && text.includes(nonce); pass++) {
      const parts = text.split(nonce);
      if (parts.length <= 1) break;
      let restored = parts[0];
      for (let i = 1; i < parts.length; i += 2) {
        const idx = Number(parts[i]);
        restored += Number.isInteger(idx) && idx >= 0 && idx < codeBlocks.length ? codeBlocks[idx] : '';
        if (i + 1 < parts.length) {
          restored += parts[i + 1];
        }
      }
      text = restored;
    }
  }
  return text;
}

/**
 * Split a [list]...[/list] body on top-level [*] markers only, preserving nested [list]
 * blocks and skipping [code]...[/code] content.
 */
function splitTopLevelListItems(inner: string): string[] {
  const lower = toAsciiLower(inner);
  const codeRanges = findCodeRanges(lower);
  const tokenRe = /\[(\/)?list(?:=[^\]]*)?\]|\[\*\]/gi;

  const items: string[] = [];
  let listDepth = 0;
  let segStart = 0;
  let codeIdx = 0;
  let m: RegExpExecArray | null;

  while ((m = tokenRe.exec(inner)) !== null) {
    const pos = m.index;
    while (codeIdx < codeRanges.length && codeRanges[codeIdx][1] <= pos) {
      codeIdx += 1;
    }
    if (codeIdx < codeRanges.length && pos >= codeRanges[codeIdx][0]) {
      tokenRe.lastIndex = codeRanges[codeIdx][1];
      continue;
    }

    const tok = m[0];
    if (tok === '[*]') {
      if (listDepth === 0) {
        const chunk = inner.slice(segStart, pos).trim();
        if (chunk) items.push(chunk);
        segStart = pos + tok.length;
      }
    } else if (m[1]) {
      if (listDepth > 0) listDepth -= 1;
    } else {
      listDepth += 1;
    }
  }

  const tail = inner.slice(segStart).trim();
  if (tail) items.push(tail);
  return items;
}

/**
 * Extract top-level [tr]...[/tr] or [td...]...[/td] blocks while properly tracking nested
 * [table] and same-tag depth and skipping [code]...[/code] blocks.
 */
function extractTopLevelTableBlocks(
  inner: string,
  tagName: 'tr' | 'td'
): Array<{ attr: string; body: string }> {
  const lower = toAsciiLower(inner);
  const codeRanges = findCodeRanges(lower);
  const tokenRe =
    tagName === 'tr'
      ? /\[(\/)?(table|tr)(?:(?=\])|([^\]]*))\]/gi
      : /\[(\/)?(table|td)(?:(?=\])|([^\]]*))\]/gi;

  const results: Array<{ attr: string; body: string }> = [];
  let tableDepth = 0;
  let targetDepth = 0;
  let openAttr = '';
  let bodyStart = -1;
  let codeIdx = 0;
  let m: RegExpExecArray | null;

  while ((m = tokenRe.exec(inner)) !== null) {
    const pos = m.index;
    while (codeIdx < codeRanges.length && codeRanges[codeIdx][1] <= pos) {
      codeIdx += 1;
    }
    if (codeIdx < codeRanges.length && pos >= codeRanges[codeIdx][0]) {
      tokenRe.lastIndex = codeRanges[codeIdx][1];
      continue;
    }

    const isClose = Boolean(m[1]);
    const name = m[2].toLowerCase();
    const attr = m[3] || '';

    // Ensure tag name boundary (avoid matching e.g. [transparent] as [tr] or [tdfoo] as [td])
    if (isClose) {
      if (attr.trim() !== '') continue;
    } else if (attr) {
      const firstCh = attr[0];
      if (name === 'td') {
        if (!/[\s=\d]/.test(firstCh)) continue;
      } else if (!/[\s=]/.test(firstCh)) {
        continue;
      }
    }

    if (name === 'table') {
      if (!isClose) tableDepth += 1;
      else if (tableDepth > 0) tableDepth -= 1;
      continue;
    }

    // Only match top-level rows/cells belonging to the current table (tableDepth === 0)
    if (tableDepth > 0) continue;

    if (!isClose) {
      if (targetDepth === 0) {
        openAttr = attr;
        bodyStart = pos + m[0].length;
      }
      targetDepth += 1;
    } else if (targetDepth > 0) {
      targetDepth -= 1;
      if (targetDepth === 0 && bodyStart !== -1) {
        results.push({
          attr: openAttr,
          body: inner.slice(bodyStart, pos),
        });
        bodyStart = -1;
      }
    }
  }

  return results;
}

function parseBbCodeInternal(
  raw: string,
  attachBase: string,
  depth: number,
  budget: ParseBudget
): BbNode[] {
  if (!raw) return [];
  if (depth >= MAX_DEPTH || budget.steps >= budget.maxSteps) {
    return [{ type: 'text', text: normalizeTextChunk(raw) }];
  }

  const text = depth === 0 ? normalizeNgaHtmlToBbCode(raw) : raw.replace(/\r\n/g, '\n');
  const textLower = toAsciiLower(text);
  const codeRanges = findCodeRanges(textLower);
  const closeIndex = buildTagCloseIndex(text, textLower, codeRanges, budget);

  const nodes: BbNode[] = [];
  let cursor = 0;

  while (cursor < text.length) {
    budget.steps += 1;
    if (budget.steps > budget.maxSteps) {
      pushTextWithBreaks(nodes, text.slice(cursor));
      break;
    }

    const openIdx = text.indexOf('[', cursor);
    if (openIdx === -1) {
      pushTextWithBreaks(nodes, text.slice(cursor));
      break;
    }

    if (openIdx > cursor) {
      pushTextWithBreaks(nodes, text.slice(cursor, openIdx));
    }

    const closeBracket = text.indexOf(']', openIdx);
    if (closeBracket === -1) {
      pushTextWithBreaks(nodes, text.slice(openIdx));
      break;
    }

    const tagContent = text.slice(openIdx + 1, closeBracket);

    // Self-closing [hr]
    if (tagContent.toLowerCase() === 'hr') {
      nodes.push({ type: 'hr' });
      cursor = closeBracket + 1;
      continue;
    }

    // Smile tag: [s:ac:blink], [s:a2:那个&hellip;], or [s:1]
    if (/^s:/i.test(tagContent)) {
      const code = unescapeNgaHtml(tagContent.slice(2));
      const smile = resolveNgaSmileUrl(code);
      if (smile) {
        nodes.push({
          type: 'smile',
          url: smile.url,
          code: `[${tagContent}]`,
          label: smile.label,
        });
      } else {
        nodes.push({ type: 'text', text: `[${tagContent}]` });
      }
      cursor = closeBracket + 1;
      continue;
    }

    // Lexer-stage NGA reply header recognition:
    // [b]Reply to [pid=123,456,1]Reply[/pid] Post by [uid=789]Name[/uid] (2026-12-01 12:00)[/b]
    // Parsed directly without synthetic pseudo-tags (unspoofable, URIError-free, skips [code]).
    if (tagContent.toLowerCase() === 'b') {
      REPLY_HEADER_RE.lastIndex = openIdx;
      const hdrMatch = REPLY_HEADER_RE.exec(text);
      if (hdrMatch) {
        nodes.push({
          type: 'replyHeader',
          pid: Number(hdrMatch[1]),
          tid: hdrMatch[2] ? Number(hdrMatch[2]) : undefined,
          uid: Number(hdrMatch[3]),
          author: normalizeTextChunk(hdrMatch[4] || ''),
          time: hdrMatch[5] ? normalizeTextChunk(hdrMatch[5]) : undefined,
        });
        cursor = REPLY_HEADER_RE.lastIndex;
        continue;
      }
    }

    // Match opening tag name + optional =attr
    const tagMatch = tagContent.match(/^([a-zA-Z0-9_]+)(?:=([\s\S]*))?$/);
    if (!tagMatch) {
      nodes.push({ type: 'text', text: '[' });
      cursor = openIdx + 1;
      continue;
    }

    const rawTagName = tagMatch[1].toLowerCase();
    const attr = tagMatch[2];

    if (!SUPPORTED_PAIR_TAGS.has(rawTagName)) {
      nodes.push({ type: 'text', text: text.slice(openIdx, closeBracket + 1) });
      cursor = closeBracket + 1;
      continue;
    }

    let closing: CloseSpan | undefined;
    if (rawTagName === 'code') {
      // [code] is non-nested: match the first literal [/code]
      const closeStart = textLower.indexOf('[/code]', closeBracket + 1);
      if (closeStart !== -1) {
        closing = { closeStart, closeEnd: closeStart + '[/code]'.length };
      }
    } else {
      closing = closeIndex.get(closeBracket + 1);
    }

    if (!closing) {
      nodes.push({ type: 'text', text: text.slice(openIdx, closeBracket + 1) });
      cursor = closeBracket + 1;
      continue;
    }

    const inner = text.slice(closeBracket + 1, closing.closeStart);
    cursor = closing.closeEnd;

    switch (rawTagName) {
      case 'b':
        nodes.push({
          type: 'bold',
          children: parseBbCodeInternal(inner, attachBase, depth + 1, budget),
        });
        break;
      case 'i':
        nodes.push({
          type: 'italic',
          children: parseBbCodeInternal(inner, attachBase, depth + 1, budget),
        });
        break;
      case 'u':
        nodes.push({
          type: 'underline',
          children: parseBbCodeInternal(inner, attachBase, depth + 1, budget),
        });
        break;
      case 'del':
      case 's':
        nodes.push({
          type: 'del',
          children: parseBbCodeInternal(inner, attachBase, depth + 1, budget),
        });
        break;
      case 'color':
        nodes.push({
          type: 'color',
          color: normalizeBbColor(attr || ''),
          children: parseBbCodeInternal(inner, attachBase, depth + 1, budget),
        });
        break;
      case 'size': {
        const num = parseFloat((attr || '100').replace('%', ''));
        const scale = Number.isFinite(num)
          ? attr?.includes('%')
            ? Math.max(0.75, Math.min(1.6, num / 100))
            : Math.max(0.75, Math.min(1.6, num / 14))
          : 1;
        nodes.push({
          type: 'size',
          scale,
          children: parseBbCodeInternal(inner, attachBase, depth + 1, budget),
        });
        break;
      }
      case 'align': {
        const a = (attr || 'left').trim().toLowerCase();
        const align = a === 'center' || a === 'right' ? a : 'left';
        nodes.push({
          type: 'align',
          align,
          children: parseBbCodeInternal(inner, attachBase, depth + 1, budget),
        });
        break;
      }
      case 'heading':
        nodes.push({
          type: 'heading',
          children: parseBbCodeInternal(inner, attachBase, depth + 1, budget),
        });
        break;
      case 'quote': {
        const cleanedInner = inner.replace(/^\n+|\n+$/g, '');
        nodes.push({
          type: 'quote',
          children: parseBbCodeInternal(cleanedInner, attachBase, depth + 1, budget),
        });
        break;
      }
      case 'collapse': {
        const title = attr ? normalizeTextChunk(attr) : '点击展开折叠内容';
        const cleanedInner = inner.replace(/^\n+|\n+$/g, '');
        nodes.push({
          type: 'collapse',
          title,
          children: parseBbCodeInternal(cleanedInner, attachBase, depth + 1, budget),
        });
        break;
      }
      case 'img': {
        const resolved = resolveImageUrl(inner, attachBase);
        if (resolved) {
          nodes.push({ type: 'img', url: resolved });
        } else if (inner.trim()) {
          nodes.push({ type: 'text', text: normalizeTextChunk(inner.trim()) });
        }
        break;
      }
      case 'url': {
        const safeHref = sanitizeBbLinkHref(attr || inner);
        if (safeHref) {
          const children = attr
            ? parseBbCodeInternal(inner, attachBase, depth + 1, budget)
            : [{ type: 'text', text: safeHref } as BbNode];
          nodes.push({ type: 'url', href: safeHref, children });
        } else if (attr) {
          nodes.push(...parseBbCodeInternal(inner, attachBase, depth + 1, budget));
        } else if (inner.trim()) {
          nodes.push({ type: 'text', text: normalizeTextChunk(inner.trim()) });
        }
        break;
      }
      case 'tid': {
        const tidNum = Number((attr || inner).split(',')[0]);
        if (Number.isFinite(tidNum) && tidNum > 0) {
          nodes.push({
            type: 'tid',
            tid: tidNum,
            label: normalizeTextChunk(inner) || `主题 #${tidNum}`,
          });
        } else {
          nodes.push({ type: 'text', text: normalizeTextChunk(inner) });
        }
        break;
      }
      case 'pid': {
        const parts = (attr || inner).split(',');
        const pidNum = Number(parts[0]);
        const tidNum = parts[1] ? Number(parts[1]) : undefined;
        if (Number.isFinite(pidNum) && pidNum > 0) {
          nodes.push({
            type: 'pid',
            pid: pidNum,
            tid: tidNum && Number.isFinite(tidNum) ? tidNum : undefined,
            label: normalizeTextChunk(inner) || `回复 #${pidNum}`,
          });
        } else {
          nodes.push({ type: 'text', text: normalizeTextChunk(inner) });
        }
        break;
      }
      case 'uid': {
        const uidNum = Number(attr || inner);
        nodes.push({
          type: 'uid',
          uid: Number.isFinite(uidNum) ? uidNum : 0,
          label: normalizeTextChunk(inner),
        });
        break;
      }
      case 'code':
        nodes.push({ type: 'code', code: normalizeTextChunk(inner.replace(/^\n+|\n+$/g, '')) });
        break;
      case 'list': {
        const rawItems = splitTopLevelListItems(inner);
        nodes.push({
          type: 'list',
          items: rawItems.map((item) => parseBbCodeInternal(item, attachBase, depth + 1, budget)),
        });
        break;
      }
      case 'table': {
        const rows: BbTableCell[][] = [];
        const trBlocks = extractTopLevelTableBlocks(inner, 'tr');
        for (const tr of trBlocks) {
          const cells: BbTableCell[] = [];
          const tdBlocks = extractTopLevelTableBlocks(tr.body, 'td');
          for (const td of tdBlocks) {
            const tdAttr = td.attr.trim();
            const cellBody = td.body.replace(/^\n+|\n+$/g, '');
            const colspanM = tdAttr.match(/(?:^|\s)colspan\s*=\s*(\d+)/i);
            const widthM =
              tdAttr.match(/(?:^|\s)width\s*=\s*(\d+)/i) || tdAttr.match(/^=?(\d{1,3})$/);
            const colspan = colspanM ? Math.max(1, Math.min(8, Number(colspanM[1]) || 1)) : 1;
            const widthWeight = widthM
              ? Math.max(5, Math.min(100, Number(widthM[1]) || 0))
              : undefined;
            cells.push({
              colspan,
              widthWeight,
              children: parseBbCodeInternal(cellBody, attachBase, depth + 1, budget),
            });
          }
          if (cells.length > 0) {
            rows.push(cells);
          }
        }
        if (rows.length > 0) {
          nodes.push({ type: 'table', rows });
        } else {
          nodes.push(...parseBbCodeInternal(inner, attachBase, depth + 1, budget));
        }
        break;
      }
      case 'flash': {
        const safeHref = sanitizeBbLinkHref(inner);
        if (safeHref) {
          nodes.push({
            type: 'url',
            href: safeHref,
            children: [{ type: 'text', text: `[多媒体链接] ${safeHref}` }],
          });
        } else if (inner.trim()) {
          nodes.push({ type: 'text', text: normalizeTextChunk(inner.trim()) });
        }
        break;
      }
    }
  }

  return nodes;
}

export function parseBbCode(raw: string, attachBase = 'img.nga.cn/attachments', depth = 0): BbNode[] {
  if (!raw) return [];
  const budget: ParseBudget = {
    steps: 0,
    maxSteps: Math.min(MAX_PARSE_STEPS, Math.max(20_000, raw.length * 8)),
  };
  return parseBbCodeInternal(raw, attachBase, depth, budget);
}

function pushTextWithBreaks(nodes: BbNode[], chunk: string) {
  if (!chunk) return;
  const parts = chunk.split('\n');
  for (let i = 0; i < parts.length; i++) {
    if (parts[i]) {
      nodes.push({ type: 'text', text: normalizeTextChunk(parts[i]) });
    }
    if (i < parts.length - 1) {
      nodes.push({ type: 'br' });
    }
  }
}

export function extractImagesFromBbNodes(nodes: BbNode[]): string[] {
  const urls: string[] = [];
  const walk = (list: BbNode[]) => {
    for (const n of list) {
      if (n.type === 'img') urls.push(n.url);
      else if ('children' in n && Array.isArray(n.children)) walk(n.children);
      else if (n.type === 'list') n.items.forEach(walk);
      else if (n.type === 'table') n.rows.forEach((row) => row.forEach((cell) => walk(cell.children)));
    }
  };
  walk(nodes);
  return urls;
}

function stripNestedBbBlock(input: string, tagName: string): string {
  const lower = toAsciiLower(input);
  if (!lower.includes(`[${tagName}`)) return input;
  const tokenRe = new RegExp(`\\[(\\/)?${tagName}(?:=[^\\]]*)?\\]`, 'gi');
  let depth = 0;
  let outerStart = -1;
  let out = '';
  let lastIdx = 0;
  let m: RegExpExecArray | null;

  while ((m = tokenRe.exec(input)) !== null) {
    if (!m[1]) {
      if (depth === 0) {
        out += input.slice(lastIdx, m.index);
        outerStart = m.index;
      }
      depth += 1;
    } else if (depth > 0) {
      depth -= 1;
      if (depth === 0) {
        lastIdx = tokenRe.lastIndex;
        outerStart = -1;
      }
    }
  }

  if (depth === 0) {
    out += input.slice(lastIdx);
  } else if (outerStart !== -1) {
    // Unclosed tag: keep remaining content so text is not swallowed
    out += input.slice(outerStart);
  }
  return out;
}

function replaceImgBlocksLinear(input: string): string {
  const lower = toAsciiLower(input);
  if (!lower.includes('[img]')) return input;
  let out = '';
  let pos = 0;
  while (pos < input.length) {
    const start = lower.indexOf('[img]', pos);
    if (start === -1) {
      out += input.slice(pos);
      break;
    }
    const end = lower.indexOf('[/img]', start + 5);
    if (end === -1) {
      out += input.slice(pos);
      break;
    }
    out += input.slice(pos, start) + '[图片]';
    pos = end + 6;
  }
  return out;
}

/**
 * Linear O(N) removal of NGA reply headers for plain-text preview (eliminates ReDoS).
 */
function stripReplyHeadersLinear(input: string): string {
  let text = input;

  // Pass 1: [b]Reply to [pid=...]Reply|Topic[/pid]...[/b]
  const lower1 = toAsciiLower(text);
  const boldPrefix = '[b]reply to [pid=';
  if (lower1.includes(boldPrefix) && lower1.includes('[/b]')) {
    let out = '';
    let pos = 0;
    while (pos < text.length) {
      const start = lower1.indexOf(boldPrefix, pos);
      if (start === -1) {
        out += text.slice(pos);
        break;
      }
      const pidClose = text.indexOf(']', start + boldPrefix.length);
      if (pidClose === -1) {
        out += text.slice(pos);
        break;
      }
      if (pidClose === start + boldPrefix.length) {
        out += text.slice(pos, pidClose + 1);
        pos = pidClose + 1;
        continue;
      }
      const afterBracket = pidClose + 1;
      if (
        !lower1.startsWith('reply[/pid]', afterBracket) &&
        !lower1.startsWith('topic[/pid]', afterBracket)
      ) {
        out += text.slice(pos, afterBracket);
        pos = afterBracket;
        continue;
      }
      const afterPid = afterBracket + 11;
      const closeB = lower1.indexOf('[/b]', afterPid);
      if (closeB === -1) {
        out += text.slice(pos);
        break;
      }
      out += text.slice(pos, start);
      pos = closeB + 4;
    }
    text = out;
  }

  // Pass 2: bare Reply to [pid=...]Reply|Topic[/pid] Post by [uid=...]...[/uid] (...)
  const lower2 = toAsciiLower(text);
  const barePrefix = 'reply to [pid=';
  if (lower2.includes(barePrefix)) {
    let out = '';
    let pos = 0;
    while (pos < text.length) {
      const start = lower2.indexOf(barePrefix, pos);
      if (start === -1) {
        out += text.slice(pos);
        break;
      }
      const pidClose = text.indexOf(']', start + barePrefix.length);
      if (pidClose === -1) {
        out += text.slice(pos);
        break;
      }
      if (pidClose === start + barePrefix.length) {
        out += text.slice(pos, pidClose + 1);
        pos = pidClose + 1;
        continue;
      }
      const afterBracket = pidClose + 1;
      if (
        !lower2.startsWith('reply[/pid]', afterBracket) &&
        !lower2.startsWith('topic[/pid]', afterBracket)
      ) {
        out += text.slice(pos, afterBracket);
        pos = afterBracket;
        continue;
      }
      const afterPid = afterBracket + 11;
      const postByPrefix = ' post by [uid=';
      if (!lower2.startsWith(postByPrefix, afterPid)) {
        out += text.slice(pos, afterPid);
        pos = afterPid;
        continue;
      }
      const uidValStart = afterPid + postByPrefix.length;
      const uidClose = text.indexOf(']', uidValStart);
      if (uidClose === -1) {
        out += text.slice(pos);
        break;
      }
      const uidVal = text.slice(uidValStart, uidClose);
      if (!/^-?\d+$/.test(uidVal)) {
        out += text.slice(pos, uidClose + 1);
        pos = uidClose + 1;
        continue;
      }
      const afterUidOpen = uidClose + 1;
      // Scan forward to the very first '[' so the loop stays strictly O(N) even with
      // repeated unclosed Reply-to prefixes before a trailing [/uid].
      const firstBracket = text.indexOf('[', afterUidOpen);
      if (firstBracket === -1) {
        out += text.slice(pos);
        break;
      }
      if (!lower2.startsWith('[/uid]', firstBracket)) {
        out += text.slice(pos, firstBracket);
        pos = firstBracket;
        continue;
      }
      let endPos = firstBracket + 6;
      // Optional trailing timestamp in parentheses on the same line: " (2026-12-04 14:01)"
      let scan = endPos;
      while (scan < text.length && (text[scan] === ' ' || text[scan] === '\t')) {
        scan += 1;
      }
      if (scan < text.length && text[scan] === '(') {
        const parenClose = text.indexOf(')', scan + 1);
        const nlInParen = text.indexOf('\n', scan + 1);
        if (
          parenClose !== -1 &&
          parenClose > scan + 1 &&
          (nlInParen === -1 || nlInParen > parenClose)
        ) {
          endPos = parenClose + 1;
        }
      }
      out += text.slice(pos, start);
      pos = endPos;
    }
    text = out;
  }

  return text;
}

function truncateByCodePoints(text: string, maxLen: number): string {
  if (maxLen <= 0) return '';
  if (text.length <= maxLen) return text;
  const chars = Array.from(text);
  if (chars.length <= maxLen) return text;
  return chars.slice(0, maxLen).join('') + '…';
}

export function bbCodeToPlainPreview(raw: string, maxLen = 120): string {
  if (!raw) return '';
  // Strip real HTML tags BEFORE entity decoding so escaped angle brackets like
  // "Array&lt;string&gt;" and raw comparisons like "DPS < 5万 且 装等 > 620" stay intact.
  let withoutHtml = raw;
  const lastGt = raw.lastIndexOf('>');
  if (lastGt !== -1) {
    const head = raw.slice(0, lastGt + 1);
    const tail = raw.slice(lastGt + 1);
    withoutHtml =
      head
        .replace(/<br\s*\/?>/gi, ' ')
        .replace(/<\/?(?:p|div|li|tr|h[1-6]|blockquote|hr)(?:\s[^>]*|\/)?>/gi, ' ')
        .replace(/<\/?[a-zA-Z][a-zA-Z0-9-]*(?:\s[^>]*|\/)?>/g, '') + tail;
  }

  const withoutQuotes = stripNestedBbBlock(withoutHtml, 'quote');
  const withoutImages = replaceImgBlocksLinear(withoutQuotes);
  const withoutReplyHeaders = stripReplyHeadersLinear(withoutImages);
  const stripped = withoutReplyHeaders
    .replace(/\[s:([^\]]+)\]/gi, '[$1]')
    .replace(/\[\/?[a-zA-Z0-9_]+(?:=[^\]]*)?\]/g, '');

  const cleaned = unescapeNgaHtml(stripped).replace(/\s+/g, ' ').trim();
  return truncateByCodePoints(cleaned, maxLen);
}
