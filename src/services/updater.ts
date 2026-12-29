export const GITHUB_OWNER = 'xy714490423-creator';
export const GITHUB_REPO = 'nga-mobile-app';

const OFFICIAL_RELEASE_PREFIX = `/${GITHUB_OWNER}/${GITHUB_REPO}/releases/download/`;
const SHA256_HEX_RE = /^[0-9a-fA-F]{64}$/;

export type UpdateRouteId =
  | 'ghproxy_org'
  | 'hk_ghproxy'
  | 'ghfast'
  | 'github_direct'
  | 'custom';

export interface UpdateDownloadRoute {
  id: UpdateRouteId;
  label: string;
  hint: string;
  prefix: string;
}

export const UPDATE_DOWNLOAD_ROUTES: UpdateDownloadRoute[] = [
  {
    id: 'ghproxy_org',
    label: '国内加速 1',
    hint: 'gh-proxy.org（免梯推荐）',
    prefix: 'https://gh-proxy.org/',
  },
  {
    id: 'hk_ghproxy',
    label: '国内加速 2',
    hint: 'hk.gh-proxy.org（香港线路）',
    prefix: 'https://hk.gh-proxy.org/',
  },
  {
    id: 'ghfast',
    label: '国内加速 3',
    hint: 'ghfast.top（备用加速）',
    prefix: 'https://ghfast.top/',
  },
  {
    id: 'github_direct',
    label: 'GitHub 直连',
    hint: '官方源（已开 VPN 推荐）',
    prefix: '',
  },
  {
    id: 'custom',
    label: '自定义镜像',
    hint: '填写 HTTPS 加速前缀',
    prefix: '',
  },
];

export interface ReleaseManifest {
  version: string;
  versionCode: number;
  tag: string;
  apkName: string;
  apkSize?: number;
  sha256?: string;
  githubUrl: string;
  mirrorUrls?: string[];
  notes?: string;
  publishedAt?: string;
}

export type ManifestSourceKind =
  | 'github_api'
  | 'github_raw'
  | 'jsdelivr'
  | 'mirror'
  | 'custom_mirror';

export type ManifestSourceTrust = 'official' | 'mirror';

export interface ManifestCandidate {
  manifest: ReleaseManifest;
  sourceLabel: string;
  sourceKind?: ManifestSourceKind;
  trust?: ManifestSourceTrust;
}

export interface UpdateCheckResult {
  hasUpdate: boolean;
  currentVersion: string;
  currentVersionCode: number;
  latest: ReleaseManifest;
  sourceLabel: string;
}

export function isValidSha256(raw?: string | null): boolean {
  if (typeof raw !== 'string') return false;
  return SHA256_HEX_RE.test(raw.trim());
}

export function isValidApkFileName(name: string): boolean {
  const trimmed = name.trim();
  if (!trimmed || trimmed.length > 180) return false;
  if (trimmed.includes('/') || trimmed.includes('\\') || trimmed.includes('..')) return false;
  if (trimmed.startsWith('.')) return false;
  return /^[A-Za-z0-9][A-Za-z0-9._-]*\.apk$/i.test(trimmed);
}

