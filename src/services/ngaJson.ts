import { Buffer } from 'buffer';
import type { NgaSession, PrevPageLanding } from '../types/nga';
import { decodeGb18030 } from './gb18030';

const ANONY_T1 = '甲乙丙丁戊己庚辛壬癸子丑寅卯辰巳午未申酉戌亥';
const ANONY_T2 =
  '王李张刘陈杨黄吴赵周徐孙马朱胡林郭何高罗郑梁谢宋唐许邓冯韩曹曾彭萧蔡潘田董袁于余叶蒋杜苏魏程吕丁沈任姚卢傅钟姜崔谭廖范汪陆金石戴贾韦夏邱方侯邹熊孟秦白江阎薛尹段雷黎史龙陶贺顾毛郝龚邵万钱严赖覃洪武莫孔汤向常温康施文牛樊葛邢安齐易乔伍庞颜倪庄聂章鲁岳翟殷詹申欧耿关兰焦俞左柳甘祝包宁尚符舒阮柯纪梅童凌毕单季裴霍涂成苗谷盛曲翁冉骆蓝路游辛靳管柴蒙鲍华喻祁蒲房滕屈饶解牟艾尤阳时穆农司卓古吉缪简车项连芦麦褚娄窦戚岑景党宫费卜冷晏席卫米柏宗瞿桂全佟应臧闵苟邬边卞姬师和仇栾隋商刁沙荣巫寇桑郎甄丛仲虞敖巩明佘池查麻苑迟邝';

export function decodeNgaBuffer(buffer: ArrayBuffer, contentType?: string | null): string {
  const bytes = Buffer.from(buffer);
  const ct = (contentType || '').toLowerCase();
  if (ct.includes('gbk') || ct.includes('gb2312') || ct.includes('gb18030')) {
    return decodeGb18030(bytes);
  }
  const utf8 = bytes.toString('utf8');
  if (utf8.includes('"encode":"gbk"') || utf8.includes('charset=GBK') || utf8.includes('charset=GB18030')) {
    return decodeGb18030(bytes);
  }
  return utf8;
}

export function sanitizeNgaJsonText(raw: string): string {
  let text = raw.replace(/^\uFEFF/, '').trim();
  const storePrefix = 'window.script_muti_get_var_store=';
  if (text.startsWith(storePrefix)) {
    text = text.slice(storePrefix.length).trim();
    if (text.endsWith(';')) {
      text = text.slice(0, -1).trim();
    }
  }

  // State-machine walk:
  // 1. Inside strings: escape raw tab/CR/LF control characters that break JSON.parse
  // 2. Outside strings: quote unquoted numeric keys like {0: ...} or , 1: ...
  let out = '';
  let inString = false;
  let escaped = false;
  let i = 0;

  while (i < text.length) {
    const ch = text[i];

    if (inString) {
      if (escaped) {
        out += ch;
        escaped = false;
      } else if (ch === '\\') {
        out += ch;
        escaped = true;
      } else if (ch === '"') {
        out += ch;
        inString = false;
      } else if (ch === '\t') {
        out += '\\t';
      } else if (ch === '\r') {
        // skip raw CR inside string
      } else if (ch === '\n') {
        out += '\\n';
      } else if (ch.charCodeAt(0) < 0x20) {
        out += ' ';
      } else {
        out += ch;
      }
      i += 1;
      continue;
    }

    if (ch === '"') {
      inString = true;
      out += ch;
      i += 1;
      continue;
    }

    // Check for unquoted numeric/identifier object key immediately following { or , or whitespace after {/,
    if (ch === '{' || ch === ',') {
      out += ch;
      i += 1;
      // Preserve whitespace
      let ws = '';
      while (i < text.length && /\s/.test(text[i])) {
        ws += text[i];
        i += 1;
      }
      out += ws;
      // Check if followed by digits or identifier + optional whitespace + ':' (O(1) sticky regex)
      const keyRe = /([a-zA-Z_$][a-zA-Z0-9_$]*|-?\d+)(\s*:)/y;
      keyRe.lastIndex = i;
      const keyMatch = keyRe.exec(text);
      if (keyMatch) {
        out += `"${keyMatch[1]}"${keyMatch[2]}`;
        i += keyMatch[0].length;
      }
      continue;
    }

    out += ch;
    i += 1;
  }

  return out;
}

