import {
  buildNgaRouteFromShare,
  parseNgaShareLink,
  type NgaShareTarget,
} from '@/services/ngaJson';

let lastHandledRoute = '';
let lastHandledAt = 0;

const ALLOWED_NGA_WEB_HOSTS = new Set([
  'nga.178.com',
  'ngabbs.com',
  'bbs.nga.cn',
  'g.nga.cn',
  'nga.cn',
]);

function isTrustedNgaWebHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return (
    ALLOWED_NGA_WEB_HOSTS.has(host) ||
    host.endsWith('.nga.cn') ||
    host.endsWith('.ngabbs.com') ||
    host.endsWith('.178.com')
  );
}

function parseSafeQueryParams(rawQuery: string): Map<string, string> {
  const out = new Map<string, string>();
  if (!rawQuery) return out;
  for (const part of rawQuery.split('&')) {
    if (!part) continue;
    const eq = part.indexOf('=');
    const key = (eq >= 0 ? part.slice(0, eq) : part).trim().toLowerCase();
    const val = (eq >= 0 ? part.slice(eq + 1) : '').trim();
    if (key && val) {
      out.set(key, val);
    }
  }
  return out;
}

/**
 * Strictly validate and canonicalize internal NGA app routes.
 * Only permits `/thread/<positive-int>` (with numeric page/pid/authorid)
 * and `/board/<signed-int>` (with optional numeric stid).
 * Rejects path traversal (`..`, `\`, `%2e%2e`, `%2f`, `%5c`) and sensitive routes
 * such as `/compose`, `/pm/`, `/login`, `/user/`.
 */
export function sanitizeInternalNgaRoute(rawInput: string): string | null {
  const trimmed = (rawInput || '').trim();
  if (!trimmed) return null;
  if (/[\u0000-\u001F\u007F\\]/.test(trimmed)) return null;
  if (trimmed.includes('..') || /(?:%2e%2e|%2f|%5c)/i.test(trimmed)) return null;

  // Normalize ngamobileapp:///thread/123 or ngamobileapp://thread/123 -> /thread/123
  let normalized = trimmed
    .replace(/^ngamobileapp:\/\/\/+/i, '/')
    .replace(/^ngamobileapp:\/\/(?=(?:thread|board)\/)/i, '/');

  if (!normalized.startsWith('/')) return null;

  const hashIdx = normalized.indexOf('#');
  if (hashIdx >= 0) {
    normalized = normalized.slice(0, hashIdx);
  }

  const qIdx = normalized.indexOf('?');
  const rawPathname = qIdx >= 0 ? normalized.slice(0, qIdx) : normalized;
  const rawQuery = qIdx >= 0 ? normalized.slice(qIdx + 1) : '';

  let decodedPathname = rawPathname;
  try {
    decodedPathname = decodeURIComponent(rawPathname);
  } catch {
    return null;
  }
  if (decodedPathname.includes('..') || decodedPathname.includes('\\') || decodedPathname.includes('//')) {
    return null;
  }

  const threadMatch = rawPathname.match(/^\/thread\/(\d{1,14})$/);
  if (threadMatch?.[1]) {
    const tid = Number(threadMatch[1]);
    if (!Number.isSafeInteger(tid) || tid <= 0) return null;
    const params = parseSafeQueryParams(rawQuery);
    const q: string[] = [];
    const pageRaw = params.get('page');
    if (pageRaw && /^\d{1,6}$/.test(pageRaw)) {
      const page = Number(pageRaw);
      if (page > 1) q.push(`page=${page}`);
    }
    const pidRaw = params.get('pid');
    if (pidRaw && /^\d{1,14}$/.test(pidRaw)) {
      const pid = Number(pidRaw);
      if (pid > 0) q.push(`pid=${pid}`);
    }
    const authorRaw = params.get('authorid');
    if (authorRaw && /^\d{1,14}$/.test(authorRaw)) {
      const authorid = Number(authorRaw);
      if (authorid > 0) q.push(`authorid=${authorid}`);
    }
    return q.length > 0 ? `/thread/${tid}?${q.join('&')}` : `/thread/${tid}`;
  }

  const boardMatch = rawPathname.match(/^\/board\/(-?\d{1,10})$/);
  if (boardMatch?.[1]) {
    const fid = Number(boardMatch[1]);
    if (!Number.isSafeInteger(fid)) return null;
    const params = parseSafeQueryParams(rawQuery);
    const stidRaw = params.get('stid');
    const stid = stidRaw && /^\d{1,12}$/.test(stidRaw) && Number(stidRaw) > 0 ? stidRaw : undefined;
    if (fid === 0 && !stid) return null;
    return stid ? `/board/${fid}?stid=${stid}` : `/board/${fid}`;
  }

  return null;
}