export function isPrivateOrLocalHostname(hostname: string): boolean {
  const unbracketed = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  const clean = unbracketed.endsWith('.') ? unbracketed.slice(0, -1) : unbracketed;
  if (!clean) return true;

  if (
    clean === 'localhost' ||
    clean.endsWith('.localhost') ||
    clean.endsWith('.local') ||
    clean.endsWith('.internal')
  ) {
    return true;
  }

  // Reject bare integer/hex/short IPv4 literals (e.g. 2130706433, 0x7f000001, 127.1)
  if (/^(?:0x[0-9a-f]+|\d+)$/i.test(clean) || /^\d+(?:\.\d+){1,2}$/.test(clean)) {
    return true;
  }

  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(clean);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    const c = Number(ipv4Match[3]);
    const d = Number(ipv4Match[4]);
    if (a > 255 || b > 255 || c > 255 || d > 255) return true;
    if (a === 0 || a === 10 || a === 127 || a >= 224) return true;
    if (a === 100 && (b & 0xc0) === 64) return true; // CGNAT & Alibaba metadata
    if (a === 169 && b === 254) return true; // link-local & cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
    // Intentionally allow 198.18.0.0/15 (Clash/Mihomo/FlClash/sing-box Fake-IP pool)
    if (a === 198 && b === 51 && c === 100) return true;
    if (a === 203 && b === 0 && c === 113) return true;
    return false;
  }

  // Only perform IPv6 prefix checks when hostname actually contains ':' so public domains
  // starting with fc/fd/fe80 (e.g. fc-mirror.example.com, fdproxy.org) are never misclassified.
  if (clean.includes(':')) {
    if (clean === '::' || clean === '::1') return true;
    if (/^(?:0+:)+0*(?:0|1)?$/.test(clean)) return true;

    const v4MappedMatch = /^(?:::|(?:0+:){5})ffff:(.+)$/i.exec(clean);
    if (v4MappedMatch) {
      const mapped = v4MappedMatch[1];
      if (mapped.includes('.')) return isPrivateOrLocalHostname(mapped);
      const hexParts = mapped.split(':');
      if (
        hexParts.length === 2 &&
        /^[0-9a-f]{1,4}$/i.test(hexParts[0]) &&
        /^[0-9a-f]{1,4}$/i.test(hexParts[1])
      ) {
        const hi = parseInt(hexParts[0], 16);
        const lo = parseInt(hexParts[1], 16);
        return isPrivateOrLocalHostname(
          `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`
        );
      }
      return true;
    }

    if (/^::\d+\.\d+\.\d+\.\d+$/.test(clean)) {
      return isPrivateOrLocalHostname(clean.slice(2));
    }
    const v4CompatHexMatch = /^(?:::|(?:0+:){6})([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(clean);
    if (v4CompatHexMatch) {
      const hi = parseInt(v4CompatHexMatch[1], 16);
      const lo = parseInt(v4CompatHexMatch[2], 16);
      return isPrivateOrLocalHostname(
        `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`
      );
    }

    if (/^0*64:0*ff9b::/i.test(clean)) {
      const tail = clean.replace(/^0*64:0*ff9b::/i, '');
      if (tail.includes('.')) return isPrivateOrLocalHostname(tail);
      const hexParts = tail.split(':');
      if (
        hexParts.length === 2 &&
        /^[0-9a-f]{1,4}$/i.test(hexParts[0]) &&
        /^[0-9a-f]{1,4}$/i.test(hexParts[1])
      ) {
        const hi = parseInt(hexParts[0], 16);
        const lo = parseInt(hexParts[1], 16);
        return isPrivateOrLocalHostname(
          `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`
        );
      }
      return true;
    }

    const parts = clean.split(':');
    const first = parts[0] ?? '';
    if (first !== '' && !/^[0-9a-f]{1,4}$/i.test(first)) return true;
    const h0 = first === '' ? 0 : parseInt(first, 16);
    // fe80::/10 link-local, fec0::/10 site-local
    if ((h0 & 0xffc0) === 0xfe80 || (h0 & 0xffc0) === 0xfec0) return true;
    // ff00::/8 multicast
    if ((h0 & 0xff00) === 0xff00) return true;
    // ULA fc00::/7 (includes fd00::/8 & fd00:ec2::254), while allowing Fake-IP fc00::/18
    if ((h0 & 0xfe00) === 0xfc00) {
      const second = parts[1] ?? '';
      if (second !== '' && !/^[0-9a-f]{1,4}$/i.test(second)) return true;
      const h1 = second === '' ? 0 : parseInt(second, 16);
      const isFakeIpV6 = h0 === 0xfc00 && h1 >= 0 && h1 <= 0x3fff;
      if (!isFakeIpV6) return true;
    }
    return false;
  }

  return false;
}

export function isValidHttpsUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  try {
    const u = new URL(trimmed);
    if (u.protocol !== 'https:') return false;
    if (!u.hostname) return false;
    if (u.username || u.password) return false;
    if (isPrivateOrLocalHostname(u.hostname)) return false;
    return true;
  } catch {
    return false;
  }
}