export function parseNgaJson<T = Record<string, unknown>>(raw: string): T {
  const sanitized = sanitizeNgaJsonText(raw);
  return JSON.parse(sanitized) as T;
}

export function normalizeObjectList<T>(input: unknown): T[] {
  if (!input) return [];
  if (Array.isArray(input)) {
    return input.filter((x): x is T => x !== null && x !== undefined);
  }
  if (typeof input === 'object') {
    const record = input as Record<string, T>;
    return Object.keys(record)
      .sort((a, b) => {
        const na = Number(a);
        const nb = Number(b);
        if (!Number.isNaN(na) && !Number.isNaN(nb)) return na - nb;
        return a.localeCompare(b);
      })
      .map((k) => record[k])
      .filter((x): x is T => x !== null && x !== undefined);
  }
  return [];
}

export function unescapeNgaHtml(input: string): string {
  if (!input) return '';
  let text = input;
  // NGA frequently double-encodes non-GBK Unicode entities (e.g. "&amp;#174;" -> "&#174;", "&amp;#8203;")
  for (let pass = 0; pass < 2; pass++) {
    const next = text
      .replace(/&amp;/gi, '&')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/&apos;/gi, "'")
      .replace(/&reg;/gi, '®')
      .replace(/&copy;/gi, '©')
      .replace(/&trade;/gi, '™')
      .replace(/&mdash;/gi, '—')
      .replace(/&ndash;/gi, '–')
      .replace(/&hellip;/gi, '…')
      .replace(/&ldquo;/gi, '“')
      .replace(/&rdquo;/gi, '”')
      .replace(/&lsquo;/gi, '‘')
      .replace(/&rsquo;/gi, '’')
      .replace(/&#0*39;/gi, "'")
      .replace(/&#0*92;/gi, '\\')
      .replace(/&#0*36;/gi, '$')
      .replace(/&#(\d+);/g, (_, num) => {
        const code = Number(num);
        if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return _;
        // Strip zero-width space / BOM noise commonly pasted from game news portals
        if (code === 8203 || code === 65279) return '';
        return String.fromCodePoint(code);
      })
      .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
        const code = parseInt(hex, 16);
        if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return _;
        if (code === 0x200b || code === 0xfeff) return '';
        return String.fromCodePoint(code);
      });
    if (next === text) break;
    text = next;
  }
  return text;
}

export function getAnonyName(rawName: string): { displayName: string; isAnonymous: boolean } {
  if (!rawName || !rawName.startsWith('#anony_')) {
    return { displayName: rawName || '未知用户', isAnonymous: false };
  }
  if (rawName.length < 19) {
    return { displayName: '匿名用户', isAnonymous: true };
  }
  let i = 6;
  let s = '';
  for (let j = 0; j < 6; j++) {
    if (j === 0 || j === 3) {
      const idx = parseInt('0x0' + rawName.slice(i + 1, i + 2), 16);
      s += ANONY_T1.charAt(Number.isNaN(idx) ? 0 : idx % ANONY_T1.length);
    } else {
      const idx = parseInt('0x' + rawName.slice(i, i + 2), 16);
      s += ANONY_T2.charAt(Number.isNaN(idx) ? 0 : idx % ANONY_T2.length);
    }
    i += 2;
  }
  return { displayName: `${s} (匿名)`, isAnonymous: true };
}

export const NGA_DEFAULT_BOARD_ICON_URL =
  'https://img4.nga.cn/ngabbs/nga_classic/f/app/0.png';

export function resolveBoardIconCandidates(
  fid?: string | number,
  stid?: string | number,
  explicitIcon?: string
): string[] {
  const out: string[] = [];
  const pushUnique = (url: string) => {
    if (url && !out.includes(url)) out.push(url);
  };

  if (explicitIcon && explicitIcon.trim()) {
    pushUnique(resolveImageUrl(explicitIcon));
  }

  const stidStr = stid !== undefined ? String(stid).trim() : '';
  if (stidStr && stidStr !== '0') {
    pushUnique(`https://img4.nga.cn/ngabbs/nga_classic/f/app/${stidStr}.png`);
  }

  const fidStr = fid !== undefined ? String(fid).trim() : '';
  if (fidStr && fidStr !== '0') {
    pushUnique(`https://img4.nga.cn/ngabbs/nga_classic/f/app/${fidStr}.png`);
  }

  pushUnique(NGA_DEFAULT_BOARD_ICON_URL);
  return out;
}

