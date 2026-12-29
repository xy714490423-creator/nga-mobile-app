import { Buffer } from 'buffer';
import type { NgaSession, PrevPageLanding } from '../types/nga';
import { decodeGb18030 } from './gb18030';

const ANONY_T1 = '甲乙丙丁戊己庚辛壬癸子丑寅卯辰巳午未申酉戌亥';
const ANONY_T2 =
  '王李张刘陈杨黄吴赵周徐孙马朱胡林郭何高罗郑梁谢宋唐许邓冯韩曹曾彭萧蔡潘田董袁于余叶蒋杜苏魏程吕丁沈任姚卢傅钟姜崔谭廖范汪陆金石戴贾韦夏邱方侯邹熊孟秦白江阎薛尹段雷黎史龙陶贺顾毛郝龚邵万钱严赖覃洪武莫孔汤向常温康施文牛樊葛邢安齐易乔伍庞颜倪庄聂章鲁岳翟殷詹申欧耿关兰焦俞左柳甘祝包宁尚符舒阮柯纪梅童凌毕单季裴霍涂成苗谷盛曲翁冉骆蓝路游辛靳管柴蒙鲍华喻祁蒲房滕屈饶解牟艾尤阳时穆农司卓古吉缪简车项连芦麦褚娄窦戚岑景党宫费卜冷晏席卫米柏宗瞿桂全佟应臧闵苟邬边卞姬师和仇栾隋商刁沙荣巫寇桑郎甄丛仲虞敖巩明佘池查麻苑迟邝';