export function isValidOfficialReleaseUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  if (trimmed.includes('\\') || trimmed.includes('..')) return false;
  if (/(?:%2e|%2f|%5c)/i.test(trimmed)) return false;
  if (trimmed.includes('?') || trimmed.includes('#')) return false;
  try {
    const u = new URL(trimmed);
    if (u.protocol !== 'https:') return false;
    if (u.hostname.toLowerCase() !== 'github.com') return false;
    if (u.port !== '') return false;
    if (u.username || u.password) return false;
    if (u.search || u.hash) return false;
    if (!u.pathname.startsWith(OFFICIAL_RELEASE_PREFIX)) return false;
    const rest = u.pathname.slice(OFFICIAL_RELEASE_PREFIX.length);
    const segments = rest.split('/');
    if (segments.length !== 2) return false;
    const [tagSegment, fileSegment] = segments;
    if (!tagSegment || tagSegment === '.' || tagSegment === '..') return false;
    if (!isValidApkFileName(fileSegment)) return false;
    return true;
  } catch {
    return false;
  }
}

interface ParsedSemver {
  core: number[];
  prerelease: string[];
}

function parseSemver(raw: string): ParsedSemver {
  const cleaned = raw.trim().replace(/^v/i, '').split('+')[0] || '';
  const dashIdx = cleaned.indexOf('-');
  const coreRaw = dashIdx >= 0 ? cleaned.slice(0, dashIdx) : cleaned;
  const preRaw = dashIdx >= 0 ? cleaned.slice(dashIdx + 1) : '';
  const core = coreRaw
    .split('.')
    .map((part) => Number(part.replace(/\D/g, '')) || 0);
  const prerelease = preRaw
    ? preRaw
        .split('.')
        .map((part) => part.trim())
        .filter(Boolean)
    : [];
  return { core, prerelease };
}

export function compareSemver(a: string, b: string): number {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  const coreLen = Math.max(pa.core.length, pb.core.length, 3);
  for (let i = 0; i < coreLen; i++) {
    const va = pa.core[i] ?? 0;
    const vb = pb.core[i] ?? 0;
    if (va !== vb) return va > vb ? 1 : -1;
  }

  const aHasPre = pa.prerelease.length > 0;
  const bHasPre = pb.prerelease.length > 0;
  if (!aHasPre && !bHasPre) return 0;
  // Per SemVer 2.0.0: a normal version has higher precedence than a pre-release version (1.5.0-beta.1 < 1.5.0)
  if (!aHasPre && bHasPre) return 1;
  if (aHasPre && !bHasPre) return -1;

  const preLen = Math.max(pa.prerelease.length, pb.prerelease.length);
  for (let i = 0; i < preLen; i++) {
    const idA = pa.prerelease[i];
    const idB = pb.prerelease[i];
    if (idA === undefined) return -1;
    if (idB === undefined) return 1;
    if (idA === idB) continue;

    const numA = /^\d+$/.test(idA);
    const numB = /^\d+$/.test(idB);
    if (numA && numB) {
      const nA = Number(idA);
      const nB = Number(idB);
      if (nA !== nB) return nA > nB ? 1 : -1;
      continue;
    }
    // Numeric identifiers always have lower precedence than non-numeric identifiers
    if (numA && !numB) return -1;
    if (!numA && numB) return 1;
    return idA > idB ? 1 : -1;
  }
  return 0;
}

export function isNewerRelease(
  remote: { version: string; versionCode?: number },
  local: { version: string; versionCode: number }
): boolean {
  if (
    typeof remote.versionCode === 'number' &&
    remote.versionCode > 0 &&
    local.versionCode > 0
  ) {
    if (remote.versionCode !== local.versionCode) {
      return remote.versionCode > local.versionCode;
    }
  }
  return compareSemver(remote.version, local.version) > 0;
}

export function normalizeMirrorPrefix(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/\s/.test(trimmed)) return '';

  // Reject any explicit non-HTTPS scheme (e.g. http://, javascript:, file://, data:)
  const hasExplicitScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:(?:\/\/|(?!\d+(?:\/|$)))/.test(trimmed);
  if (hasExplicitScheme && !/^https:\/\//i.test(trimmed)) {
    return '';
  }

  const candidate = /^https:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:') return '';
    if (!parsed.hostname) return '';
    if (parsed.username || parsed.password) return '';
    if (parsed.search || parsed.hash || trimmed.includes('?') || trimmed.includes('#')) return '';
    if (isPrivateOrLocalHostname(parsed.hostname)) {
      return '';
    }
    const serialized = parsed.toString();
    return serialized.endsWith('/') ? serialized : `${serialized}/`;
  } catch {
    return '';
  }
}