function extractEmbeddedUrl(input: string): string {
  const trimmed = input.trim();
  if (/\s/.test(trimmed) || (!/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) && trimmed.includes('://'))) {
    const embedded = trimmed.match(
      /(?:ngamobileapp|ngabbs|nga|https?):\/\/[A-Za-z0-9\-._~:/?#[\]@!$&'*+,;=%]+/i
    );
    if (embedded?.[0]) {
      return embedded[0].replace(/[,.!?;:)]+$/, '');
    }
  }
  return trimmed;
}

function resolveCollectionStidFallback(
  rawUrl: string
): { target: NgaShareTarget; route: string } | null {
  const candidate = extractEmbeddedUrl(rawUrl);
  if (!candidate) return null;

  const isCustomScheme = /^(?:nga|ngabbs|ngamobileapp):\/\//i.test(candidate);
  let isTrustedWeb = false;
  if (!isCustomScheme) {
    try {
      const parsedUrl = new URL(candidate);
      if (parsedUrl.protocol === 'https:' || parsedUrl.protocol === 'http:') {
        isTrustedWeb = isTrustedNgaWebHost(parsedUrl.hostname);
      }
    } catch {
      return null;
    }
  }

  if (!isCustomScheme && !isTrustedWeb) return null;

  const stidMatch = candidate.match(/[?&]stid=(\d{1,12})(?:&|#|$)/i);
  if (!stidMatch?.[1]) return null;
  const stid = stidMatch[1];
  if (Number(stid) <= 0) return null;

  const fidMatch = candidate.match(/[?&]fid=(-?\d{1,10})(?:&|#|$)/i);
  const fid = fidMatch?.[1] && Number.isSafeInteger(Number(fidMatch[1])) ? Number(fidMatch[1]) : 0;
  const safeRoute = sanitizeInternalNgaRoute(`/board/${fid}?stid=${stid}`);
  if (!safeRoute) return null;

  return {
    target: { kind: 'board', fid },
    route: safeRoute,
  };
}

export function markAndCheckDuplicateNgaRoute(route: string, windowMs = 2600): boolean {
  const now = Date.now();
  if (route === lastHandledRoute && now - lastHandledAt < windowMs) {
    return true;
  }
  lastHandledRoute = route;
  lastHandledAt = now;
  return false;
}

export function resetDuplicateNgaRouteState(): void {
  lastHandledRoute = '';
  lastHandledAt = 0;
}

export function resolveIncomingNgaTarget(
  rawInput: string
): { target: NgaShareTarget; route: string } | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  // Normalize triple-slash ngamobileapp:///thread/12345 -> ngamobileapp://thread/12345
  // so parseNgaShareLink handles it cleanly even across older link parsers.
  const normalizedForShare = trimmed.replace(/ngamobileapp:\/\/\/+/gi, 'ngamobileapp://');

  const parsed = parseNgaShareLink(normalizedForShare);
  if (parsed) {
    let route = buildNgaRouteFromShare(parsed);
    // Preserve stid= on board/collection links when parseNgaShareLink only extracted fid
    if (parsed.kind === 'board' && !/[?&]stid=/i.test(route)) {
      const stidMatch = normalizedForShare.match(/[?&]stid=(\d{1,12})(?:&|#|$)/i);
      if (stidMatch?.[1] && Number(stidMatch[1]) > 0) {
        route = `${route}?stid=${stidMatch[1]}`;
      }
    }
    const safeRoute = sanitizeInternalNgaRoute(route);
    if (!safeRoute) return null;
    return { target: parsed, route: safeRoute };
  }

  return resolveCollectionStidFallback(normalizedForShare);
}