export function upgradeToHttps(url: string): string {
  if (!url) return '';
  const trimmed = url.trim();
  if (trimmed.startsWith('//')) return 'https:' + trimmed;
  if (trimmed.startsWith('http://')) {
    return 'https://' + trimmed.slice('http://'.length);
  }
  return trimmed;
}

export function resolveAvatarUrl(rawAvatar: unknown): string | undefined {
  if (typeof rawAvatar !== 'string' || !rawAvatar.trim()) return undefined;
  // NGA multi-avatar syntax: url|.a|...
  const first = rawAvatar.split('|')[0]?.trim();
  if (!first || first.startsWith('.')) return undefined;
  return normalizeNgaImageHost(upgradeToHttps(first));
}

const LEGACY_NGA_IMG_HOSTS = new Set([
  'img.nga.178.com',
  'img.ngacn.cc',
  'img6.nga.cn',
  'img.ngabbs.com',
]);

export function normalizeNgaImageHost(url: string): string {
  if (!url) return '';
  return url.replace(
    /^(https?:\/\/)(img\.nga\.178\.com|img\.ngacn\.cc|img6\.nga\.cn|img\.ngabbs\.com)(\/|$)/i,
    '$1img.nga.cn$3'
  );
}

export function isNgaImageHost(url: string): boolean {
  const m = url.match(/^https?:\/\/([^/]+)/i);
  if (!m) return false;
  const host = m[1].toLowerCase();
  return (
    host === 'img.nga.cn' ||
    host.endsWith('.nga.cn') ||
    host.endsWith('.ngabbs.com') ||
    host.endsWith('.178.com') ||
    LEGACY_NGA_IMG_HOSTS.has(host)
  );
}

export function resolveImageUrl(rawUrl: string, attachBase = 'img.nga.cn/attachments'): string {
  const cleaned = unescapeNgaHtml(rawUrl).trim();
  if (!cleaned) return '';
  const normalizedBase = normalizeNgaImageHost(
    `https://${attachBase.replace(/^https?:\/\//, '').replace(/\/+$/, '')}`
  );
  if (cleaned.startsWith('./')) {
    return `${normalizedBase}/${cleaned.slice(2)}`;
  }
  if (/^mon_\d{6}\//i.test(cleaned)) {
    return `${normalizedBase}/${cleaned}`;
  }
  if (cleaned.startsWith('/attachments/')) {
    return `https://img.nga.cn${cleaned}`;
  }
  return normalizeNgaImageHost(upgradeToHttps(cleaned));
}