export function buildAcceleratedUrl(
  githubUrl: string,
  routeId: UpdateRouteId,
  customPrefix = ''
): string {
  const cleanUrl = githubUrl.trim();
  if (!cleanUrl || !isValidOfficialReleaseUrl(cleanUrl)) return '';
  if (routeId === 'github_direct') return cleanUrl;
  if (routeId === 'custom') {
    if (!customPrefix.trim()) return cleanUrl;
    const prefix = normalizeMirrorPrefix(customPrefix);
    return prefix ? `${prefix}${cleanUrl}` : '';
  }
  const route = UPDATE_DOWNLOAD_ROUTES.find((r) => r.id === routeId);
  if (!route || !route.prefix) return cleanUrl;
  const safePrefix = normalizeMirrorPrefix(route.prefix);
  return safePrefix ? `${safePrefix}${cleanUrl}` : cleanUrl;
}

export function formatBytes(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return '未知大小';
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(0)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 6000): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'Cache-Control': 'no-cache',
      },
      cache: 'no-store',
      credentials: 'omit',
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

export function parseManifestPayload(raw: unknown): ReleaseManifest | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  const version = String(rec.version || '').trim().replace(/^v/i, '');
  const githubUrl = String(rec.githubUrl || '').trim();
  if (!version || !isValidOfficialReleaseUrl(githubUrl)) return null;

  const versionCode = Number(rec.versionCode || 0) || 0;
  const tag = String(rec.tag || `v${version}`).trim();
  const apkName = String(rec.apkName || `nga-mobile-app-v${version}.apk`).trim();
  if (!isValidApkFileName(apkName)) return null;

  const apkSizeNum = Number(rec.apkSize || 0);
  const apkSize = Number.isFinite(apkSizeNum) && apkSizeNum > 0 ? apkSizeNum : undefined;

  let sha256: string | undefined;
  if (rec.sha256 !== undefined && rec.sha256 !== null && String(rec.sha256).trim() !== '') {
    const candidateSha = String(rec.sha256).trim();
    if (!isValidSha256(candidateSha)) {
      return null;
    }
    sha256 = candidateSha.toUpperCase();
  }

  const notes = typeof rec.notes === 'string' ? rec.notes.trim() : undefined;
  const publishedAt = typeof rec.publishedAt === 'string' ? rec.publishedAt : undefined;
  const mirrorUrls = Array.isArray(rec.mirrorUrls)
    ? rec.mirrorUrls
        .map((x) => String(x).trim())
        .filter((u) => isValidHttpsUrl(u))
    : undefined;

  return {
    version,
    versionCode,
    tag,
    apkName,
    apkSize,
    sha256,
    githubUrl,
    mirrorUrls,
    notes,
    publishedAt,
  };
}