const GB_BODY_HINT_RE =
  /(?:["']?encode["']?\s*:\s*["'](?:gbk|gb2312|gb18030)["']|charset\s*=\s*["']?(?:gbk|gb2312|gb18030)\b)/i;

function countReplacementChars(s: string): number {
  let count = 0;
  for (let i = 0; i < s.length; i++) {
    if (s.charCodeAt(i) === 0xfffd) count += 1;
  }
  return count;
}

function hasInvalidUtf8Bytes(bytes: Uint8Array): boolean {
  let i = 0;
  const len = bytes.length;
  while (i < len) {
    const b0 = bytes[i];
    if (b0 <= 0x7f) {
      i += 1;
    } else if (b0 >= 0xc2 && b0 <= 0xdf) {
      if (i + 1 >= len || (bytes[i + 1] & 0xc0) !== 0x80) return true;
      i += 2;
    } else if (b0 === 0xe0) {
      if (
        i + 2 >= len ||
        bytes[i + 1] < 0xa0 ||
        bytes[i + 1] > 0xbf ||
        (bytes[i + 2] & 0xc0) !== 0x80
      ) {
        return true;
      }
      i += 3;
    } else if ((b0 >= 0xe1 && b0 <= 0xec) || (b0 >= 0xee && b0 <= 0xef)) {
      if (i + 2 >= len || (bytes[i + 1] & 0xc0) !== 0x80 || (bytes[i + 2] & 0xc0) !== 0x80) {
        return true;
      }
      i += 3;
    } else if (b0 === 0xed) {
      if (
        i + 2 >= len ||
        bytes[i + 1] < 0x80 ||
        bytes[i + 1] > 0x9f ||
        (bytes[i + 2] & 0xc0) !== 0x80
      ) {
        return true;
      }
      i += 3;
    } else if (b0 === 0xf0) {
      if (
        i + 3 >= len ||
        bytes[i + 1] < 0x90 ||
        bytes[i + 1] > 0xbf ||
        (bytes[i + 2] & 0xc0) !== 0x80 ||
        (bytes[i + 3] & 0xc0) !== 0x80
      ) {
        return true;
      }
      i += 4;
    } else if (b0 >= 0xf1 && b0 <= 0xf3) {
      if (
        i + 3 >= len ||
        (bytes[i + 1] & 0xc0) !== 0x80 ||
        (bytes[i + 2] & 0xc0) !== 0x80 ||
        (bytes[i + 3] & 0xc0) !== 0x80
      ) {
        return true;
      }
      i += 4;
    } else if (b0 === 0xf4) {
      if (
        i + 3 >= len ||
        bytes[i + 1] < 0x80 ||
        bytes[i + 1] > 0x8f ||
        (bytes[i + 2] & 0xc0) !== 0x80 ||
        (bytes[i + 3] & 0xc0) !== 0x80
      ) {
        return true;
      }
      i += 4;
    } else {
      return true;
    }
  }
  return false;
}

export function decodeNgaBuffer(buffer: ArrayBuffer, contentType?: string | null): string {
  const bytes = Buffer.from(buffer);
  const ct = (contentType || '').toLowerCase();
  if (/\bcharset\s*=\s*["']?utf-?8\b/.test(ct) || ct.includes('utf-8') || ct.includes('utf8')) {
    return bytes.toString('utf8');
  }
  if (ct.includes('gbk') || ct.includes('gb2312') || ct.includes('gb18030')) {
    return decodeGb18030(bytes);
  }
  const utf8 = bytes.toString('utf8');
  const utf8Bad = countReplacementChars(utf8);
  if (utf8Bad > 0 && hasInvalidUtf8Bytes(bytes)) {
    const gb = decodeGb18030(bytes);
    if (GB_BODY_HINT_RE.test(utf8) || countReplacementChars(gb) < utf8Bad) {
      return gb;
    }
  }
  return utf8;
}

const VALID_JSON_ESCAPE_CHARS = new Set(['"', '\\', '/', 'b', 'f', 'n', 'r', 't']);
const UNQUOTED_KEY_RE = /([a-zA-Z_$][a-zA-Z0-9_$]*|-?\d+)(\s*:)/y;

export function sanitizeNgaJsonText(raw: string): string {
  let text = raw.replace(/^\uFEFF/, '').trim();
  const prefixMatch = text.match(/^window\.script_muti_get_var_store\s*=\s*/);
  if (prefixMatch) {
    text = text.slice(prefixMatch[0].length).trim();
  }
  text = text.replace(/;+\s*$/, '').trim();

  // State-machine walk:
  // 1. Inside single/double-quoted strings: normalize quotes, fix \', \xNN, invalid \u,
  //    escape raw tab/CR/LF control characters that break JSON.parse
  // 2. Outside strings: drop trailing commas before } or ], quote unquoted keys
  let out = '';
  let quoteChar: '"' | "'" | null = null;
  let i = 0;

  while (i < text.length) {
    const ch = text[i];

    if (quoteChar !== null) {
      if (ch === '\\') {
        if (i + 1 >= text.length) {
          out += '\\\\';
          i += 1;
          continue;
        }
        const next = text[i + 1];
        if (next === "'") {
          out += "'";
          i += 2;
        } else if (next === 'x' || next === 'X') {
          const hex2 = text.slice(i + 2, i + 4);
          if (/^[0-9a-fA-F]{2}$/.test(hex2)) {
            out += `\\u00${hex2}`;
            i += 4;
          } else {
            out += '\\\\x';
            i += 2;
          }
        } else if (next === 'u') {
          const hex4 = text.slice(i + 2, i + 6);
          if (/^[0-9a-fA-F]{4}$/.test(hex4)) {
            out += `\\u${hex4}`;
            i += 6;
          } else {
            out += '\\\\u';
            i += 2;
          }
        } else if (VALID_JSON_ESCAPE_CHARS.has(next)) {
          out += `\\${next}`;
          i += 2;
        } else if (next === '\r') {
          out += '\\n';
          i += text[i + 2] === '\n' ? 3 : 2;
        } else if (next === '\n') {
          out += '\\n';
          i += 2;
        } else if (next.charCodeAt(0) < 0x20) {
          out += ' ';
          i += 2;
        } else {
          out += `\\\\${next}`;
          i += 2;
        }
        continue;
      }

      if (ch === quoteChar) {
        out += '"';
        quoteChar = null;
      } else if (ch === '"' && quoteChar === "'") {
        out += '\\"';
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

    if (ch === '"' || ch === "'") {
      quoteChar = ch;
      out += '"';
      i += 1;
      continue;
    }

    // Drop trailing commas before } or ]
    if (ch === ',') {
      let look = i + 1;
      while (look < text.length && /\s/.test(text[look])) {
        look += 1;
      }
      if (look < text.length && (text[look] === '}' || text[look] === ']')) {
        i += 1;
        continue;
      }
    }

    // Check for unquoted numeric/identifier object key immediately following { or ,
    if (ch === '{' || ch === ',') {
      out += ch;
      i += 1;
      let ws = '';
      while (i < text.length && /\s/.test(text[i])) {
        ws += text[i];
        i += 1;
      }
      out += ws;
      UNQUOTED_KEY_RE.lastIndex = i;
      const keyMatch = UNQUOTED_KEY_RE.exec(text);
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
        // Filter lone UTF-16 surrogate code points and zero-width/BOM noise
        if ((code >= 0xd800 && code <= 0xdfff) || code === 8203 || code === 65279) return '';
        return String.fromCodePoint(code);
      })
      .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
        const code = parseInt(hex, 16);
        if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return _;
        if ((code >= 0xd800 && code <= 0xdfff) || code === 0x200b || code === 0xfeff) return '';
        return String.fromCodePoint(code);
      });
    if (next === text) break;
    text = next;
  }
  return text;
}

export function getAnonyName(rawName: string): { displayName: string; isAnonymous: boolean } {
  const trimmed = typeof rawName === 'string' ? rawName.trim() : '';
  if (!trimmed) {
    return { displayName: '', isAnonymous: false };
  }
  if (!trimmed.startsWith('#anony_')) {
    return { displayName: trimmed, isAnonymous: false };
  }
  if (trimmed.length < 19) {
    return { displayName: '匿名用户', isAnonymous: true };
  }
  let i = 6;
  let s = '';
  for (let j = 0; j < 6; j++) {
    if (j === 0 || j === 3) {
      const idx = parseInt('0x0' + trimmed.slice(i + 1, i + 2), 16);
      s += ANONY_T1.charAt(Number.isNaN(idx) ? 0 : idx % ANONY_T1.length);
    } else {
      const idx = parseInt('0x' + trimmed.slice(i, i + 2), 16);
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

export function isSafeHttpUrl(rawUrl: string): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed || /[\u0000-\u001f\u007f]/.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function matchesDomainBoundary(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`);
}

function hasPathTraversal(rawPath: string): boolean {
  let check = rawPath;
  try {
    check = decodeURIComponent(rawPath);
  } catch {
    check = rawPath;
  }
  return /(?:^|[\\/])\.\.(?:[\\/]|$)/.test(check) || check.includes('\\');
}

export function upgradeToHttps(url: string): string {
  if (!url) return '';
  const trimmed = url.trim();
  if (trimmed.startsWith('//')) return 'https:' + trimmed;
  if (/^http:\/\//i.test(trimmed)) {
    return 'https://' + trimmed.slice(7);
  }
  if (/^https:\/\//i.test(trimmed)) {
    return 'https://' + trimmed.slice(8);
  }
  return trimmed;
}

export function resolveAvatarUrl(rawAvatar: unknown): string | undefined {
  if (typeof rawAvatar !== 'string' || !rawAvatar.trim()) return undefined;
  // NGA multi-avatar syntax: url|.a|...
  const first = unescapeNgaHtml(rawAvatar.split('|')[0] || '').trim();
  if (!first || first.startsWith('.')) return undefined;
  if (first.startsWith('/')) {
    const resolved = resolveImageUrl(first);
    return resolved || undefined;
  }
  if (!/^https?:\/\//i.test(first) && !first.startsWith('//')) {
    return undefined;
  }
  const upgraded = normalizeNgaImageHost(upgradeToHttps(first));
  return isSafeHttpUrl(upgraded) ? upgraded : undefined;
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
  if (!url || typeof url !== 'string') return false;
  try {
    const parsed = new URL(url.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
    if (!host) return false;
    return (
      matchesDomainBoundary(host, 'nga.cn') ||
      matchesDomainBoundary(host, 'ngabbs.com') ||
      matchesDomainBoundary(host, '178.com') ||
      LEGACY_NGA_IMG_HOSTS.has(host)
    );
  } catch {
    return false;
  }
}

export function resolveImageUrl(rawUrl: string, attachBase = 'img.nga.cn/attachments'): string {
  const cleaned = unescapeNgaHtml(typeof rawUrl === 'string' ? rawUrl : '').trim();
  if (!cleaned || /[\u0000-\u001f\u007f]/.test(cleaned)) return '';

  const strippedBase = (attachBase || '')
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/^\/+/, '')
    .replace(/\/+$/, '');
  const candidateBase = normalizeNgaImageHost(
    `https://${strippedBase || 'img.nga.cn/attachments'}`
  );
  const normalizedBase = isSafeHttpUrl(candidateBase)
    ? candidateBase
    : 'https://img.nga.cn/attachments';

  if (cleaned.startsWith('./')) {
    const rel = cleaned.slice(2);
    if (!rel || hasPathTraversal(rel)) return '';
    const resolved = `${normalizedBase}/${rel.replace(/^\/+/, '')}`;
    return isSafeHttpUrl(resolved) ? resolved : '';
  }
  if (/^mon_\d{6}\//i.test(cleaned)) {
    if (hasPathTraversal(cleaned)) return '';
    const resolved = `${normalizedBase}/${cleaned}`;
    return isSafeHttpUrl(resolved) ? resolved : '';
  }
  if (cleaned.startsWith('//')) {
    const upgraded = normalizeNgaImageHost(upgradeToHttps(cleaned));
    return isSafeHttpUrl(upgraded) ? upgraded : '';
  }
  if (cleaned.startsWith('/')) {
    if (hasPathTraversal(cleaned)) return '';
    const host = cleaned.startsWith('/ngabbs/') ? 'https://img4.nga.cn' : 'https://img.nga.cn';
    const resolved = `${host}${cleaned}`;
    return isSafeHttpUrl(resolved) ? resolved : '';
  }
  if (!/^https?:\/\//i.test(cleaned)) {
    return '';
  }
  const upgraded = normalizeNgaImageHost(upgradeToHttps(cleaned));
  return isSafeHttpUrl(upgraded) ? upgraded : '';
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

function sanitizeCookieTokenValue(raw: string): string {
  return raw.replace(/[\u0000-\u001f\u007f-\uffff;]/g, '').trim();
}

function sanitizeExtraCookie(raw: string): string {
  return raw
    .replace(/[\u0000-\u001f\u007f-\uffff]/g, '')
    .split(';')
    .map((seg) => seg.trim())
    .filter((seg) => seg.includes('='))
    .join('; ');
}

export function buildCookieHeader(session: NgaSession | null, guestJs?: string): string {
  const uid = session?.uid ? sanitizeCookieTokenValue(String(session.uid)) : '';
  const cid = session?.cid ? sanitizeCookieTokenValue(String(session.cid)) : '';
  const parts: string[] = [];
  if (uid && cid) {
    parts.push(`ngaPassportUid=${uid}`);
    parts.push(`ngaPassportCid=${cid}`);
    if (session?.extraCookie) {
      const cleanExtra = sanitizeExtraCookie(String(session.extraCookie));
      if (cleanExtra) {
        parts.push(cleanExtra);
      }
    }
  } else if (guestJs) {
    const cleanGuest = sanitizeCookieTokenValue(String(guestJs));
    if (cleanGuest) {
      parts.push(`guestJs=${cleanGuest}`);
    }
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
  | { kind: 'board'; fid: number; stid?: number };

export function buildNgaRouteFromShare(target: NgaShareTarget): string {
  if (target.kind === 'board') {
    if (target.stid && target.stid > 0) {
      return `/board/${target.fid}?stid=${target.stid}`;
    }
    return `/board/${target.fid}`;
  }
  const q: string[] = [];
  if (target.page && target.page > 1) q.push(`page=${target.page}`);
  if (target.pid && target.pid > 0) q.push(`pid=${target.pid}`);
  if (target.authorid && target.authorid > 0) q.push(`authorid=${target.authorid}`);
  return q.length > 0 ? `/thread/${target.tid}?${q.join('&')}` : `/thread/${target.tid}`;
}

function isAllowedNgaWebHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  if (!host) return false;
  return (
    matchesDomainBoundary(host, 'nga.cn') ||
    matchesDomainBoundary(host, 'ngabbs.com') ||
    matchesDomainBoundary(host, 'nga.178.com') ||
    matchesDomainBoundary(host, 'ngacn.cc')
  );
}

function parseSingleNgaShareUrl(url: string): NgaShareTarget | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }

  const proto = parsed.protocol.toLowerCase();
  const parsePositiveInt = (val: string | null, minDigits = 1, maxDigits = 14): number | undefined => {
    if (!val) return undefined;
    const trimmed = val.trim();
    if (!new RegExp(`^\\d{${minDigits},${maxDigits}}$`).test(trimmed)) return undefined;
    const num = Number(trimmed);
    return Number.isFinite(num) && num > 0 ? num : undefined;
  };
  const parseSignedInt = (val: string | null): number | undefined => {
    if (!val) return undefined;
    const trimmed = val.trim();
    if (!/^-?\d{1,10}$/.test(trimmed)) return undefined;
    const num = Number(trimmed);
    return Number.isFinite(num) ? num : undefined;
  };

  if (proto === 'ngamobileapp:') {
    const normalizedPath = `${parsed.hostname ? `/${parsed.hostname}` : ''}${parsed.pathname}`.replace(
      /\/{2,}/g,
      '/'
    );
    const selfThread = normalizedPath.match(/^\/thread\/(\d{4,14})(?:\/|$)/i);
    if (selfThread?.[1]) {
      const tid = Number(selfThread[1]);
      if (tid > 0) {
        const pageVal = parsePositiveInt(parsed.searchParams.get('page'));
        return {
          kind: 'thread',
          tid,
          page: pageVal ? Math.max(1, pageVal) : undefined,
          pid: parsePositiveInt(parsed.searchParams.get('pid')),
          authorid: parsePositiveInt(parsed.searchParams.get('authorid')),
        };
      }
    }
    const selfBoard = normalizedPath.match(/^\/board\/(-?\d{1,10})(?:\/|$)/i);
    if (selfBoard?.[1]) {
      const fid = Number(selfBoard[1]);
      const stid = parsePositiveInt(parsed.searchParams.get('stid'));
      if (stid) {
        return { kind: 'board', fid: Number.isFinite(fid) ? fid : 0, stid };
      }
      if (Number.isFinite(fid) && fid !== 0) {
        return { kind: 'board', fid };
      }
    }
    return null;
  }

  const isNgaScheme = proto === 'nga:' || proto === 'ngabbs:';
  const isHttpWeb = proto === 'http:' || proto === 'https:';
  if (!isNgaScheme && (!isHttpWeb || !isAllowedNgaWebHost(parsed.hostname))) {
    return null;
  }

  const normalizedSchemePath = isNgaScheme
    ? `${parsed.hostname ? `/${parsed.hostname}` : ''}${parsed.pathname}`.replace(/\/{2,}/g, '/')
    : parsed.pathname;

  const tidFromQuery = parsePositiveInt(parsed.searchParams.get('tid'), 4, 14);
  const tidFromPath = isNgaScheme
    ? (() => {
        const m = normalizedSchemePath.match(/(?:\/thread\/|\/tid=)(\d{4,14})(?:\/|$)/i);
        return m?.[1] ? Number(m[1]) : undefined;
      })()
    : undefined;
  const tid = tidFromQuery ?? tidFromPath;
  if (tid && tid > 0) {
    const pageVal = parsePositiveInt(parsed.searchParams.get('page'));
    return {
      kind: 'thread',
      tid,
      page: pageVal ? Math.max(1, pageVal) : undefined,
      pid: parsePositiveInt(parsed.searchParams.get('pid')),
      authorid: parsePositiveInt(parsed.searchParams.get('authorid')),
    };
  }

  const fidFromQuery = parseSignedInt(parsed.searchParams.get('fid'));
  const fidFromPath = isNgaScheme
    ? (() => {
        const m = normalizedSchemePath.match(/(?:\/(?:board|forum)\/|\/fid=)(-?\d{1,10})(?:\/|$)/i);
        return m?.[1] ? Number(m[1]) : undefined;
      })()
    : undefined;
  const fid = fidFromQuery ?? fidFromPath;
  const stid = parsePositiveInt(parsed.searchParams.get('stid'));

  if (stid) {
    return { kind: 'board', fid: fid !== undefined && Number.isFinite(fid) ? fid : 0, stid };
  }
  if (fid !== undefined && Number.isFinite(fid) && fid !== 0) {
    return { kind: 'board', fid };
  }

  return null;
}

/**
 * Parse NGA thread & board links across official web domains (nga.178.com, ngabbs.com, bbs.nga.cn, g.nga.cn),
 * wakeup URI schemes (nga://, ngabbs://, ngamobileapp://), and mixed WeChat/QQ share copy-text.
 */
export function parseNgaShareLink(rawInput?: string): NgaShareTarget | null {
  if (!rawInput) return null;
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  if (!/\s/.test(trimmed)) {
    const direct = parseSingleNgaShareUrl(trimmed);
    if (direct) return direct;
  }

  const embeddedRe =
    /(?:ngamobileapp|ngabbs|nga|https?):\/\/[A-Za-z0-9\-._~:/?#[\]@!$&'*+,;=%]+/gi;
  let match: RegExpExecArray | null;
  while ((match = embeddedRe.exec(trimmed)) !== null) {
    const candidate = match[0].replace(/[,.!?;:)]+$/, '');
    const parsed = parseSingleNgaShareUrl(candidate);
    if (parsed) return parsed;
  }

  return null;
}