export function resolveImageCandidates(
  rawUrl: string
): Array<{ uri: string; headers?: Record<string, string> }> {
  const primary = resolveImageUrl(rawUrl);
  if (!primary) return [];

  const out: Array<{ uri: string; headers?: Record<string, string> }> = [];
  const seen = new Set<string>();
  const push = (uri: string, useReferer: boolean) => {
    if (!uri) return;
    const key = `${uri}|${useReferer ? 'ref' : 'noref'}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push(
      useReferer
        ? { uri, headers: { Referer: 'https://bbs.nga.cn/' } }
        : { uri }
    );
  };

  const ngaHost = isNgaImageHost(primary);
  // NGA attachments: try with Referer first, then without Referer;
  // External hosts (Weibo/Bilibili/Imgur/etc.): try WITHOUT Referer first to avoid hotlink 403!
  push(primary, ngaHost);
  push(primary, !ngaHost);

  // If image URL ends with NGA thumbnail suffix (.medium.jpg / .thumb.jpg / .thumb_s.jpg / .thumb_ss.jpg),
  // also include original full-resolution URL as fallback
  const strippedThumb = primary.replace(/\.(medium|thumb|thumb_s|thumb_ss)\.jpg$/i, '');
  if (strippedThumb !== primary) {
    push(strippedThumb, ngaHost);
    push(strippedThumb, !ngaHost);
  }

  return out;
}

export type ThreadRowTimeMode = 'lastpost' | 'postdate';

export function formatNgaTime(timestampSecOrStr: number | string, nowMs = Date.now()): string {
  if (typeof timestampSecOrStr === 'string') {
    const trimmed = timestampSecOrStr.trim();
    if (!trimmed) return '';
    if (!/^-?\d+(?:\.\d+)?$/.test(trimmed)) {
      return trimmed;
    }
    timestampSecOrStr = trimmed;
  }
  const ts = Number(timestampSecOrStr);
  if (!Number.isFinite(ts) || ts <= 0) return '';
  const diffSec = Math.floor(nowMs / 1000 - ts);
  // Tolerate up to 5 minutes of client-behind-server clock skew as '刚刚'
  if (diffSec >= -300 && diffSec < 60) return '刚刚';
  if (diffSec >= 60 && diffSec < 3600) return `${Math.floor(diffSec / 60)}分钟前`;
  if (diffSec >= 3600 && diffSec < 86400) return `${Math.floor(diffSec / 3600)}小时前`;
  const d = new Date(ts * 1000);
  const now = new Date(nowMs);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  if (d.getFullYear() === now.getFullYear()) {
    return `${mm}-${dd} ${hh}:${mi}`;
  }
  return `${d.getFullYear()}-${mm}-${dd} ${hh}:${mi}`;
}

export function formatThreadRowTime(
  item: { postdate?: number | string; lastpost?: number | string },
  timeMode: ThreadRowTimeMode = 'lastpost',
  nowMs = Date.now()
): string {
  const primary = timeMode === 'postdate' ? item.postdate : item.lastpost;
  const secondary = timeMode === 'postdate' ? item.lastpost : item.postdate;
  const formatted =
    (primary !== undefined ? formatNgaTime(primary, nowMs) : '') ||
    (secondary !== undefined ? formatNgaTime(secondary, nowMs) : '');
  if (!formatted) return '';
  return timeMode === 'postdate' ? `${formatted} 发布` : formatted;
}

export function parseTitleFont(topicMisc?: string | null): {
  stid?: number;
  sfid?: number;
  color?: string;
  bold?: boolean;
  italic?: boolean;
  strike?: boolean;
} {
  if (!topicMisc || typeof topicMisc !== 'string') return {};
  try {
    const bytes = Buffer.from(topicMisc, 'base64');
    const out: {
      stid?: number;
      sfid?: number;
      color?: string;
      bold?: boolean;
      italic?: boolean;
      strike?: boolean;
    } = {};

    for (let i = 0; i + 4 < bytes.length; i += 5) {
      const kind = bytes[i];
      const val =
        ((bytes[i + 1] << 24) >>> 0) +
        (bytes[i + 2] << 16) +
        (bytes[i + 3] << 8) +
        bytes[i + 4];
      if (kind === 2) {
        out.stid = val;
      } else if (kind === 3) {
        const signedVal =
          (bytes[i + 1] << 24) |
          (bytes[i + 2] << 16) |
          (bytes[i + 3] << 8) |
          bytes[i + 4];
        if (signedVal !== 0) {
          out.sfid = signedVal;
        }
      } else if (kind === 1) {
        const bits = val.toString(2).split('').reverse().join('');
        if (bits[0] === '1') out.color = '#C0392B';
        else if (bits[1] === '1') out.color = '#1D5B9B';
        else if (bits[2] === '1') out.color = '#1F7A53';
        else if (bits[3] === '1') out.color = '#B9661A';
        else if (bits[4] === '1') out.color = '#7A7A7A';
        if (bits[5] === '1') out.bold = true;
        if (bits[6] === '1') out.italic = true;
        if (bits[7] === '1') out.strike = true;
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function parseCookieString(raw: string): {
  uid: string;
  cid: string;
  extraCookie?: string;
} | null {
  const text = raw.trim();
  if (!text) return null;

  const pairs = new Map<string, string>();
  const segments = text.replace(/^cookie:\s*/i, '').split(/[;\n]+/);
  for (const seg of segments) {
    const eq = seg.indexOf('=');
    if (eq <= 0) continue;
    const k = seg.slice(0, eq).trim();
    const v = seg.slice(eq + 1).trim();
    if (k && v) {
      pairs.set(k, v);
    }
  }

  const uid = pairs.get('ngaPassportUid') || pairs.get('uid') || '';
  const cid = pairs.get('ngaPassportCid') || pairs.get('cid') || pairs.get('token') || '';

  if (!uid || !cid) return null;

  const extras: string[] = [];
  for (const [k, v] of pairs.entries()) {
    if (k !== 'ngaPassportUid' && k !== 'ngaPassportCid' && k !== 'uid' && k !== 'cid' && k !== 'token') {
      extras.push(`${k}=${v}`);
    }
  }

  return {
    uid,
    cid,
    extraCookie: extras.length > 0 ? extras.join('; ') : undefined,
  };
}

export function buildCookieHeader(session: NgaSession | null, guestJs?: string): string {
  const parts: string[] = [];
  if (session?.uid && session?.cid) {
    parts.push(`ngaPassportUid=${session.uid}`);
    parts.push(`ngaPassportCid=${session.cid}`);
    if (session.extraCookie) {
      parts.push(session.extraCookie);
    }
  } else if (guestJs) {
    parts.push(`guestJs=${guestJs}`);
  }
  return parts.join('; ');
}

export function resolveSwipePageTarget(
  dx: number,
  vx: number,
  currentPage: number,
  totalPages: number
): number | null {
  const isSwipeNext = dx <= -56 || (dx <= -28 && vx <= -0.35);
  const isSwipePrev = dx >= 56 || (dx >= 28 && vx >= 0.35);
  if (isSwipeNext && currentPage < totalPages) {
    return currentPage + 1;
  }
  if (isSwipePrev && currentPage > 1) {
    return currentPage - 1;
  }
  return null;
}

export function resolveCyclicSwipeIndex(
  dx: number,
  vx: number,
  currentIndex: number,
  count: number
): { nextIndex: number; direction: 1 | -1 } | null {
  if (count <= 1) return null;
  const safeCur = ((currentIndex % count) + count) % count;
  const isSwipeNext = dx <= -52 || (dx <= -26 && vx <= -0.32);
  const isSwipePrev = dx >= 52 || (dx >= 26 && vx >= 0.32);
  if (isSwipeNext) {
    return { nextIndex: (safeCur + 1) % count, direction: 1 };
  }
  if (isSwipePrev) {
    return { nextIndex: (safeCur - 1 + count) % count, direction: -1 };
  }
  return null;
}

export function computeDialedPage(
  rawDigits: string,
  currentPage: number,
  totalPages: number
): number {
  const safeTotal = Math.max(1, totalPages || 1);
  const cleaned = rawDigits.replace(/\D/g, '');
  if (!cleaned) {
    return Math.max(1, Math.min(safeTotal, currentPage || 1));
  }
  const n = Number(cleaned);
  if (!Number.isFinite(n) || n < 1) return 1;
  return Math.min(safeTotal, Math.floor(n));
}

export function isThreadScrollAtBottom(
  offsetY: number,
  layoutHeight: number,
  contentHeight: number,
  threshold = 56
): boolean {
  if (layoutHeight <= 0 || contentHeight <= 0) return false;
  if (contentHeight <= layoutHeight + 28) return true;
  return offsetY + layoutHeight >= contentHeight - threshold;
}

export interface VerticalPullEvaluation {
  mode: 'next' | 'prev' | 'refresh' | 'first_boundary';
  ready: boolean;
  targetPage: number | null;
  landing?: PrevPageLanding;
}

export function evaluateVerticalPull(opts: {
  edge: 'top' | 'bottom';
  pullDistance: number;
  startedAtEdge: boolean;
  currentPage: number;
  totalPages: number;
  prevPageLanding?: PrevPageLanding;
}): VerticalPullEvaluation {
  const safeTotal = Math.max(1, opts.totalPages || 1);
  const safePage = Math.max(1, Math.min(safeTotal, opts.currentPage || 1));
  const threshold = opts.startedAtEdge ? 64 : 86;
  const ready = opts.pullDistance >= threshold;

  if (opts.edge === 'bottom') {
    if (safePage < safeTotal) {
      return { mode: 'next', ready, targetPage: safePage + 1 };
    }
    return { mode: 'refresh', ready, targetPage: safePage };
  }

  if (safePage > 1) {
    return {
      mode: 'prev',
      ready,
      targetPage: safePage - 1,
      landing: opts.prevPageLanding === 'top' ? 'top' : 'bottom',
    };
  }
  return { mode: 'first_boundary', ready: false, targetPage: null };
}

export type NgaShareTarget =
  | { kind: 'thread'; tid: number; page?: number; pid?: number; authorid?: number }
  | { kind: 'board'; fid: number };

export function buildNgaRouteFromShare(target: NgaShareTarget): string {
  if (target.kind === 'board') {
    return `/board/${target.fid}`;
  }
  const q: string[] = [];
  if (target.page && target.page > 1) q.push(`page=${target.page}`);
  if (target.pid && target.pid > 0) q.push(`pid=${target.pid}`);
  if (target.authorid && target.authorid > 0) q.push(`authorid=${target.authorid}`);
  return q.length > 0 ? `/thread/${target.tid}?${q.join('&')}` : `/thread/${target.tid}`;
}

/**
 * Parse NGA thread & board links across official web domains (nga.178.com, ngabbs.com, bbs.nga.cn, g.nga.cn),
 * wakeup URI schemes (nga://, ngabbs://, ngamobileapp://), and mixed WeChat/QQ share copy-text.
 */
export function parseNgaShareLink(rawInput?: string): NgaShareTarget | null {
  if (!rawInput) return null;
  let url = rawInput.trim();
  if (!url) return null;

  if (/\s/.test(url) || (!/^[a-z][a-z0-9+.-]*:\/\//i.test(url) && url.includes('://'))) {
    const embedded = url.match(
      /(?:ngamobileapp|ngabbs|nga|https?):\/\/[A-Za-z0-9\-._~:/?#[\]@!$&'*+,;=%]+/i
    );
    if (embedded?.[0]) {
      url = embedded[0].replace(/[,.!?;:)]+$/, '');
    }
  }

  const selfThread = url.match(/^ngamobileapp:\/\/thread\/(\d{4,14})/i);
  if (selfThread?.[1]) {
    const tid = Number(selfThread[1]);
    if (tid > 0) {
      const pageM = url.match(/[?&]page=(\d+)/i);
      const pidM = url.match(/[?&]pid=(\d+)/i);
      return {
        kind: 'thread',
        tid,
        page: pageM?.[1] ? Math.max(1, Number(pageM[1]) || 1) : undefined,
        pid: pidM?.[1] ? Number(pidM[1]) || undefined : undefined,
      };
    }
  }

  const selfBoard = url.match(/^ngamobileapp:\/\/board\/(-?\d{1,10})/i);
  if (selfBoard?.[1]) {
    const fid = Number(selfBoard[1]);
    if (Number.isFinite(fid) && fid !== 0) {
      return { kind: 'board', fid };
    }
  }

  const isNgaScheme = /^(?:nga|ngabbs):\/\//i.test(url);
  const isNgaWebHost =
    /(?:^|\/\/)[^/]*(?:nga\.178\.com|ngabbs\.com|bbs\.nga\.cn|g\.nga\.cn|nga\.cn)/i.test(url);

  if (!isNgaScheme && !isNgaWebHost) {
    return null;
  }

  const tidMatch =
    url.match(/[?&]tid=(\d{4,14})/i) ||
    (isNgaScheme ? url.match(/(?:\/thread\/|tid=)(\d{4,14})/i) : null);
  if (tidMatch?.[1]) {
    const tid = Number(tidMatch[1]);
    if (tid > 0) {
      const pageM = url.match(/[?&]page=(\d+)/i);
      const pidM = url.match(/[?&]pid=(\d+)/i);
      const authorM = url.match(/[?&]authorid=(\d+)/i);
      return {
        kind: 'thread',
        tid,
        page: pageM?.[1] ? Math.max(1, Number(pageM[1]) || 1) : undefined,
        pid: pidM?.[1] ? Number(pidM[1]) || undefined : undefined,
        authorid: authorM?.[1] ? Number(authorM[1]) || undefined : undefined,
      };
    }
  }

  const fidMatch =
    url.match(/[?&]fid=(-?\d{1,10})/i) ||
    (isNgaScheme ? url.match(/(?:\/board\/|\/forum\/|fid=)(-?\d{1,10})/i) : null);
  if (fidMatch?.[1]) {
    const fid = Number(fidMatch[1]);
    if (Number.isFinite(fid) && fid !== 0) {
      return { kind: 'board', fid };
    }
  }

  return null;
}