function extractReleaseBodySha256(body: string): string | undefined {
  if (!body) return undefined;

  // Prefer the last line-anchored SHA-256 entry (CI appends "\n\nSHA-256: `<64-hex>`" at the bottom)
  const anchoredRe = /(?:^|\r?\n)\s*(?:[-*•]\s*)?SHA-?256\s*[:：]\s*`?([0-9a-fA-F]{64})`?(?:\s|$)/gi;
  let lastAnchored: string | undefined;
  let match: RegExpExecArray | null;
  while ((match = anchoredRe.exec(body)) !== null) {
    if (match[1] && isValidSha256(match[1])) {
      lastAnchored = match[1].toUpperCase();
    }
  }
  if (lastAnchored) return lastAnchored;

  // Fallback: last SHA-256 64-hex occurrence anywhere in the body
  const fallbackRe = /SHA-?256[:：\s`]*([0-9a-fA-F]{64})/gi;
  let lastFallback: string | undefined;
  while ((match = fallbackRe.exec(body)) !== null) {
    if (match[1] && isValidSha256(match[1])) {
      lastFallback = match[1].toUpperCase();
    }
  }
  return lastFallback;
}

export function parseGitHubReleasePayload(raw: unknown): ReleaseManifest | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  if (rec.draft === true) return null;

  const tag = String(rec.tag_name || '').trim();
  const version = tag.replace(/^v/i, '');
  const assets = Array.isArray(rec.assets) ? (rec.assets as Record<string, unknown>[]) : [];
  const apkAsset = assets.find((a) => {
    const name = String(a?.name || '').trim();
    const dlUrl = String(a?.browser_download_url || '').trim();
    return isValidApkFileName(name) && isValidOfficialReleaseUrl(dlUrl);
  });
  const githubUrl = String(apkAsset?.browser_download_url || '').trim();
  if (!version || !isValidOfficialReleaseUrl(githubUrl)) return null;

  const apkName = String(apkAsset?.name || `nga-mobile-app-v${version}.apk`).trim();
  if (!isValidApkFileName(apkName)) return null;

  const body = typeof rec.body === 'string' ? rec.body.trim() : '';
  const sha256 = extractReleaseBodySha256(body);

  return {
    version,
    versionCode: 0,
    tag: tag || `v${version}`,
    apkName,
    apkSize: Number(apkAsset?.size || 0) || undefined,
    sha256,
    githubUrl,
    notes: body || undefined,
    publishedAt: typeof rec.published_at === 'string' ? rec.published_at : undefined,
  };
}

function isOfficialCandidate(candidate: ManifestCandidate): boolean {
  if (candidate.trust === 'official') return true;
  if (candidate.trust === 'mirror') return false;
  if (
    candidate.sourceKind === 'github_api' ||
    candidate.sourceKind === 'github_raw' ||
    candidate.sourceKind === 'jsdelivr'
  ) {
    return true;
  }
  if (candidate.sourceKind === 'mirror' || candidate.sourceKind === 'custom_mirror') {
    return false;
  }
  const label = candidate.sourceLabel.toLowerCase();
  return (
    label.includes('github 官方') ||
    label.includes('github raw') ||
    label.includes('raw.githubusercontent') ||
    label.includes('jsdelivr')
  );
}

function pickBestWithinPool(pool: ManifestCandidate[]): ManifestCandidate | null {
  if (!pool.length) return null;
  let best = pool[0];
  for (let i = 1; i < pool.length; i++) {
    const cur = pool[i];
    const curIsNewer = isNewerRelease(cur.manifest, {
      version: best.manifest.version,
      versionCode: best.manifest.versionCode,
    });
    if (curIsNewer) {
      best = cur;
      continue;
    }
    const bestIsNewer = isNewerRelease(best.manifest, {
      version: cur.manifest.version,
      versionCode: cur.manifest.versionCode,
    });
    if (!bestIsNewer) {
      const curRich =
        (cur.manifest.versionCode > 0 ? 4 : 0) +
        (isValidSha256(cur.manifest.sha256) ? 2 : 0) +
        (cur.manifest.notes ? 1 : 0);
      const bestRich =
        (best.manifest.versionCode > 0 ? 4 : 0) +
        (isValidSha256(best.manifest.sha256) ? 2 : 0) +
        (best.manifest.notes ? 1 : 0);
      if (curRich > bestRich) {
        best = cur;
      }
    }
  }
  return best;
}

export function pickNewestManifestCandidate(
  results: ManifestCandidate[]
): ManifestCandidate | null {
  if (!results.length) return null;

  // Reject any candidate with non-official download URL or unsafe APK filename
  const structurallyValid = results.filter(
    (c) =>
      c?.manifest &&
      isValidOfficialReleaseUrl(c.manifest.githubUrl) &&
      isValidApkFileName(c.manifest.apkName)
  );
  if (!structurallyValid.length) return null;

  // Strictly require 64-char hex SHA-256 for trusted candidates
  const shaVerified = structurallyValid.filter((c) => isValidSha256(c.manifest.sha256));
  const officialVerified = shaVerified.filter((c) => isOfficialCandidate(c));
  const mirrorVerified = shaVerified.filter((c) => !isOfficialCandidate(c));

  // 1. Authoritative official sources (github_api / github_raw / jsdelivr) always take precedence;
  //    a third-party reverse proxy can NEVER spoof a higher version to override official sources.
  if (officialVerified.length > 0) {
    const bestOfficial = pickBestWithinPool(officialVerified)!;
    // If only github_api responded (versionCode === 0), allow enriching versionCode ONLY from
    // a mirror whose version, githubUrl, and 64-char SHA-256 match the official candidate identically.
    if (bestOfficial.manifest.versionCode === 0 && mirrorVerified.length > 0) {
      const matchingMirror = mirrorVerified.find(
        (m) =>
          m.manifest.versionCode > 0 &&
          m.manifest.version === bestOfficial.manifest.version &&
          m.manifest.githubUrl === bestOfficial.manifest.githubUrl &&
          m.manifest.sha256?.toUpperCase() === bestOfficial.manifest.sha256?.toUpperCase()
      );
      if (matchingMirror) {
        return {
          ...bestOfficial,
          manifest: {
            ...bestOfficial.manifest,
            versionCode: matchingMirror.manifest.versionCode,
          },
        };
      }
    }
    return bestOfficial;
  }

  // 2. If official sources returned a valid release without SHA-256 (e.g. body omitted hash),
  //    still treat official version as authoritative ceiling rather than letting an unverified proxy hijack.
  const officialUnverified = structurallyValid.filter((c) => isOfficialCandidate(c));
  if (officialUnverified.length > 0) {
    const bestOfficialNoSha = pickBestWithinPool(officialUnverified)!;
    // Only accept a mirror's SHA-256 if version & githubUrl match official AND >= 2 mirrors agree on that SHA-256
    if (mirrorVerified.length >= 2) {
      const sameReleaseMirrors = mirrorVerified.filter(
        (m) =>
          m.manifest.version === bestOfficialNoSha.manifest.version &&
          m.manifest.githubUrl === bestOfficialNoSha.manifest.githubUrl
      );
      const shaCounts = new Map<string, ManifestCandidate[]>();
      for (const m of sameReleaseMirrors) {
        const key = m.manifest.sha256!.toUpperCase();
        const arr = shaCounts.get(key) || [];
        arr.push(m);
        shaCounts.set(key, arr);
      }
      let quorumGroup: ManifestCandidate[] | null = null;
      for (const group of shaCounts.values()) {
        if (group.length >= 2 && (!quorumGroup || group.length > quorumGroup.length)) {
          quorumGroup = group;
        }
      }
      if (quorumGroup) {
        const agreed = quorumGroup[0];
        return {
          ...bestOfficialNoSha,
          manifest: {
            ...bestOfficialNoSha.manifest,
            versionCode:
              bestOfficialNoSha.manifest.versionCode || agreed.manifest.versionCode,
            sha256: agreed.manifest.sha256,
          },
        };
      }
    }
    return bestOfficialNoSha;
  }

  // 3. All official sources unreachable: fall back to strictly validated mirrors (valid official githubUrl + 64-hex SHA-256).
  //    When multiple mirrors respond, require consensus/majority agreement if any quorum exists so a single rogue mirror
  //    cannot spoof a fake high version.
  if (mirrorVerified.length === 0) return null;
  if (mirrorVerified.length === 1) return mirrorVerified[0];

  const groups = new Map<string, ManifestCandidate[]>();
  for (const m of mirrorVerified) {
    const key = `${m.manifest.version}|${m.manifest.versionCode}|${m.manifest.sha256!.toUpperCase()}|${m.manifest.githubUrl}`;
    const arr = groups.get(key) || [];
    arr.push(m);
    groups.set(key, arr);
  }

  let maxVotes = 0;
  for (const arr of groups.values()) {
    if (arr.length > maxVotes) maxVotes = arr.length;
  }

  // Prefer groups matching the highest consensus vote count (beats any lone spoofed high-version proxy)
  const topVotedReps: ManifestCandidate[] = [];
  for (const arr of groups.values()) {
    if (arr.length === maxVotes) {
      topVotedReps.push(arr[0]);
    }
  }

  return pickBestWithinPool(topVotedReps);
}

export async function checkForAppUpdate(params: {
  currentVersion: string;
  currentVersionCode: number;
  customMirror?: string;
}): Promise<UpdateCheckResult> {
  const bust = Date.now();
  const rawManifestUrl = `https://raw.githubusercontent.com/${GITHUB_OWNER}/${GITHUB_REPO}/main/release-manifest.json`;

  const candidates: Array<{
    label: string;
    url: string;
    payloadKind: 'manifest' | 'github_api';
    sourceKind: ManifestSourceKind;
    trust: ManifestSourceTrust;
  }> = [];

  const cleanCustom = normalizeMirrorPrefix(params.customMirror || '');
  if (cleanCustom) {
    candidates.push({
      label: '自定义镜像',
      url: `${cleanCustom}${rawManifestUrl}?t=${bust}`,
      payloadKind: 'manifest',
      sourceKind: 'custom_mirror',
      trust: 'mirror',
    });
  }

  candidates.push(
    {
      label: 'GitHub 官方 API',
      url: `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`,
      payloadKind: 'github_api',
      sourceKind: 'github_api',
      trust: 'official',
    },
    {
      label: 'GitHub 官方 Raw',
      url: `${rawManifestUrl}?t=${bust}`,
      payloadKind: 'manifest',
      sourceKind: 'github_raw',
      trust: 'official',
    },
    {
      label: 'jsDelivr GCore CDN',
      url: `https://gcore.jsdelivr.net/gh/${GITHUB_OWNER}/${GITHUB_REPO}@main/release-manifest.json?t=${bust}`,
      payloadKind: 'manifest',
      sourceKind: 'jsdelivr',
      trust: 'official',
    },
    {
      label: 'jsDelivr 国内 CDN',
      url: `https://cdn.jsdelivr.net/gh/${GITHUB_OWNER}/${GITHUB_REPO}@main/release-manifest.json?t=${bust}`,
      payloadKind: 'manifest',
      sourceKind: 'jsdelivr',
      trust: 'official',
    },
    {
      label: 'gh-proxy 实时节点',
      url: `https://gh-proxy.org/${rawManifestUrl}?t=${bust}`,
      payloadKind: 'manifest',
      sourceKind: 'mirror',
      trust: 'mirror',
    },
    {
      label: '香港实时加速节点',
      url: `https://hk.gh-proxy.org/${rawManifestUrl}?t=${bust}`,
      payloadKind: 'manifest',
      sourceKind: 'mirror',
      trust: 'mirror',
    },
    {
      label: 'ghfast 实时节点',
      url: `https://ghfast.top/${rawManifestUrl}?t=${bust}`,
      payloadKind: 'manifest',
      sourceKind: 'mirror',
      trust: 'mirror',
    }
  );

  const settled = await Promise.allSettled(
    candidates.map(async (source) => {
      const json = await fetchJsonWithTimeout<unknown>(source.url, 4800);
      const latest =
        source.payloadKind === 'manifest'
          ? parseManifestPayload(json)
          : parseGitHubReleasePayload(json);
      if (!latest) {
        throw new Error('返回数据格式或安全校验无效');
      }
      return {
        manifest: latest,
        sourceLabel: source.label,
        sourceKind: source.sourceKind,
        trust: source.trust,
      } satisfies ManifestCandidate;
    })
  );

  const validResults: ManifestCandidate[] = [];
  const errors: string[] = [];
  settled.forEach((entry, idx) => {
    if (entry.status === 'fulfilled') {
      validResults.push(entry.value);
    } else {
      const msg = entry.reason instanceof Error ? entry.reason.message : '失败';
      errors.push(`${candidates[idx].label}: ${msg}`);
    }
  });

  const best = pickNewestManifestCandidate(validResults);
  if (best) {
    return {
      hasUpdate: isNewerRelease(best.manifest, {
        version: params.currentVersion,
        versionCode: params.currentVersionCode,
      }),
      currentVersion: params.currentVersion,
      currentVersionCode: params.currentVersionCode,
      latest: best.manifest,
      sourceLabel: best.sourceLabel,
    };
  }

  throw new Error(
    `全部更新线路均未响应，请检查网络或配置自定义加速镜像（${errors.slice(0, 2).join('；')}）`
  );
}
