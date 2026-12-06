import { resolveNgaSmileUrl } from '../constants/smiles';
import { resolveImageUrl, unescapeNgaHtml } from './ngaJson';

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
  if (/^#[0-9a-f]{3,6}$/i.test(c)) return c;
  return SAFE_COLOR_MAP[c] || '#C0392B';
}

function normalizeTextChunk(raw: string): string {
  return unescapeNgaHtml(raw);
}

function findClosingTag(input: string, tagName: string, fromIdx: number): { closeStart: number; closeEnd: number } | null {
  const openRe = new RegExp(`\\[${tagName}(?:=[^\\]]*)?\\]`, 'gi');
  const closeRe = new RegExp(`\\[\\/${tagName}\\]`, 'gi');
  let depth = 1;
  let pos = fromIdx;

  while (pos < input.length) {
    openRe.lastIndex = pos;
    closeRe.lastIndex = pos;
    const nextOpen = openRe.exec(input);
    const nextClose = closeRe.exec(input);

    if (!nextClose) return null;
    if (nextOpen && nextOpen.index < nextClose.index) {
      depth += 1;
      pos = nextOpen.index + nextOpen[0].length;
    } else {
      depth -= 1;
      if (depth === 0) {
        return {
          closeStart: nextClose.index,
          closeEnd: nextClose.index + nextClose[0].length,
        };
      }
      pos = nextClose.index + nextClose[0].length;
    }
  }
  return null;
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

function normalizeNgaHtmlToBbCode(input: string): string {
  // Protect [code]...[/code] blocks so literal HTML pasted inside code stays untouched
  const codeBlocks: string[] = [];
  let text = input.replace(/\[code(?:=[^\]]*)?\][\s\S]*?\[\/code\]/gi, (match) => {
    const idx = codeBlocks.length;
    codeBlocks.push(match);
    return `__NGA_CODE_SLOT_${idx}__`;
  });

  text = convertHtmlListsToBbCode(text);

  text = text
    .replace(/\r\n/g, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<hr\b[^>]*\/?>/gi, '\n[hr]\n')
    // Strip table structural wrappers that NGA app_api emits around rows
    .replace(/<\/?(?:tbody|thead|tfoot)\b[^>]*>/gi, '')
    .replace(/<colgroup\b[^>]*>[\s\S]*?<\/colgroup>/gi, '')
    // Convert HTML <table>/<tr>/<td>/<th> emitted by app_api.php back to BBCode
    .replace(/<table\b[^>]*>/gi, '[table]')
    .replace(/<\/table>/gi, '[/table]')
    .replace(/<tr\b[^>]*>/gi, '[tr]')
    .replace(/<\/tr>/gi, '[/tr]')
    .replace(/<(?:td|th)\b([^>]*)>/gi, (_, attrs: string) => {
      const colM = attrs.match(/colspan\s*=\s*["']?(\d+)["']?/i);
      const wM = attrs.match(/width\s*[:=]\s*["']?(\d+)%?["']?/i);
      if (colM && wM) return `[td colspan=${colM[1]} width=${wM[1]}]`;
      if (colM) return `[td colspan=${colM[1]}]`;
      if (wM) return `[td${wM[1]}]`;
      return '[td]';
    })
    .replace(/<\/(?:td|th)>/gi, '[/td]')
    // Convert headings (<h4 class='subtitle'>...</h4>), stripping empty heading tags
    .replace(/<h[1-6]\b[^>]*>([\s\S]*?)<\/h[1-6]>/gi, (_, inner: string) => {
      const trimmed = inner.trim();
      return trimmed ? `\n[heading]${trimmed}[/heading]\n` : '';
    })
    // Convert basic inline formatting, quotes, code blocks & links
    .replace(/<blockquote\b[^>]*>([\s\S]*?)<\/blockquote>/gi, '\n[quote]$1[/quote]\n')
    .replace(/<center\b[^>]*>([\s\S]*?)<\/center>/gi, '\n[align=center]$1[/align]\n')
    .replace(/<pre\b[^>]*>([\s\S]*?)<\/pre>/gi, '\n[code]$1[/code]\n')
    .replace(/<code\b[^>]*>([\s\S]*?)<\/code>/gi, '[code]$1[/code]')
    .replace(/<(?:b|strong)\b[^>]*>([\s\S]*?)<\/(?:b|strong)>/gi, '[b]$1[/b]')
    .replace(/<(?:i|em)\b[^>]*>([\s\S]*?)<\/(?:i|em)>/gi, '[i]$1[/i]')
    .replace(/<u\b[^>]*>([\s\S]*?)<\/u>/gi, '[u]$1[/u]')
    .replace(/<(?:del|s)\b[^>]*>([\s\S]*?)<\/(?:del|s)>/gi, '[del]$1[/del]')
    .replace(/<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, '[url=$1]$2[/url]')
    .replace(/<img\b[^>]+src\s*=\s*["']([^"']+)["'][^>]*\/?>/gi, '[img]$1[/img]')
    .replace(/<font\b[^>]*color\s*=\s*["']?([^"'\s>]+)["']?[^>]*>([\s\S]*?)<\/font>/gi, '[color=$1]$2[/color]')
    .replace(/<\/?font\b[^>]*>/gi, '');

  // Iteratively convert innermost <span> tags (handles nested <span class="limegreen"> / style="color:...")
  for (let pass = 0; pass < 6; pass++) {
    let changed = false;
    text = text.replace(
      /<span\b([^>]*)>((?:(?!<span\b)[\s\S])*?)<\/span>/gi,
      (_, attrs: string, inner: string) => {
        changed = true;
        const classM = attrs.match(/class\s*=\s*["']([^"']+)["']/i);
        if (classM) {
          const tokens = classM[1].toLowerCase().split(/\s+/);
          const colorToken = tokens.find((t) => Boolean(SAFE_COLOR_MAP[t]));
          if (colorToken) {
            return `[color=${colorToken}]${inner}[/color]`;
          }
        }
        const styleColorM = attrs.match(/style\s*=\s*["'][^"']*color\s*:\s*([^;"'\s]+)/i);
        if (styleColorM) {
          return `[color=${styleColorM[1]}]${inner}[/color]`;
        }
        const styleSizeM = attrs.match(/style\s*=\s*["'][^"']*font-size\s*:\s*(\d+)%/i);
        if (styleSizeM) {
          return `[size=${styleSizeM[1]}%]${inner}[/size]`;
        }
        return inner;
      }
    );
    if (!changed) break;
  }

  // Strip stray block/inline wrapper tags emitted by app_api.php
  text = text
    .replace(/<\/?(?:div|p|span|sub|sup|dl|dt|dd)\b[^>]*>/gi, '')
    .replace(/\[h\]([\s\S]*?)\[\/h\]/gi, (_, inner: string) => {
      const trimmed = inner.trim();
      return trimmed ? `[heading]${trimmed}[/heading]` : '';
    })
    .replace(/^====+\s*$/gm, '[hr]')
    .replace(/^===(.+?)===\s*$/gm, '[heading]$1[/heading]');

  // Restore protected [code] blocks
  if (codeBlocks.length > 0) {
    text = text.replace(/__NGA_CODE_SLOT_(\d+)__/g, (_, idx) => codeBlocks[Number(idx)] ?? '');
  }
  return text;
}

export function parseBbCode(raw: string, attachBase = 'img.nga.cn/attachments', depth = 0): BbNode[] {
  if (!raw) return [];
  if (depth >= MAX_DEPTH) {
    return [{ type: 'text', text: normalizeTextChunk(raw) }];
  }

  let text = depth === 0 ? normalizeNgaHtmlToBbCode(raw) : raw.replace(/\r\n/g, '\n');

  // Normalize NGA reply prefix: [b]Reply to [pid=123,456,1]Reply[/pid] Post by [uid=789]Name[/uid] (2026-12-01 12:00)[/b]
  text = text.replace(
    /\[b\]Reply to \[pid=(\d+)(?:,(\d+))?(?:,\d+)?\](?:Reply|Topic)\[\/pid\] Post by \[uid=(-?\d+)\]([^\[]*?)\[\/uid\](?:\s*\(([^)]+)\))?\[\/b\]\n*/gi,
    (_, pid, tid, uid, author, time) =>
      `[__reply_hdr pid=${pid} tid=${tid || ''} uid=${uid} time=${encodeURIComponent(time || '')}]${encodeURIComponent(author)}[/__reply_hdr]`
  );

  const nodes: BbNode[] = [];
  let cursor = 0;

  while (cursor < text.length) {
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

    // Smile tag: [s:ac:blink] or [s:1]
    if (/^s:/i.test(tagContent)) {
      const code = tagContent.slice(2);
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

    // Match opening tag name + optional =attr
    const tagMatch = tagContent.match(/^([a-zA-Z0-9_]+)(?:=([\s\S]*))?$/);
    // Special internal reply header tag
    if (tagContent.startsWith('__reply_hdr ')) {
      const endTag = '[/__reply_hdr]';
      const endIdx = text.indexOf(endTag, closeBracket + 1);
      if (endIdx !== -1) {
        const innerAuthor = decodeURIComponent(text.slice(closeBracket + 1, endIdx));
        const pidM = tagContent.match(/pid=(\d+)/);
        const tidM = tagContent.match(/tid=(\d*)/);
        const uidM = tagContent.match(/uid=(-?\d+)/);
        const timeM = tagContent.match(/time=([^\]\s]*)/);
        nodes.push({
          type: 'replyHeader',
          pid: pidM ? Number(pidM[1]) : undefined,
          tid: tidM && tidM[1] ? Number(tidM[1]) : undefined,
          uid: uidM ? Number(uidM[1]) : undefined,
          author: normalizeTextChunk(innerAuthor),
          time: timeM && timeM[1] ? decodeURIComponent(timeM[1]) : undefined,
        });
        cursor = endIdx + endTag.length;
        continue;
      }
    }

    if (!tagMatch) {
      nodes.push({ type: 'text', text: '[' });
      cursor = openIdx + 1;
      continue;
    }

    const rawTagName = tagMatch[1].toLowerCase();
    const attr = tagMatch[2];

    const supported = new Set([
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

    if (!supported.has(rawTagName)) {
      nodes.push({ type: 'text', text: text.slice(openIdx, closeBracket + 1) });
      cursor = closeBracket + 1;
      continue;
    }

    const closing = findClosingTag(text, rawTagName, closeBracket + 1);
    if (!closing) {
      nodes.push({ type: 'text', text: text.slice(openIdx, closeBracket + 1) });
      cursor = closeBracket + 1;
      continue;
    }

    const inner = text.slice(closeBracket + 1, closing.closeStart);
    cursor = closing.closeEnd;

    switch (rawTagName) {
      case 'b':
        nodes.push({ type: 'bold', children: parseBbCode(inner, attachBase, depth + 1) });
        break;
      case 'i':
        nodes.push({ type: 'italic', children: parseBbCode(inner, attachBase, depth + 1) });
        break;
      case 'u':
        nodes.push({ type: 'underline', children: parseBbCode(inner, attachBase, depth + 1) });
        break;
      case 'del':
      case 's':
        nodes.push({ type: 'del', children: parseBbCode(inner, attachBase, depth + 1) });
        break;
      case 'color':
        nodes.push({
          type: 'color',
          color: normalizeBbColor(attr || ''),
          children: parseBbCode(inner, attachBase, depth + 1),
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
          children: parseBbCode(inner, attachBase, depth + 1),
        });
        break;
      }
      case 'align': {
        const a = (attr || 'left').trim().toLowerCase();
        const align = a === 'center' || a === 'right' ? a : 'left';
        nodes.push({
          type: 'align',
          align,
          children: parseBbCode(inner, attachBase, depth + 1),
        });
        break;
      }
      case 'heading':
        nodes.push({ type: 'heading', children: parseBbCode(inner, attachBase, depth + 1) });
        break;
      case 'quote': {
        const cleanedInner = inner.replace(/^\n+|\n+$/g, '');
        nodes.push({ type: 'quote', children: parseBbCode(cleanedInner, attachBase, depth + 1) });
        break;
      }
      case 'collapse': {
        const title = attr ? normalizeTextChunk(attr) : '点击展开折叠内容';
        const cleanedInner = inner.replace(/^\n+|\n+$/g, '');
        nodes.push({
          type: 'collapse',
          title,
          children: parseBbCode(cleanedInner, attachBase, depth + 1),
        });
        break;
      }
      case 'img': {
        const resolved = resolveImageUrl(inner, attachBase);
        if (resolved) {
          nodes.push({ type: 'img', url: resolved });
        }
        break;
      }
      case 'url': {
        const href = unescapeNgaHtml((attr || inner).trim());
        const children = attr
          ? parseBbCode(inner, attachBase, depth + 1)
          : [{ type: 'text', text: href } as BbNode];
        nodes.push({ type: 'url', href, children });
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
        const rawItems = inner
          .split(/\[\*\]/g)
          .map((x) => x.trim())
          .filter(Boolean);
        nodes.push({
          type: 'list',
          items: rawItems.map((item) => parseBbCode(item, attachBase, depth + 1)),
        });
        break;
      }
      case 'table': {
        const rows: BbTableCell[][] = [];
        const trRe = /\[tr[^\]]*\]([\s\S]*?)\[\/tr\]/gi;
        let trMatch: RegExpExecArray | null;
        while ((trMatch = trRe.exec(inner)) !== null) {
          const rowInner = trMatch[1];
          const cells: BbTableCell[] = [];
          const tdRe = /\[td([^\]]*)\]([\s\S]*?)\[\/td\]/gi;
          let tdMatch: RegExpExecArray | null;
          while ((tdMatch = tdRe.exec(rowInner)) !== null) {
            const tdAttr = (tdMatch[1] || '').trim();
            const cellBody = tdMatch[2].replace(/^\n+|\n+$/g, '');
            const colspanM = tdAttr.match(/colspan\s*=\s*(\d+)/i);
            const widthM =
              tdAttr.match(/width\s*=\s*(\d+)/i) || tdAttr.match(/^=?(\d{1,3})$/);
            const colspan = colspanM ? Math.max(1, Math.min(8, Number(colspanM[1]) || 1)) : 1;
            const widthWeight = widthM ? Math.max(5, Math.min(100, Number(widthM[1]) || 0)) : undefined;
            cells.push({
              colspan,
              widthWeight,
              children: parseBbCode(cellBody, attachBase, depth + 1),
            });
          }
          if (cells.length > 0) {
            rows.push(cells);
          }
        }
        if (rows.length > 0) {
          nodes.push({ type: 'table', rows });
        } else {
          nodes.push(...parseBbCode(inner, attachBase, depth + 1));
        }
        break;
      }
      case 'flash': {
        const href = unescapeNgaHtml(inner.trim());
        nodes.push({
          type: 'url',
          href,
          children: [{ type: 'text', text: `[多媒体链接] ${href}` }],
        });
        break;
      }
    }
  }

  return nodes;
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

export function bbCodeToPlainPreview(raw: string, maxLen = 120): string {
  const cleaned = unescapeNgaHtml(raw)
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<(?:b|\/b)>/gi, '')
    .replace(/\[quote\][\s\S]*?\[\/quote\]/gi, '')
    .replace(/\[b\]Reply to \[pid=[^\]]+\](?:Reply|Topic)\[\/pid\][\s\S]*?\[\/b\]/gi, '')
    .replace(/Reply to \[pid=[^\]]+\](?:Reply|Topic)\[\/pid\] Post by \[uid=-?\d+\][^\[]*\[\/uid\](?:\s*\([^)]+\))?/gi, '')
    .replace(/\[s:([^\]]+)\]/gi, '[$1]')
    .replace(/\[img\][\s\S]*?\[\/img\]/gi, '[图片]')
    .replace(/\[\/?[a-zA-Z0-9_]+(?:=[^\]]*)?\]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length <= maxLen) return cleaned;
  return cleaned.slice(0, maxLen) + '…';
}
