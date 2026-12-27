import { Buffer } from 'buffer';

import { FALLBACK_CATEGORIES, getBoardKey, type BoardCategory, type BoardEntry } from '../constants/boards';
import type {
  NgaFavorFolder,
  NgaHotDays,
  NgaHotWindowMatch,
  NgaNotificationsResult,
  NgaPmDetailResult,
  NgaPmMessage,
  NgaPmThread,
  NgaPostAttachment,
  NgaPostComment,
  NgaPostItem,
  NgaReplyNotification,
  NgaSession,
  NgaSubForum,
  NgaThreadDetailResult,
  NgaThreadItem,
  NgaThreadListResult,
  NgaUserProfile,
} from '../types/nga';
import {
  buildCookieHeader,
  decodeNgaBuffer,
  getAnonyName,
  normalizeNgaImageHost,
  normalizeObjectList,
  parseNgaJson,
  parseTitleFont,
  resolveAvatarUrl,
  resolveImageUrl,
  unescapeNgaHtml,
  upgradeToHttps,
} from './ngaJson';

export interface NgaUploadedAttachment {
  attachments: string;
  attachmentsCheck: string;
  url: string;
  previewUrl: string;
  isThumb?: boolean;
}

export interface NgaCheckInStat {
  continued: number;
  sum: number;
  lastTime: number;
  checkedInToday: boolean;
  moneyCopper?: number;
  moneyN?: number;
}

export interface NgaMissionClaimItem {
  mid: number;
  label: string;
  claimed: boolean;
  alreadyCompleted: boolean;
  message: string;
}

export interface NgaCheckInMissionSummary {
  items: NgaMissionClaimItem[];
  claimedCount: number;
  copperDelta: number;
  moneyNDelta: number;
  summaryText: string;
}

export const NGA_CHECKIN_MISSIONS: ReadonlyArray<{ mid: number; label: string }> = [
  { mid: 2, label: '每日签到铜币' },
  { mid: 131, label: 'APP 签到任务' },
  { mid: 30, label: '连续签到奖励' },
];

export function parseMissionClaimPayload(
  payload: Record<string, unknown>,
  mid: number,
  label: string
): NgaMissionClaimItem {
  const err = extractApiError(payload);
  if (err) {
    const msg = err.message;
    const alreadyCompleted = /已完成|已经完成|已领取|已经领取|重复|已签到|已经签到|达上限|次数/.test(msg);
    return {
      mid,
      label,
      claimed: false,
      alreadyCompleted,
      message: msg,
    };
  }

  const data = (payload.data || payload.result || payload) as Record<string, unknown>;
  let msg = '';
  if (typeof data['0'] === 'string' && data['0'].trim()) {
    msg = unescapeNgaHtml(data['0'].trim());
  } else if (typeof data['1'] === 'string' && data['1'].trim()) {
    msg = unescapeNgaHtml(data['1'].trim());
  } else if (typeof payload.msg === 'string' && payload.msg.trim()) {
    msg = unescapeNgaHtml(payload.msg.trim());
  } else {
    msg = '任务已提交';
  }

  const alreadyCompleted = /已经完成过|已领取过|重复领取|今天已经完成|今日已完成/.test(msg);
  return {
    mid,
    label,
    claimed: !alreadyCompleted,
    alreadyCompleted,
    message: msg,
  };
}

export function summarizeCheckInRewards(
  items: NgaMissionClaimItem[],
  beforeStat: NgaCheckInStat | null,
  afterStat: NgaCheckInStat | null
): NgaCheckInMissionSummary {
  const claimedCount = items.filter((it) => it.claimed).length;
  const beforeCopper = beforeStat?.moneyCopper;
  const afterCopper = afterStat?.moneyCopper;
  const beforeN = beforeStat?.moneyN;
  const afterN = afterStat?.moneyN;

  const copperDelta =
    beforeCopper !== undefined && afterCopper !== undefined
      ? Math.max(0, afterCopper - beforeCopper)
      : 0;
  const moneyNDelta =
    beforeN !== undefined && afterN !== undefined ? Math.max(0, afterN - beforeN) : 0;

  const rewardParts: string[] = [];
  if (copperDelta > 0) rewardParts.push(`+${copperDelta} 铜币`);
  if (moneyNDelta > 0) rewardParts.push(`+${moneyNDelta} N币`);

  let summaryText: string;
  if (rewardParts.length > 0) {
    summaryText = `已领签到奖励：${rewardParts.join(' · ')}`;
  } else if (claimedCount > 0) {
    summaryText = `已提交 ${claimedCount} 项签到奖励任务`;
  } else if (items.some((it) => it.alreadyCompleted)) {
    summaryText = '今日签到任务奖励已领取';
  } else {
    summaryText = '已同步签到任务（暂无新增可领奖励）';
  }

  return {
    items,
    claimedCount,
    copperDelta,
    moneyNDelta,
    summaryText,
  };
}

export function parseCheckInStatPayload(
  payload: Record<string, unknown>,
  nowMs = Date.now()
): NgaCheckInStat {
  const root = (payload.data || payload.result || payload) as Record<string, unknown> | unknown[];
  let signObj: Record<string, unknown> = {};
  let moneyObj: Record<string, unknown> = {};

  if (Array.isArray(root)) {
    if (root[0] && typeof root[0] === 'object') signObj = root[0] as Record<string, unknown>;
    if (root[1] && typeof root[1] === 'object') moneyObj = root[1] as Record<string, unknown>;
  } else if (root && typeof root === 'object') {
    const rec = root as Record<string, unknown>;
    const first = (rec['0'] || rec.sign_info || rec) as Record<string, unknown>;
    const second = (rec['1'] || rec.money_info || rec) as Record<string, unknown>;
    if (first && typeof first === 'object') signObj = first;
    if (second && typeof second === 'object') moneyObj = second;
  }

  const continued = Math.max(0, Number(signObj.continued ?? 0) || 0);
  const sum = Math.max(0, Number(signObj.sum ?? 0) || 0);
  const lastTime = Math.max(0, Number(signObj.last_time ?? signObj.lastTime ?? 0) || 0);
  // NGA check-in resets at midnight Beijing Time (UTC+8)
  const toBjtDay = (sec: number) => Math.floor((sec + 8 * 3600) / 86400);
  const checkedInToday =
    lastTime > 0 && toBjtDay(lastTime) === toBjtDay(Math.floor(nowMs / 1000));

  const rawMoney = moneyObj.money ?? signObj.money;
  const rawMoneyN = moneyObj.money_n ?? signObj.money_n;
  const moneyCopper =
    rawMoney !== undefined && rawMoney !== null && Number.isFinite(Number(rawMoney))
      ? Number(rawMoney)
      : undefined;
  const moneyN =
    rawMoneyN !== undefined && rawMoneyN !== null && Number.isFinite(Number(rawMoneyN))
      ? Number(rawMoneyN)
      : undefined;

  return {
    continued,
    sum,
    lastTime,
    checkedInToday,
    moneyCopper,
    moneyN,
  };
}

const NGA_BASE_URL = 'https://bbs.nga.cn';
const NGA_USER_AGENT = 'NGA_WP_JW';
const NGA_OFFICIAL_UA = 'Nga_Official/90900';

export class NgaApiError extends Error {
  readonly code?: number;
  readonly isAuthError: boolean;

  constructor(message: string, options?: { code?: number; isAuthError?: boolean }) {
    super(message);
    this.name = 'NgaApiError';
    this.code = options?.code;
    this.isAuthError = Boolean(options?.isAuthError);
  }
}

let cachedGuestJs = `${Math.floor(Date.now() / 1000)}`;

function encodeFormBody(params: Record<string, string | number | undefined>): string {
  const parts: string[] = [];
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined) continue;
    parts.push(`${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
  }
  return parts.join('&');
}

export function extractApiError(payload: Record<string, unknown>): NgaApiError | null {
  const errField = payload.error;
  const dataField = payload.data as Record<string, unknown> | undefined;
  const msgObj = dataField?.__MESSAGE as Record<string, unknown> | undefined;

  let rawMessage = '';
  let code: number | undefined;

  if (msgObj) {
    const codeVal = Number(msgObj['0']);
    if (Number.isFinite(codeVal)) code = codeVal;
    if (typeof msgObj['1'] === 'string' && msgObj['1'].trim()) {
      rawMessage = msgObj['1'].trim();
    }
  }

  if (!rawMessage && errField) {
    const errArr = normalizeObjectList<string>(errField);
    if (errArr.length > 0 && typeof errArr[0] === 'string') {
      rawMessage = errArr[0].trim();
    }
  }

  if (!rawMessage && typeof payload.code === 'number' && payload.code !== 0) {
    code = payload.code;
    rawMessage = typeof payload.msg === 'string' && payload.msg.trim()
      ? payload.msg.trim()
      : `NGA 接口返回错误 (${payload.code})`;
  }

  if (!rawMessage) return null;

  const isAuthError =
    code === 2048 ||
    rawMessage.includes('登录') ||
    rawMessage.includes('登入') ||
    rawMessage.includes('2048') ||
    rawMessage.includes('权限不足') ||
    rawMessage.includes('未登录');

  return new NgaApiError(unescapeNgaHtml(rawMessage), { code, isAuthError });
}

async function requestNga(
  path: string,
  options: {
    method?: 'GET' | 'POST';
    query?: Record<string, string | number | undefined>;
    form?: Record<string, string | number | undefined>;
    session?: NgaSession | null;
    userAgent?: string;
  } = {}
): Promise<Record<string, unknown>> {
  const method = options.method || 'GET';
  const qs = options.query ? encodeFormBody(options.query) : '';
  const url = `${NGA_BASE_URL}${path}${qs ? `?${qs}` : ''}`;

  const doFetch = async (): Promise<{ text: string; status: number }> => {
    const cookie = buildCookieHeader(options.session ?? null, cachedGuestJs);
    const headers: Record<string, string> = {
      'User-Agent': options.userAgent || NGA_USER_AGENT,
      Referer: `${NGA_BASE_URL}/`,
      'Cache-Control': 'no-cache, no-store, must-revalidate',
      Pragma: 'no-cache',
    };
    if (cookie) {
      headers.Cookie = cookie;
    }

    const fetchInit: RequestInit = {
      method,
      headers,
      cache: 'no-store',
      // Disable native Android OkHttp CookieJar so app_api.php's Set-Cookie
      // ("ngaPassportUid=guest...") can never overwrite our authenticated Cookie header.
      credentials: 'omit',
    };
    if (method === 'POST') {
      headers['Content-Type'] = 'application/x-www-form-urlencoded; charset=UTF-8';
      fetchInit.body = encodeFormBody(options.form || {});
    }

    const res = await fetch(url, fetchInit);
    const buf = await res.arrayBuffer();
    const text = decodeNgaBuffer(buf, res.headers.get('content-type'));
    return { text, status: res.status };
  };

  let { text, status } = await doFetch();

  // Recover automatically if NGA responds with ERROR:15 guestJs verification HTML
  if (!options.session && text.includes('guestJs=')) {
    const match = text.match(/guestJs=([^;'"]+)/);
    if (match?.[1]) {
      cachedGuestJs = match[1];
      ({ text, status } = await doFetch());
    }
  }

  const trimmed = text.trim();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('window.script_muti_get_var_store=')) {
    if (trimmed.includes('访客不能直接访问')) {
      throw new NgaApiError('访客校验受限，请稍后重试或登录 NGA 账号', { isAuthError: true });
    }
    if (status >= 400) {
      throw new NgaApiError(`NGA 服务返回异常状态 (${status})`);
    }
    throw new NgaApiError('NGA 返回了非预期网页响应，可能需要登录或网络受限');
  }

  const parsed = parseNgaJson<Record<string, unknown>>(trimmed);
  const apiErr = extractApiError(parsed);
  if (apiErr) {
    throw apiErr;
  }
  return parsed;
}

export function computeHasMorePages(
  receivedCount: number,
  perPage: number,
  currentPage: number,
  totalRows: number,
  addedUniqueCount?: number
): boolean {
  if (receivedCount <= 0) return false;
  if (addedUniqueCount !== undefined && addedUniqueCount <= 0) return false;
  const safePerPage = Math.max(1, perPage || 35);
  if (totalRows > currentPage * safePerPage) {
    return true;
  }
  return receivedCount >= Math.max(10, Math.floor(safePerPage * 0.5));
}

const PREVIEW_IMAGE_EXT_RE = /\.(jpe?g|png|gif|webp|bmp)(?:$|\?)/i;

const THREAD_THUMB_CACHE_MAX = 600;
const threadThumbCache = new Map<number, { urls: string[]; total: number } | null>();

function cacheThreadThumb(tid: number, value: { urls: string[]; total: number } | null): void {
  if (threadThumbCache.size >= THREAD_THUMB_CACHE_MAX) {
    const oldest = threadThumbCache.keys().next().value;
    if (oldest !== undefined) threadThumbCache.delete(oldest);
  }
  threadThumbCache.set(tid, value);
}

export function extractPreviewThumbnailsFromDetail(
  detail: NgaThreadDetailResult
): { urls: string[]; total: number } | null {
  const op = detail.posts.find((p) => p.lou === 0) || detail.posts[0];
  if (!op) return null;

  const seen = new Set<string>();
  const allUrls: string[] = [];
  const pushUrl = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    const resolved = resolveImageUrl(trimmed, detail.attachBaseUrl);
    if (resolved && !seen.has(resolved)) {
      seen.add(resolved);
      allUrls.push(resolved);
    }
  };

  for (const att of op.attachs || []) {
    if (att.type === 'img' || PREVIEW_IMAGE_EXT_RE.test(att.attachurl || att.url || '')) {
      pushUrl(att.url || att.attachurl);
    }
  }

  const content = op.content || '';
  if (content) {
    const imgTagRe = /\[img\]([\s\S]*?)\[\/img\]/gi;
    let m: RegExpExecArray | null;
    while ((m = imgTagRe.exec(content)) !== null) {
      const inner = (m[1] || '').trim();
      if (inner && !inner.startsWith('[') && !inner.includes('\n')) {
        pushUrl(inner);
      }
    }
  }

  if (allUrls.length === 0) return null;
  return { urls: allUrls.slice(0, 3), total: allUrls.length };
}

export function extractAppApiThreadThumbnails(
  payload: Record<string, unknown>
): Map<number, { urls: string[]; total: number }> {
  const map = new Map<number, { urls: string[]; total: number }>();
  const result = (payload.result || payload.data || payload) as Record<string, unknown>;
  const attachPrefix = String(result.attachPrefix || 'https://img.nga.cn/attachments/');
  const rawList = Array.isArray(result.data)
    ? result.data
    : normalizeObjectList<Record<string, unknown>>(result.data);

  for (const row of rawList) {
    if (!row || typeof row !== 'object') continue;
    const tid = Number((row as Record<string, unknown>).tid || 0);
    if (!Number.isFinite(tid) || tid <= 0) continue;
    const rawAttachs = normalizeObjectList<Record<string, unknown>>(
      (row as Record<string, unknown>).attachs
    );
    if (rawAttachs.length === 0) continue;

    const seen = new Set<string>();
    const allUrls: string[] = [];
    for (const att of rawAttachs) {
      const rawUrl = String(att?.attachurl || att?.url || '').trim();
      if (!rawUrl || !PREVIEW_IMAGE_EXT_RE.test(rawUrl)) continue;
      const resolved = resolveImageUrl(rawUrl, attachPrefix);
      if (resolved && !seen.has(resolved)) {
        seen.add(resolved);
        allUrls.push(resolved);
      }
    }
    if (allUrls.length > 0) {
      map.set(tid, { urls: allUrls.slice(0, 3), total: allUrls.length });
    }
  }
  return map;
}

export function parseBoardHotThreadsPayload(
  payload: Record<string, unknown>,
  fallbackFid = 0
): NgaThreadListResult {
  const attachPrefix = String(
    payload.attachPrefix || 'https://img.nga.cn/attachments/'
  );
  const rawList = Array.isArray(payload.result)
    ? (payload.result as Record<string, unknown>[])
    : normalizeObjectList<Record<string, unknown>>(payload.result);

  let resolvedForumName = '';
  const seenTid = new Set<number>();
  const threads: NgaThreadItem[] = [];

  for (const t of rawList) {
    if (!t || typeof t !== 'object') continue;
    const tid = Number(t.tid || 0);
    if (!Number.isFinite(tid) || tid <= 0 || seenTid.has(tid)) continue;
    seenTid.add(tid);

    const typeNum = Number(t.type || 0);
    const font = parseTitleFont(typeof t.topic_misc === 'string' ? t.topic_misc : null);
    const rawAuthor = String(t.author || '');
    const { displayName: authorName } = getAnonyName(rawAuthor);
    const rawLastPoster = String(t.lastposter || '');
    const { displayName: lastPosterName } = getAnonyName(rawLastPoster);
    const miscVar = t.topic_misc_var as Record<string, unknown> | undefined;
    const isCollection = (typeNum & (1 << 15)) !== 0;
    const quoteFrom = Number(t.quote_from || 0);
    const collectionStid = isCollection ? (quoteFrom > 0 ? quoteFrom : tid) : undefined;
    const isForumMirror = (typeNum & (1 << 21)) !== 0;
    const rawMirrorFid =
      font.sfid || (miscVar?.['3'] !== undefined ? Number(miscVar['3']) : 0) || 0;
    const mirrorFid =
      isForumMirror && Number.isFinite(rawMirrorFid) && rawMirrorFid !== 0
        ? rawMirrorFid
        : undefined;

    const rawForumName =
      typeof t.forumname === 'string' && t.forumname.trim()
        ? unescapeNgaHtml(t.forumname.trim())
        : '';
    const effectiveForumName =
      isForumMirror && rawForumName === '版面镜像' ? '' : rawForumName;
    if (!resolvedForumName && effectiveForumName) {
      resolvedForumName = effectiveForumName;
    }

    const rawAttachs = normalizeObjectList<Record<string, unknown>>(t.attachs);
    let previewImages: string[] | undefined;
    let totalImageCount: number | undefined;
    if (rawAttachs.length > 0) {
      const seenImg = new Set<string>();
      const allUrls: string[] = [];
      for (const att of rawAttachs) {
        const rawUrl = String(att?.attachurl || att?.url || '').trim();
        if (!rawUrl || !PREVIEW_IMAGE_EXT_RE.test(rawUrl)) continue;
        const resolved = resolveImageUrl(rawUrl, attachPrefix);
        if (resolved && !seenImg.has(resolved)) {
          seenImg.add(resolved);
          allUrls.push(resolved);
        }
      }
      if (allUrls.length > 0) {
        previewImages = allUrls.slice(0, 3);
        totalImageCount = allUrls.length;
        cacheThreadThumb(tid, { urls: previewImages, total: totalImageCount });
      }
    }

    threads.push({
      tid,
      fid: mirrorFid ?? Number(t.fid ?? fallbackFid),
      forumName: effectiveForumName || undefined,
      stid: font.stid,
      subject: unescapeNgaHtml(String(t.subject || '无标题')),
      author: authorName || String(t.authorid || '未知'),
      authorid: Number(t.authorid || 0),
      postdate: Number(t.postdate || 0),
      lastpost: Number(t.lastpost || t.postdate || 0),
      lastposter: lastPosterName || authorName || '',
      replies: Number(t.replies || 0),
      recommend: Number(t.recommend || 0),
      type: typeNum,
      hotRank: threads.length + 1,
      isTopped: false,
      isDigest: (typeNum & (1 << 4)) !== 0 || Number(t.digest || 0) === 1,
      isLocked: (typeNum & (1 << 10)) !== 0,
      isCollection,
      collectionStid,
      isForumMirror,
      mirrorFid,
      titleColor: font.color,
      titleBold: font.bold,
      titleItalic: font.italic,
      titleStrike: font.strike,
      previewImages,
      totalImageCount,
    });
  }

  return {
    forumName: resolvedForumName || '版面热帖',
    fid: Number(fallbackFid || threads[0]?.fid || 0),
    totalRows: threads.length,
    perPage: threads.length || 35,
    threads,
    subForums: [],
  };
}

export function computeBoardThreadHotScore(
  item: NgaThreadItem,
  inOfficialHot = false
): number {
  const replies = Math.max(0, Number(item.replies) || 0);
  const recommend = Math.max(0, Number(item.recommend) || 0);
  return replies * 2.2 + recommend * 1.2 + (inOfficialHot ? 10 : 0);
}

export function rankBoardHotThreads(params: {
  pools: Array<{ threads: NgaThreadItem[]; isOfficialHot?: boolean }>;
  days: NgaHotDays;
  excludedTids?: Iterable<number>;
  nowSec?: number;
}): { threads: NgaThreadItem[]; windowMatch: NgaHotWindowMatch } {
  const blockedTids = new Set<number>();
  if (params.excludedTids) {
    for (const rawId of params.excludedTids) {
      const id = Number(rawId);
      if (Number.isFinite(id) && id > 0) {
        blockedTids.add(id);
      }
    }
  }

  const mergedMap = new Map<number, NgaThreadItem>();
  const officialHotSet = new Set<number>();

  for (const pool of params.pools) {
    for (const item of pool?.threads || []) {
      const tid = Number(item?.tid || 0);
      if (!Number.isFinite(tid) || tid <= 0) continue;

      const typeVal = Number(item.type) || 0;
      if (
        item.isTopped === true ||
        item.isCollection === true ||
        item.isForumMirror === true ||
        (typeVal & (1 << 15)) !== 0 ||
        (typeVal & (1 << 21)) !== 0
      ) {
        blockedTids.add(tid);
        mergedMap.delete(tid);
        officialHotSet.delete(tid);
        continue;
      }

      if (blockedTids.has(tid)) continue;

      const rawPostdate = Number(item.postdate) || 0;
      const rawLastpost = Number(item.lastpost) || 0;
      // Exclude unindexed permission-denied / login-gated placeholder stubs (postdate: 0, lastpost: 0)
      if (rawPostdate <= 0 && rawLastpost <= 0) continue;

      if (pool.isOfficialHot) {
        officialHotSet.add(tid);
      }

      const existing = mergedMap.get(tid);
      if (!existing) {
        const postdate = Number(item.postdate) || 0;
        const lastpost = Number(item.lastpost || item.postdate) || 0;
        const replies = Math.max(0, Number(item.replies) || 0);
        const recommend = Number(item.recommend) || 0;
        const hasOwnImages = Array.isArray(item.previewImages) && item.previewImages.length > 0;
        const cachedThumb = !hasOwnImages ? threadThumbCache.get(tid) : null;
        const previewImages = hasOwnImages
          ? [...item.previewImages!]
          : cachedThumb && cachedThumb.urls.length > 0
            ? [...cachedThumb.urls]
            : undefined;
        const rawTotalImg = Math.max(
          Number(item.totalImageCount) || 0,
          cachedThumb?.total || 0,
          previewImages?.length || 0
        );
        const totalImageCount = rawTotalImg > 0 ? rawTotalImg : undefined;

        mergedMap.set(tid, {
          ...item,
          tid,
          fid: Number(item.fid) || 0,
          postdate,
          lastpost,
          replies,
          recommend,
          type: Number(item.type) || 0,
          isTopped: false,
          isCollection: false,
          previewImages,
          totalImageCount,
        });
      } else {
        const postdate = existing.postdate > 0 ? existing.postdate : Number(item.postdate) || 0;
        const incomingLastpost = Number(item.lastpost) || 0;
        const lastpost = Math.max(existing.lastpost || 0, incomingLastpost, postdate);
        const replies = Math.max(existing.replies || 0, Number(item.replies) || 0);
        const recommend = Math.max(existing.recommend || 0, Number(item.recommend) || 0);

        const hasOwnImages = Array.isArray(item.previewImages) && item.previewImages.length > 0;
        const cachedThumb =
          !hasOwnImages && !(existing.previewImages && existing.previewImages.length > 0)
            ? threadThumbCache.get(tid)
            : null;
        const incomingImages = hasOwnImages
          ? item.previewImages!
          : cachedThumb && cachedThumb.urls.length > 0
            ? cachedThumb.urls
            : undefined;
        const previewImages =
          (incomingImages?.length || 0) > (existing.previewImages?.length || 0)
            ? [...incomingImages!]
            : existing.previewImages;
        const rawTotalImg = Math.max(
          Number(existing.totalImageCount) || 0,
          Number(item.totalImageCount) || 0,
          cachedThumb?.total || 0,
          previewImages?.length || 0
        );
        const totalImageCount = rawTotalImg > 0 ? rawTotalImg : undefined;

        const forumName =
          existing.forumName && existing.forumName.trim()
            ? existing.forumName
            : item.forumName && item.forumName.trim()
              ? item.forumName
              : undefined;
        const stid = existing.stid || item.stid;
        const subject =
          existing.subject && existing.subject.trim() && existing.subject !== '无标题'
            ? existing.subject
            : item.subject && item.subject.trim()
              ? item.subject
              : existing.subject || '无标题';
        const author =
          existing.author && existing.author.trim() && existing.author !== '未知'
            ? existing.author
            : item.author && item.author.trim()
              ? item.author
              : existing.author || '未知';
        const authorid = existing.authorid || Number(item.authorid) || 0;
        const lastposter =
          incomingLastpost > (existing.lastpost || 0) && item.lastposter && item.lastposter.trim()
            ? item.lastposter
            : existing.lastposter && existing.lastposter.trim()
              ? existing.lastposter
              : item.lastposter || '';
        const replySnippet = existing.replySnippet ?? item.replySnippet;
        const titleColor = existing.titleColor || item.titleColor;
        const titleBold = existing.titleBold ? true : item.titleBold ?? existing.titleBold;
        const titleItalic = existing.titleItalic ? true : item.titleItalic ?? existing.titleItalic;
        const titleStrike = existing.titleStrike ? true : item.titleStrike ?? existing.titleStrike;
        const isDigest = Boolean(existing.isDigest || item.isDigest);
        const isLocked = Boolean(existing.isLocked || item.isLocked);

        mergedMap.set(tid, {
          ...existing,
          fid: existing.fid || Number(item.fid) || 0,
          forumName,
          stid,
          subject,
          author,
          authorid,
          postdate,
          lastpost,
          lastposter,
          replies,
          recommend,
          type: existing.type || Number(item.type) || 0,
          isTopped: false,
          isCollection: false,
          isDigest,
          isLocked,
          titleColor,
          titleBold,
          titleItalic,
          titleStrike,
          replySnippet,
          previewImages,
          totalImageCount,
        });
      }
    }
  }

  const candidates = Array.from(mergedMap.values());
  const wallNow = params.nowSec ?? Math.floor(Date.now() / 1000);
  const maxAllowedTs = wallNow + 86400;
  let maxValidTs = 0;
  for (const t of candidates) {
    if (t.postdate > 0 && t.postdate <= maxAllowedTs && t.postdate > maxValidTs) {
      maxValidTs = t.postdate;
    }
    if (t.lastpost > 0 && t.lastpost <= maxAllowedTs && t.lastpost > maxValidTs) {
      maxValidTs = t.lastpost;
    }
  }
  const refNow = Math.max(wallNow, maxValidTs || 0);
  const cutoff = refNow - params.days * 86400;

  const sortAndRank = (list: NgaThreadItem[]): NgaThreadItem[] =>
    [...list]
      .sort((a, b) => {
        const scoreDiff =
          computeBoardThreadHotScore(b, officialHotSet.has(b.tid)) -
          computeBoardThreadHotScore(a, officialHotSet.has(a.tid));
        if (Math.abs(scoreDiff) > 1e-9) return scoreDiff;
        if (b.replies !== a.replies) return b.replies - a.replies;
        if (b.recommend !== a.recommend) return b.recommend - a.recommend;
        return (b.lastpost || b.postdate || 0) - (a.lastpost || a.postdate || 0);
      })
      .map((item, idx) => ({
        ...item,
        hotRank: idx + 1,
      }));

  const createdInWindow = candidates.filter((t) => t.postdate > 0 && t.postdate >= cutoff);
  const createdWithEngagement = createdInWindow.filter(
    (t) => t.replies > 0 || t.recommend > 0
  );
  const primary =
    createdWithEngagement.length > 0 ? createdWithEngagement : createdInWindow;
  if (primary.length > 0) {
    return { threads: sortAndRank(primary), windowMatch: 'created' };
  }

  const activeInWindow = candidates.filter(
    (t) => Math.max(t.lastpost || 0, t.postdate || 0) >= cutoff
  );
  const activeWithEngagement = activeInWindow.filter(
    (t) => t.replies > 0 || t.recommend > 0
  );
  const activePick =
    activeWithEngagement.length > 0 ? activeWithEngagement : activeInWindow;
  if (activePick.length > 0) {
    return { threads: sortAndRank(activePick), windowMatch: 'active' };
  }

  const anyEngaged = candidates.filter((t) => t.replies > 0 || t.recommend > 0);
  return {
    threads: sortAndRank(anyEngaged.length > 0 ? anyEngaged : candidates),
    windowMatch: 'all',
  };
}

const BOARD_HOT_POOL_CACHE_TTL_MS = 90_000;
const BOARD_HOT_POOL_CACHE_MAX_ENTRIES = 15;

interface BoardHotPoolCacheEntry {
  expiresAt: number;
  fid: number;
  forumName: string;
  subForums: NgaSubForum[];
  excludedTids: number[];
  pools: Array<{ threads: NgaThreadItem[]; isOfficialHot?: boolean }>;
}

const boardHotPoolCache = new Map<string, BoardHotPoolCacheEntry>();

export function clearBoardHotCache(fid?: string | number): void {
  if (fid !== undefined) {
    const prefix = `${String(fid).trim()}::`;
    for (const key of Array.from(boardHotPoolCache.keys())) {
      if (key.startsWith(prefix)) {
        boardHotPoolCache.delete(key);
      }
    }
  } else {
    boardHotPoolCache.clear();
  }
}

export function parseToppedTopicIds(raw: unknown): number[] {
  const out: number[] = [];
  const seen = new Set<number>();
  const pushId = (val: unknown) => {
    const n = Number(val);
    if (Number.isFinite(n) && n > 0 && Number.isInteger(n) && !seen.has(n)) {
      seen.add(n);
      out.push(n);
    }
  };

  const pushPrimitiveOrParts = (item: unknown) => {
    if (typeof item === 'number') {
      pushId(item);
    } else if (typeof item === 'string') {
      for (const part of item.split(/[\s,;|]+/)) {
        if (part) pushId(part);
      }
    }
  };

  if (typeof raw === 'number' || typeof raw === 'string') {
    pushPrimitiveOrParts(raw);
  } else if (Array.isArray(raw)) {
    for (const item of raw) {
      pushPrimitiveOrParts(item);
    }
  } else if (raw && typeof raw === 'object') {
    for (const item of Object.values(raw as Record<string, unknown>)) {
      pushPrimitiveOrParts(item);
    }
  }
  return out;
}

export function parseThreadListPayload(
  payload: Record<string, unknown>,
  fallbackFid = 0,
  options?: { detectLeadingStickies?: boolean }
): NgaThreadListResult {
  const data = (payload.data || payload) as Record<string, unknown>;
  const fObj = (data.__F || {}) as Record<string, unknown>;
  const rawThreads = normalizeObjectList<Record<string, unknown>>(data.__T);

  const subForums: NgaSubForum[] = [];
  if (fObj.sub_forums && typeof fObj.sub_forums === 'object') {
    for (const [key, val] of Object.entries(fObj.sub_forums as Record<string, unknown>)) {
      if (!Array.isArray(val) || val.length < 2) continue;
      const isStid = key.startsWith('t');
      const idPart = isStid ? key.slice(1) : String(val[0] ?? key);
      subForums.push({
        key,
        fid: isStid ? undefined : idPart,
        stid: isStid ? idPart : undefined,
        name: unescapeNgaHtml(String(val[1] || '')),
        info: val[2] ? unescapeNgaHtml(String(val[2])) : undefined,
        mirrorId: typeof val[3] === 'number' ? val[3] : undefined,
        defaultSelected: typeof val[4] === 'number' ? (val[4] & 4) !== 0 : true,
      });
    }
  }

  const mirrorFidByTid = new Map<number, number>();
  for (const sf of subForums) {
    if (sf.mirrorId && sf.fid) {
      const fidNum = Number(sf.fid);
      if (Number.isFinite(fidNum) && fidNum !== 0) {
        mirrorFidByTid.set(sf.mirrorId, fidNum);
      }
    }
  }

  const toppedTidSet = new Set<number>(parseToppedTopicIds(fObj.topped_topic));
  const resolvedFidNum = Number(fObj.fid ?? fallbackFid) || 0;
  const shouldDetectLeadingStickies =
    options?.detectLeadingStickies !== undefined
      ? options.detectLeadingStickies
      : resolvedFidNum !== 0;

  if (shouldDetectLeadingStickies && rawThreads.length > 0) {
    // In NGA thread.php (__output=11), normal forum-index rows omit `icon` (`icon === undefined`),
    // whereas board-pinned sticky threads prepended at the top of page 1 come from full thread rows
    // carrying `icon` (e.g. `icon: 0`) and `postdate > 0` ahead of the first normal index row
    // (or ahead of `postdate <= 0` permission-denied stubs on login/reputation-gated boards).
    const firstNormalIdx = rawThreads.findIndex(
      (r) =>
        !Object.prototype.hasOwnProperty.call(r, 'icon') &&
        Number(r.postdate || 0) > 0 &&
        Number(r.tid || 0) > 0
    );
    const firstStubIdx =
      firstNormalIdx === -1
        ? rawThreads.findIndex(
            (r) => Number(r.tid || 0) > 0 && Number(r.postdate || 0) <= 0
          )
        : -1;
    const stickyScanLimit =
      firstNormalIdx > 0
        ? firstNormalIdx
        : firstNormalIdx === -1 && firstStubIdx > 0
          ? firstStubIdx
          : rawThreads.length === 1
            ? 1
            : 0;
    for (let i = 0; i < stickyScanLimit; i++) {
      const row = rawThreads[i];
      const rowTid = Number(row.tid || 0);
      const rowPostdate = Number(row.postdate || 0);
      if (
        Object.prototype.hasOwnProperty.call(row, 'icon') &&
        row.icon !== undefined &&
        rowTid > 0 &&
        rowPostdate > 0
      ) {
        toppedTidSet.add(rowTid);
      }
    }
  }

  const seenRowKeys = new Set<string>();
  const threads: NgaThreadItem[] = [];
  for (const t of rawThreads) {
    const tidNum = Number(t.tid || 0);
    const typeNum = Number(t.type || 0);
    const font = parseTitleFont(typeof t.topic_misc === 'string' ? t.topic_misc : null);
    const rawAuthor = String(t.author || '');
    const { displayName: authorName } = getAnonyName(rawAuthor);
    const rawLastPoster = String(t.lastposter || '');
    const { displayName: lastPosterName } = getAnonyName(rawLastPoster);
    const miscVar = t.topic_misc_var as Record<string, unknown> | undefined;
    const isCollection = (typeNum & (1 << 15)) !== 0;
    const quoteFrom = Number(t.quote_from || 0);
    const collectionStid = isCollection ? (quoteFrom > 0 ? quoteFrom : tidNum) : undefined;
    const isForumMirror = (typeNum & (1 << 21)) !== 0;
    const rawMirrorFid =
      font.sfid ||
      (miscVar?.['3'] !== undefined ? Number(miscVar['3']) : 0) ||
      mirrorFidByTid.get(tidNum) ||
      0;
    const mirrorFid =
      isForumMirror && Number.isFinite(rawMirrorFid) && rawMirrorFid !== 0
        ? rawMirrorFid
        : undefined;

    let replySnippet: NgaThreadItem['replySnippet'];
    const pObj = t.__P as Record<string, unknown> | undefined;
    if (pObj && typeof pObj === 'object') {
      replySnippet = {
        pid: Number(pObj.pid || 0),
        content: unescapeNgaHtml(String(pObj.content || '')),
        postdate: Number(pObj.postdate || 0),
      };
    }

    if (tidNum > 0) {
      const dedupeKey = `${tidNum}_${replySnippet?.pid || 0}`;
      if (seenRowKeys.has(dedupeKey)) {
        continue;
      }
      seenRowKeys.add(dedupeKey);
    }

    const parentObj = t.parent as Record<string, unknown> | undefined;
    const rawForumName =
      (parentObj && typeof parentObj['2'] === 'string' && parentObj['2'].trim()) ||
      (typeof t.forumname === 'string' && t.forumname.trim()) ||
      '';
    const cleanedForumName = rawForumName ? unescapeNgaHtml(rawForumName) : '';
    const effectiveForumName =
      isForumMirror && cleanedForumName === '版面镜像' ? undefined : cleanedForumName || undefined;

    threads.push({
      tid: tidNum,
      fid: mirrorFid ?? Number(t.fid ?? fallbackFid),
      forumName: effectiveForumName,
      stid: font.stid,
      subject: unescapeNgaHtml(String(t.subject || '无标题')),
      author: authorName || String(t.authorid || '未知'),
      authorid: Number(t.authorid || 0),
      postdate: Number(t.postdate || 0),
      lastpost: Number(t.lastpost || t.postdate || 0),
      lastposter: lastPosterName || authorName || '',
      replies: Number(t.replies || 0),
      recommend: Number(t.recommend || 0),
      type: typeNum,
      isTopped: tidNum > 0 && toppedTidSet.has(tidNum),
      isDigest: (typeNum & (1 << 4)) !== 0 || Number(t.digest || 0) === 1,
      isLocked: (typeNum & (1 << 10)) !== 0,
      isCollection,
      collectionStid,
      isForumMirror,
      mirrorFid,
      titleColor: font.color,
      titleBold: font.bold,
      titleItalic: font.italic,
      titleStrike: font.strike,
      replySnippet,
    });
  }

  const perPage = Number(data.__T__ROWS_PAGE || 35) || 35;
  const totalRows = Number(data.__ROWS || threads.length) || threads.length;

  const toppedTids = Array.from(toppedTidSet);
  const toppedTid = toppedTids[0];

  return {
    forumName: unescapeNgaHtml(String(fObj.name || '版面主题')),
    fid: Number(fObj.fid ?? fallbackFid),
    totalRows,
    perPage,
    threads,
    subForums,
    toppedTid,
    toppedTids,
  };
}

export function parseThreadDetailPayload(payload: Record<string, unknown>): NgaThreadDetailResult {
  const data = (payload.data || payload) as Record<string, unknown>;
  const globalObj = (data.__GLOBAL || {}) as Record<string, unknown>;
  const attachBaseUrl = String(globalObj._ATTACH_BASE_VIEW || 'img.nga.cn/attachments');
  const tObj = (data.__T || {}) as Record<string, unknown>;
  const fObj = (data.__F || {}) as Record<string, unknown>;
  const usersMap = (data.__U || {}) as Record<string, Record<string, unknown>>;
  const rawPosts = normalizeObjectList<Record<string, unknown>>(data.__R);

  const inferredNames = new Map<number, string>();
  if (tObj.authorid && tObj.author && !/^UID:?\d+$/.test(String(tObj.author))) {
    inferredNames.set(Number(tObj.authorid), String(tObj.author));
  }
  for (const r of rawPosts) {
    const contentStr = String(r.content || '');
    for (const m of contentStr.matchAll(/\[uid=(-?\d+)\]([^\[]+?)\[\/uid\]/gi)) {
      const uid = Number(m[1]);
      const name = unescapeNgaHtml(m[2]).trim();
      if (uid && name && !/^UID:?\d+$/.test(name) && !inferredNames.has(uid)) {
        inferredNames.set(uid, name);
      }
    }
  }

  const resolveUser = (uidNum: number, fallbackName?: string) => {
    const u = usersMap[String(uidNum)];
    const uName = u && typeof u.username === 'string' ? u.username : '';
    const isRealUName = Boolean(uName && !/^UID:?\d+$/.test(uName));
    const isRealFallback = Boolean(fallbackName && !/^UID:?\d+$/.test(fallbackName));
    const rawName =
      (isRealUName ? uName : '') ||
      (isRealFallback ? fallbackName : '') ||
      inferredNames.get(uidNum) ||
      (uidNum === Number(tObj.authorid) ? String(tObj.author || '') : '') ||
      uName ||
      fallbackName ||
      `UID:${uidNum}`;

    const { displayName, isAnonymous } = getAnonyName(rawName);
    return {
      name: displayName,
      isAnonymous: isAnonymous || uidNum < 0,
      avatar: resolveAvatarUrl(u?.avatar),
      group: u?.honor ? unescapeNgaHtml(String(u.honor)) : undefined,
      reputation: typeof u?.reputation === 'string' ? u.reputation : undefined,
    };
  };

  const mapRawPost = (r: Record<string, unknown>, index: number): NgaPostItem => {
    const authorid = Number(r.authorid || 0);
    const user = resolveUser(authorid, typeof r.author === 'string' ? r.author : undefined);

    const rawAttachs = normalizeObjectList<Record<string, unknown>>(r.attachs);
    const attachs: NgaPostAttachment[] = rawAttachs
      .map((a) => {
        const attachurl = String(a.attachurl || '');
        return {
          attachurl,
          name: String(a.name || ''),
          type: normalizeAttachType(a.type, attachurl),
          size: Number(a.size || 0),
          url: resolveImageUrl(`./${attachurl.replace(/^\.\//, '')}`, attachBaseUrl),
        };
      })
      .filter((a) => Boolean(a.attachurl));

    const rawComments = normalizeObjectList<Record<string, unknown>>(r.comment);
    const comments: NgaPostComment[] = rawComments.map((c) => {
      const cUid = Number(c.authorid || 0);
      const cUser = resolveUser(cUid, typeof c.author === 'string' ? c.author : undefined);
      return {
        pid: Number(c.pid || 0),
        tid: Number(c.tid || tObj.tid || 0),
        author: cUser.name,
        authorid: cUid,
        avatar: cUser.avatar,
        content: String(c.content || ''),
        postdate: String(c.postdate || ''),
      };
    });

    return {
      pid: Number(r.pid || 0),
      tid: Number(r.tid || tObj.tid || 0),
      fid: Number(r.fid || tObj.fid || 0),
      lou: r.lou !== undefined ? Number(r.lou) : index,
      authorid,
      author: user.name,
      authorGroup: user.group,
      avatar: user.avatar,
      reputation: user.reputation,
      subject: unescapeNgaHtml(String(r.subject || '')),
      content: String(r.content || ''),
      postdate: String(r.postdate || ''),
      postTimestamp: Number(r.postdatetimestamp || 0),
      fromClient: typeof r.from_client === 'string' ? r.from_client : undefined,
      recommend: Number(r.recommend || 0),
      score: Number(r.score || 0),
      alterinfo: typeof r.alterinfo === 'string' && r.alterinfo ? unescapeNgaHtml(r.alterinfo) : undefined,
      attachs,
      comments,
      isAnonymous: user.isAnonymous,
    };
  };

  const posts: NgaPostItem[] = rawPosts.map((r, index) => mapRawPost(r, index));

  // Extract official NGA hot replies (`hotreply` / `hotpost`) embedded on the OP post
  const rawHotReplies = normalizeObjectList<Record<string, unknown>>(
    rawPosts[0]?.hotreply ?? rawPosts[0]?.hotpost
  );
  const seenHotPid = new Set<number>();
  const hotReplies: NgaPostItem[] = [];
  for (let i = 0; i < rawHotReplies.length; i++) {
    const hr = rawHotReplies[i];
    if (!hr || typeof hr !== 'object') continue;
    const mapped = mapRawPost(hr, i + 1);
    if (!mapped.content && mapped.attachs.length === 0) continue;
    if (mapped.pid > 0 && seenHotPid.has(mapped.pid)) continue;
    if (mapped.pid > 0) seenHotPid.add(mapped.pid);
    hotReplies.push(mapped);
  }

  const currentPage = Number(data.__PAGE || 1) || 1;
  const totalRows = Number(data.__ROWS || posts.length) || posts.length;
  const perPage = Number(data.__R__ROWS_PAGE || 20) || 20;
  const totalPages = Math.max(1, Math.ceil(totalRows / perPage));
  const opAuthor = getAnonyName(String(tObj.author || '')).displayName;

  return {
    tid: Number(tObj.tid || posts[0]?.tid || 0),
    fid: Number(tObj.fid || fObj.fid || posts[0]?.fid || 0),
    forumName: unescapeNgaHtml(String(fObj.name || '论坛主题')),
    subject: unescapeNgaHtml(String(tObj.subject || posts[0]?.subject || '无标题')),
    author: opAuthor || String(tObj.authorid || ''),
    authorid: Number(tObj.authorid || posts[0]?.authorid || 0),
    replies: Number(tObj.replies || Math.max(0, totalRows - 1)),
    locked: Number(tObj.locked || 0) === 1,
    digest: Number(tObj.digest || 0) === 1,
    currentPage,
    totalRows,
    perPage,
    totalPages,
    attachBaseUrl,
    posts,
    hotReplies: hotReplies.length > 0 ? hotReplies : undefined,
  };
}

export function parseAppApiThreadDetailPayload(
  payload: Record<string, unknown>
): NgaThreadDetailResult {
  const rawPosts = Array.isArray(payload.result)
    ? (payload.result as Record<string, unknown>[])
    : [];
  const attachBaseUrl = String(payload.attachPrefix || 'https://img.nga.cn/attachments/')
    .replace(/^https?:\/\//, '')
    .replace(/\/+$/, '');
  const tAuthorId = Number(payload.tauthorid || 0);
  const tAuthorStr = String(payload.tauthor || '');

  const inferredNames = new Map<number, string>();
  if (tAuthorId && tAuthorStr && !/^UID:?\d+$/.test(tAuthorStr)) {
    inferredNames.set(tAuthorId, tAuthorStr);
  }
  for (const r of rawPosts) {
    const contentStr = String(r.content || '');
    for (const m of contentStr.matchAll(/\[uid=(-?\d+)\]([^\[]+?)\[\/uid\]/gi)) {
      const uid = Number(m[1]);
      const name = unescapeNgaHtml(m[2]).trim();
      if (uid && name && !/^UID:?\d+$/.test(name) && !inferredNames.has(uid)) {
        inferredNames.set(uid, name);
      }
    }
  }

  const resolveAuthorObj = (authorRaw: unknown, fallbackUid = 0) => {
    const aObj =
      authorRaw && typeof authorRaw === 'object'
        ? (authorRaw as Record<string, unknown>)
        : undefined;
    const uidNum = Number(aObj?.uid ?? fallbackUid ?? 0);
    const uName = typeof aObj?.username === 'string' ? aObj.username : '';
    const isRealUName = Boolean(uName && !/^UID:?\d+$/.test(uName));
    const rawName =
      (isRealUName ? uName : '') ||
      inferredNames.get(uidNum) ||
      (uidNum && uidNum === tAuthorId ? tAuthorStr : '') ||
      uName ||
      `UID:${uidNum}`;

    const { displayName, isAnonymous } = getAnonyName(rawName);
    const groupText =
      (typeof aObj?.honor === 'string' && aObj.honor.trim()) ||
      (typeof aObj?.member === 'string' && aObj.member.trim()) ||
      undefined;

    return {
      uid: uidNum,
      name: displayName,
      isAnonymous: isAnonymous || uidNum < 0,
      avatar: resolveAvatarUrl(aObj?.avatar),
      group: groupText ? unescapeNgaHtml(groupText) : undefined,
      reputation: typeof aObj?.reputation === 'string' ? aObj.reputation : undefined,
    };
  };

  const mapAppApiPost = (r: Record<string, unknown>, index: number): NgaPostItem => {
    const author = resolveAuthorObj(r.author, Number(r.authorid || 0));
    const rawAttachs = normalizeObjectList<Record<string, unknown>>(r.attches ?? r.attachs);
    const attachs: NgaPostAttachment[] = rawAttachs
      .map((a) => {
        const attachurl = String(a.attachurl || '');
        return {
          attachurl,
          name: String(a.name || ''),
          type: normalizeAttachType(a.type, attachurl),
          size: Number(a.size || 0),
          url: resolveImageUrl(`./${attachurl.replace(/^\.\//, '')}`, attachBaseUrl),
        };
      })
      .filter((a) => Boolean(a.attachurl));

    const rawComments = normalizeObjectList<Record<string, unknown>>(r.comments ?? r.comment);
    const comments: NgaPostComment[] = rawComments.map((c) => {
      const cAuthor = resolveAuthorObj(c.author, Number(c.authorid || 0));
      return {
        pid: Number(c.pid || 0),
        tid: Number(c.tid || r.tid || 0),
        author: cAuthor.name,
        authorid: cAuthor.uid,
        avatar: cAuthor.avatar,
        content: String(c.content || ''),
        postdate: String(c.postdate || ''),
      };
    });

    return {
      pid: Number(r.pid || 0),
      tid: Number(r.tid || 0),
      fid: Number(r.fid || payload.fid || 0),
      lou: r.lou !== undefined ? Number(r.lou) : index,
      authorid: author.uid,
      author: author.name,
      authorGroup: author.group,
      avatar: author.avatar,
      reputation: author.reputation,
      subject: unescapeNgaHtml(String(r.subject || '')),
      content: String(r.content || ''),
      postdate: String(r.postdate || ''),
      postTimestamp: Number(r.postdatetimestamp || 0),
      fromClient: typeof r.from_client === 'string' ? r.from_client : undefined,
      recommend: Number(r.vote_good ?? r.recommend ?? 0),
      score: Number(r.score ?? r.vote_good ?? 0),
      alterinfo:
        typeof r.alterinfo === 'string' && r.alterinfo
          ? unescapeNgaHtml(r.alterinfo)
          : undefined,
      attachs,
      comments,
      isAnonymous: author.isAnonymous,
    };
  };

  const posts: NgaPostItem[] = rawPosts.map((r, index) => mapAppApiPost(r, index));

  // Extract official NGA app_api hot replies (`payload.hot_post`)
  const rawHotPosts = normalizeObjectList<Record<string, unknown>>(
    payload.hot_post ?? payload.hotpost ?? payload.hotreply ?? rawPosts[0]?.hot_post ?? rawPosts[0]?.hotreply
  );
  const seenHotPid = new Set<number>();
  const hotReplies: NgaPostItem[] = [];
  for (let i = 0; i < rawHotPosts.length; i++) {
    const hr = rawHotPosts[i];
    if (!hr || typeof hr !== 'object') continue;
    const mapped = mapAppApiPost(hr, i + 1);
    if (!mapped.content && mapped.attachs.length === 0) continue;
    if (mapped.pid > 0 && seenHotPid.has(mapped.pid)) continue;
    if (mapped.pid > 0) seenHotPid.add(mapped.pid);
    hotReplies.push(mapped);
  }

  const currentPage = Math.max(1, Number(payload.currentPage || 1) || 1);
  const perPage = Math.max(1, Number(payload.perPage || 20) || 20);
  const totalRows = Math.max(posts.length, Number(payload.vrows || posts.length) || posts.length);
  const totalPages = Math.max(
    1,
    Number(payload.totalPage || Math.ceil(totalRows / perPage)) || 1
  );
  const opAuthor = getAnonyName(tAuthorStr).displayName;

  return {
    tid: Number(posts[0]?.tid || 0),
    fid: Number(payload.fid || posts[0]?.fid || 0),
    forumName: unescapeNgaHtml(String(payload.forum_name || '论坛主题')),
    subject: unescapeNgaHtml(String(payload.tsubject || posts[0]?.subject || '无标题')),
    author: opAuthor || (tAuthorId ? String(tAuthorId) : posts[0]?.author || ''),
    authorid: tAuthorId || posts[0]?.authorid || 0,
    replies: Math.max(0, totalRows - 1),
    locked: false,
    digest: false,
    currentPage,
    totalRows,
    perPage,
    totalPages,
    attachBaseUrl,
    posts,
    hotReplies: hotReplies.length > 0 ? hotReplies : undefined,
  };
}

function extractBalancedJsonObject(source: string, startIdx: number): string | null {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = startIdx; i < source.length; i++) {
    const ch = source[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        return source.slice(startIdx, i + 1);
      }
    }
  }
  return null;
}

function extractBalancedTagContent(html: string, tagName: string, contentStartIdx: number): string {
  const lower = tagName.toLowerCase();
  const tokenRe = new RegExp(`<(\\/)?${lower}\\b[^>]*>`, 'gi');
  tokenRe.lastIndex = contentStartIdx;
  let depth = 1;
  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(html)) !== null) {
    if (m[1]) {
      depth -= 1;
      if (depth === 0) {
        return html.slice(contentStartIdx, m.index);
      }
    } else if (!m[0].endsWith('/>')) {
      depth += 1;
    }
  }
  return html.slice(contentStartIdx, Math.min(html.length, contentStartIdx + 65536));
}

function normalizeAttachType(rawType: unknown, attachurl: string): string {
  const t = String(rawType || '').trim().toLowerCase();
  if (t === 'img' || t === 'image') return 'img';
  if (/\.(jpe?g|png|gif|webp|bmp)(\.(medium|thumb|thumb_s)\.jpg)?$/i.test(attachurl)) {
    return 'img';
  }
  return t || 'img';
}

export function buildMultipartUploadBody(
  fields: Record<string, string>,
  file: {
    fieldName: string;
    fileName: string;
    mimeType: string;
    bytes: Uint8Array;
  },
  boundary = `----NgaBoundary${Date.now().toString(16)}${Math.random().toString(16).slice(2, 10)}`
): { body: Uint8Array; contentType: string; boundary: string } {
  const chunks: Buffer[] = [];
  for (const [k, v] of Object.entries(fields)) {
    chunks.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`,
        'utf8'
      )
    );
  }
  const safeFileName = file.fileName.replace(/["\r\n\\]/g, '_');
  chunks.push(
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="${file.fieldName}"; filename="${safeFileName}"\r\nContent-Type: ${file.mimeType || 'image/jpeg'}\r\n\r\n`,
      'utf8'
    )
  );
  chunks.push(Buffer.from(file.bytes));
  chunks.push(Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8'));
  const combined = Buffer.concat(chunks);
  return {
    body: new Uint8Array(combined.buffer, combined.byteOffset, combined.byteLength),
    contentType: `multipart/form-data; boundary=${boundary}`,
    boundary,
  };
}

export function parseUploadAttachmentResponse(rawText: string): NgaUploadedAttachment {
  // Try JSON first (__output=8 / lite=js)
  try {
    const parsed = parseNgaJson<Record<string, unknown>>(rawText);
    const err = extractApiError(parsed);
    if (err) throw err;
    const data = (parsed.data || parsed) as Record<string, unknown>;
    const attachments = String(data.attachments || '');
    const attachmentsCheck = String(data.attachments_check || '');
    const url = String(data.url || '');
    if (attachments && attachmentsCheck && url) {
      return {
        attachments,
        attachmentsCheck,
        url,
        previewUrl: resolveImageUrl(`./${url.replace(/^\.\//, '')}`),
        isThumb: Boolean(data.thumb),
      };
    }
  } catch (e) {
    if (e instanceof NgaApiError) throw e;
  }

  // Fallback regex extraction for JS/HTML iframe upload responses
  const attM = rawText.match(/['"]?attachments['"]?\s*[:=]\s*['"]([^'"]+)['"]/i);
  const chkM = rawText.match(/['"]?attachments_check['"]?\s*[:=]\s*['"]([^'"]+)['"]/i);
  const urlM = rawText.match(/['"]?url['"]?\s*[:=]\s*['"]([^'"]+)['"]/i);
  if (attM?.[1] && chkM?.[1] && urlM?.[1]) {
    const url = urlM[1];
    return {
      attachments: attM[1],
      attachmentsCheck: chkM[1],
      url,
      previewUrl: resolveImageUrl(`./${url.replace(/^\.\//, '')}`),
    };
  }

  const errM = rawText.match(/['"]?error['"]?\s*[:=]\s*['"]([^'"]+)['"]/i);
  if (errM?.[1]) {
    throw new NgaApiError(unescapeNgaHtml(errM[1]));
  }
  throw new NgaApiError('上传图片响应解析失败，请稍后重试');
}

export function parseReadHtmlThreadDetail(
  html: string,
  fallbackTid = 0
): NgaThreadDetailResult {
  const attachBaseUrl = 'img.nga.cn/attachments';

  // 1. Pagination: var __PAGE = {0:'/read.php?tid=...',1:totalPages,2:currentPage,3:perPage}
  let totalPages = 1;
  let currentPage = 1;
  let perPage = 20;
  const pageMatch = html.match(/var\s+__PAGE\s*=\s*\{([^}]+)\}/);
  if (pageMatch) {
    const m1 = pageMatch[1].match(/\b1\s*:\s*(\d+)/);
    const m2 = pageMatch[1].match(/\b2\s*:\s*(\d+)/);
    const m3 = pageMatch[1].match(/\b3\s*:\s*(\d+)/);
    if (m1) totalPages = Math.max(1, Number(m1[1]) || 1);
    if (m2) currentPage = Math.max(1, Number(m2[1]) || 1);
    if (m3) perPage = Math.max(1, Number(m3[1]) || 20);
  }

  // 2. Defaults: commonui.postArg.setDefault(fid, stid, tid, opAuthorId, ...)
  let fid = 0;
  let tid = fallbackTid;
  let opAuthorId = 0;
  const defMatch = html.match(
    /commonui\.postArg\.setDefault\(\s*(-?\d+)\s*,\s*(-?\d+)\s*,\s*(\d+)\s*,\s*(-?\d+)/
  );
  if (defMatch) {
    fid = Number(defMatch[1]) || 0;
    tid = Number(defMatch[3]) || fallbackTid;
    opAuthorId = Number(defMatch[4]) || 0;
  }

  // 3. Forum name & subject from nav_link / title / postsubject0
  let forumName = '论坛主题';
  let subject = '';
  const navLinks = [...html.matchAll(/class=['"]nav_link['"][^>]*>([^<]+)/g)].map((m) =>
    unescapeNgaHtml(m[1]).trim()
  );
  if (navLinks.length >= 2) {
    // Pattern: [forum or index, ..., forumName, subject] (repeated twice in top/bottom nav)
    const half = navLinks.length >= 4 && navLinks.length % 2 === 0
      ? navLinks.slice(0, navLinks.length / 2)
      : navLinks;
    if (half.length >= 2) {
      forumName = half[half.length - 2] || forumName;
      subject = half[half.length - 1] || subject;
    }
  }
  if (!subject) {
    const subj0 = html.match(/id=['"]postsubject0['"][^>]*>([\s\S]*?)<\/h\d>/i);
    if (subj0) subject = unescapeNgaHtml(subj0[1]).trim();
  }
  if (!subject) {
    const titleM = html.match(/<title>([\s\S]*?)<\/title>/i);
    if (titleM) {
      subject = unescapeNgaHtml(titleM[1]).replace(/\s*NGA玩家社区\s*$/, '').trim();
    }
  }

  // 4. User map: commonui.userInfo.setAll( { ... } )
  let usersMap: Record<string, Record<string, unknown>> = {};
  const userCallIdx = html.indexOf('commonui.userInfo.setAll(');
  if (userCallIdx !== -1) {
    const braceIdx = html.indexOf('{', userCallIdx);
    if (braceIdx !== -1) {
      const jsonStr = extractBalancedJsonObject(html, braceIdx);
      if (jsonStr) {
        try {
          usersMap = parseNgaJson<Record<string, Record<string, unknown>>>(jsonStr);
        } catch {
          // ignore malformed user map
        }
      }
    }
  }

  // 5. Extract per-floor content, date, and attachments keyed by floor index
  const contentByIdx = new Map<number, string>();
  const contentOpenRe = /<(p|span)\s+id=['"]postcontent(\d+)['"][^>]*>/gi;
  let cm: RegExpExecArray | null;
  while ((cm = contentOpenRe.exec(html)) !== null) {
    const tagName = cm[1];
    const idx = Number(cm[2]);
    const body = extractBalancedTagContent(html, tagName, cm.index + cm[0].length);
    contentByIdx.set(idx, body);
  }

  const dateByIdx = new Map<number, string>();
  const dateRe = /id=['"]postdate(\d+)['"][^>]*>([^<]+)</gi;
  let dm: RegExpExecArray | null;
  while ((dm = dateRe.exec(html)) !== null) {
    dateByIdx.set(Number(dm[1]), dm[2].trim());
  }

  const attachsByIdx = new Map<number, NgaPostAttachment[]>();
  const attachRe =
    /ubbcode\.attach\.load\(\s*['"]postattach(\d+)['"]\s*,\s*['"]postcontent\d+['"]\s*,\s*\[([\s\S]*?)\]\s*,/gi;
  let am: RegExpExecArray | null;
  while ((am = attachRe.exec(html)) !== null) {
    const idx = Number(am[1]);
    const list: NgaPostAttachment[] = [];
    const objRe = /\{([^}]+)\}/g;
    let om: RegExpExecArray | null;
    while ((om = objRe.exec(am[2])) !== null) {
      const urlM = om[1].match(/url\s*:\s*['"]([^'"]+)['"]/);
      const nameM = om[1].match(/name\s*:\s*['"]([^'"]*)['"]/);
      const typeM = om[1].match(/type\s*:\s*['"]([^'"]*)['"]/);
      const sizeM = om[1].match(/size\s*:\s*['"]?(\d+)['"]?/);
      if (urlM?.[1]) {
        const attachurl = urlM[1];
        list.push({
          attachurl,
          name: nameM?.[1] || '',
          type: normalizeAttachType(typeM?.[1], attachurl),
          size: Number(sizeM?.[1] || 0),
          url: resolveImageUrl(`./${attachurl.replace(/^\.\//, '')}`, attachBaseUrl),
        });
      }
    }
    if (list.length > 0) attachsByIdx.set(idx, list);
  }

  // 6. Infer nicknames from quoted [uid=...]Name[/uid] tags
  const inferredNames = new Map<number, string>();
  for (const body of contentByIdx.values()) {
    for (const m of body.matchAll(/\[uid=(-?\d+)\]([^\[]+?)\[\/uid\]/gi)) {
      const uid = Number(m[1]);
      const name = unescapeNgaHtml(m[2]).trim();
      if (uid && name && !/^UID:?\d+$/.test(name) && !inferredNames.has(uid)) {
        inferredNames.set(uid, name);
      }
    }
  }

  // 7. Parse numeric commonui.postArg.proc( lou, $('...'), ..., pid, type, null, 'authorid', ts, 'rec,s1,s2', ..., 'fromClient', ... )
  const posts: NgaPostItem[] = [];
  const procRe =
    /commonui\.postArg\.proc\(\s*(\d+)\s*,[\s\S]*?,\s*null\s*,\s*null\s*,\s*(\d+)\s*,\s*(-?\d+)\s*,\s*[^,]*,\s*['"]?(-?\d+)['"]?\s*,\s*(\d+)\s*,\s*['"]([^'"]*)['"]\s*,\s*['"]?\d*['"]?\s*,\s*['"][^'"]*['"]\s*,\s*['"][^'"]*['"]\s*,\s*['"]([^'"]*)['"]/g;
  let pm: RegExpExecArray | null;
  while ((pm = procRe.exec(html)) !== null) {
    const lou = Number(pm[1]);
    const pid = Number(pm[2]);
    const authorid = Number(pm[4]);
    const postTimestamp = Number(pm[5]) || 0;
    const scoreParts = (pm[6] || '').split(',');
    const recommend = Number(scoreParts[0] || 0) || 0;
    const fromClient = pm[7] || undefined;

    const u = usersMap[String(authorid)];
    const uName = u && typeof u.username === 'string' ? u.username : '';
    const isRealUName = Boolean(uName && !/^UID:?\d+$/.test(uName));
    const rawName = (isRealUName ? uName : '') || inferredNames.get(authorid) || uName || `UID:${authorid}`;
    const { displayName, isAnonymous } = getAnonyName(rawName);

    posts.push({
      pid,
      tid,
      fid,
      lou,
      authorid,
      author: displayName,
      authorGroup: u?.honor ? unescapeNgaHtml(String(u.honor)) : undefined,
      avatar: resolveAvatarUrl(u?.avatar),
      reputation: typeof u?.reputation === 'string' ? u.reputation : undefined,
      subject: lou === 0 ? subject : '',
      content: contentByIdx.get(lou) || '',
      postdate: dateByIdx.get(lou) || '',
      postTimestamp,
      fromClient,
      recommend,
      score: 0,
      attachs: attachsByIdx.get(lou) || [],
      comments: [],
      isAnonymous: isAnonymous || authorid < 0,
    });
  }

  if (posts.length === 0) {
    throw new NgaApiError('未能从网页内容中解析出楼层数据，可能需要登录或刷新重试');
  }

  const opPost = posts.find((p) => p.lou === 0) || posts[0];
  const opUser = usersMap[String(opAuthorId || opPost.authorid)];
  const opAuthorRaw =
    (opUser && typeof opUser.username === 'string' && !/^UID:?\d+$/.test(opUser.username)
      ? opUser.username
      : '') ||
    inferredNames.get(opAuthorId || opPost.authorid) ||
    opPost.author;

  return {
    tid,
    fid,
    forumName,
    subject: subject || '无标题',
    author: getAnonyName(opAuthorRaw).displayName,
    authorid: opAuthorId || opPost.authorid,
    replies: Math.max(posts.length - 1, (totalPages - 1) * perPage),
    locked: false,
    digest: false,
    currentPage,
    totalRows: Math.max(posts.length, totalPages * perPage),
    perPage,
    totalPages,
    attachBaseUrl,
    posts,
  };
}

export function parsePmListPayload(payload: Record<string, unknown>): {
  threads: NgaPmThread[];
  hasNextPage: boolean;
} {
  const data = (payload.data || payload) as Record<string, unknown>;
  const listObj = (data['0'] || data) as Record<string, unknown>;
  const hasNextPage = Boolean(listObj.nextPage);
  const rawItems = normalizeObjectList<Record<string, unknown>>(listObj);
  const threads: NgaPmThread[] = [];

  for (const item of rawItems) {
    if (!item || typeof item !== 'object') continue;
    const mid = Number(item.mid || item.did || 0);
    if (!mid) continue;
    const rawUsers = String(item.all_user || '');
    const participants: string[] = [];
    if (rawUsers) {
      const parts = rawUsers.split('\t').filter(Boolean);
      for (let i = 1; i < parts.length; i += 2) {
        if (parts[i]) participants.push(unescapeNgaHtml(parts[i]));
      }
    }
    const fromUid = Number(item.from || 0);
    const fromUsername = getAnonyName(
      unescapeNgaHtml(String(item.from_username || (fromUid ? `UID:${fromUid}` : '系统')))
    ).displayName;
    const lastFromUid = Number(item.last_from || fromUid || 0);
    const lastFromUsername = getAnonyName(
      unescapeNgaHtml(
        String(item.last_from_username || item.from_username || (lastFromUid ? `UID:${lastFromUid}` : '系统'))
      )
    ).displayName;
    const bit = Number(item.bit || 0);

    threads.push({
      mid,
      subject: unescapeNgaHtml(String(item.subject || '无标题私信')),
      fromUid,
      fromUsername,
      lastFromUid,
      lastFromUsername,
      participants,
      postsCount: Math.max(1, Number(item.posts || 1) || 1),
      time: Number(item.time || 0),
      lastModify: Number(item.last_modify || item.time || 0),
      isUnread: (bit & 1) === 1,
    });
  }

  return { threads, hasNextPage };
}

export function parsePmDetailPayload(
  payload: Record<string, unknown>,
  fallbackMid = 0,
  currentPage = 1
): NgaPmDetailResult {
  const data = (payload.data || payload) as Record<string, unknown>;
  const root = (data['0'] || data) as Record<string, unknown>;
  const hasNextPage = Boolean(root.nextPage);

  // User info map may live at root.userInfo or data['1']
  const userInfoRaw = (root.userInfo || data['1'] || {}) as Record<string, Record<string, unknown>>;
  const participants: Array<{ uid: number; username: string; avatar?: string }> = [];
  const participantUids = new Set<number>();
  const userMap = new Map<number, { username: string; avatar?: string }>();

  if (userInfoRaw && typeof userInfoRaw === 'object') {
    for (const [k, u] of Object.entries(userInfoRaw)) {
      if (!u || typeof u !== 'object') continue;
      const uid = Number(u.uid ?? k);
      if (!Number.isFinite(uid) || uid === 0) continue;
      const username = getAnonyName(
        unescapeNgaHtml(String(u.username || `UID:${uid}`))
      ).displayName;
      const avatar = resolveAvatarUrl(u.avatar);
      userMap.set(uid, { username, avatar });
      if (!participantUids.has(uid)) {
        participantUids.add(uid);
        participants.push({ uid, username, avatar });
      }
    }
  }

  // Fallback participants from tab-delimited `allUsers` ("uid\tname\tuid\tname...")
  const rawAllUsers = typeof root.allUsers === 'string' ? root.allUsers : '';
  if (rawAllUsers) {
    const parts = rawAllUsers.split('\t');
    for (let i = 0; i + 1 < parts.length; i += 2) {
      const uid = Number(parts[i].trim());
      const uname = unescapeNgaHtml((parts[i + 1] || '').trim());
      if (!Number.isFinite(uid) || uid === 0 || !uname) continue;
      const display = getAnonyName(uname).displayName;
      if (!userMap.has(uid)) {
        userMap.set(uid, { username: display });
      }
      if (!participantUids.has(uid)) {
        participantUids.add(uid);
        participants.push({ uid, username: display, avatar: userMap.get(uid)?.avatar });
      }
    }
  }

  // NGA act=read returns conversation messages nested inside `data['0'].allmsgs`
  // (fall back to `root` itself for legacy/flat mock payloads).
  const msgContainer =
    root.allmsgs && typeof root.allmsgs === 'object' ? root.allmsgs : root;
  const rawRows = normalizeObjectList<Record<string, unknown>>(msgContainer);
  const messages: NgaPmMessage[] = [];
  let subject = '';

  for (const row of rawRows) {
    if (!row || typeof row !== 'object') continue;
    // Skip non-message metadata entries (like userInfo / allUsers)
    if (row.content === undefined && row.from === undefined && row.id === undefined) continue;
    const fromUid = Number(row.from || 0);
    const u = userMap.get(fromUid);
    const rowSubject = unescapeNgaHtml(String(row.subject || ''));
    if (!subject && rowSubject) subject = rowSubject;

    let content = String(row.content || '');
    if (fromUid === 0) {
      // Fix NGA system PM broken BBCode link syntax: [url]/read.php?tid=123][b]
      content = content.replace(
        /\[url\]\/read\.php\?tid=(\d+)\]\[b\]/gi,
        '[url=/read.php?tid=$1][b]'
      );
    }

    const resolvedAuthor =
      u?.username ||
      (fromUid === 0
        ? '系统通知'
        : getAnonyName(unescapeNgaHtml(String(row.from_username || `UID:${fromUid}`))).displayName);

    messages.push({
      id: Number(row.id || messages.length + 1),
      mid: Number(row.did || row.mid || fallbackMid),
      fromUid,
      fromUsername: resolvedAuthor,
      avatar: u?.avatar,
      subject: rowSubject,
      content,
      time: Number(row.time || 0),
    });
  }

  return {
    mid: fallbackMid || messages[0]?.mid || 0,
    subject: subject || `私信会话 #${fallbackMid}`,
    participants,
    messages,
    currentPage,
    hasNextPage,
  };
}

export function parseNotificationsPayload(payload: Record<string, unknown>): NgaNotificationsResult {
  const data = (payload.data || payload) as Record<string, unknown>;
  const root = (data['0'] || data) as Record<string, unknown>;

  const mapRows = (rawBucket: unknown, kind: NgaReplyNotification['kind']): NgaReplyNotification[] => {
    const rows = normalizeObjectList<Record<string, unknown>>(rawBucket);
    return rows
      .map((item, idx) => {
        const tid = Number(item['6'] || item.tid || 0);
        const replyPid = Number(item['7'] || item.pid || 0);
        const repliedPid = Number(item['8'] || 0);
        const timestamp = Number(item['9'] || item.time || 0);
        const authorId = Number(item['1'] || item.from_uid || 0);
        const rawAuthor = String(item['2'] || item.from_username || `UID:${authorId}`);
        const authorName = getAnonyName(rawAuthor).displayName;
        const repliedId = Number(item['3'] || 0);
        const repliedName = String(item['4'] || '');
        const threadSubject = unescapeNgaHtml(String(item['5'] || item.title || '主题回复'));
        const page = Number(item['10'] || 1) || 1;

        return {
          id: `${kind}_${tid}_${replyPid}_${timestamp}_${idx}`,
          kind,
          authorId,
          authorName,
          repliedId,
          repliedName,
          threadSubject,
          tid,
          replyPid,
          repliedPid,
          page,
          timestamp,
        };
      })
      .reverse();
  };

  return {
    replies: mapRows(root['0'], 'reply'),
    pms: mapRows(root['1'], 'pm'),
    approbations: mapRows(root['2'], 'approbation'),
  };
}

export function parseFavorFoldersPayload(payload: Record<string, unknown>): NgaFavorFolder[] {
  const data = (payload.data || payload) as Record<string, unknown>;
  const rawList = normalizeObjectList<Record<string, unknown>>(data['0'] ?? data);
  const folders: NgaFavorFolder[] = [];

  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    // list_folder can return nested folder maps or objects with id/name
    if (item.id !== undefined || item.name !== undefined) {
      const id = String(item.id ?? '1');
      folders.push({
        id,
        name: unescapeNgaHtml(String(item.name || (id === '1' ? '默认收藏夹' : `收藏夹 ${id}`))),
        count: item.length !== undefined ? Number(item.length) : undefined,
        isDefault: id === '1' || Number(item.type || 0) === 1,
      });
    } else {
      for (const nested of Object.values(item)) {
        if (nested && typeof nested === 'object') {
          const n = nested as Record<string, unknown>;
          if (n.id !== undefined || n.name !== undefined) {
            const id = String(n.id ?? '1');
            folders.push({
              id,
              name: unescapeNgaHtml(String(n.name || (id === '1' ? '默认收藏夹' : `收藏夹 ${id}`))),
              count: n.length !== undefined ? Number(n.length) : undefined,
              isDefault: id === '1' || Number(n.type || 0) === 1,
            });
          }
        }
      }
    }
  }

  if (folders.length === 0) {
    return [{ id: '1', name: '默认收藏夹', isDefault: true }];
  }
  return folders;
}

export function parseCategoriesPayload(payload: Record<string, unknown>): BoardCategory[] {
  const result = payload.result;
  if (!Array.isArray(result) || result.length === 0) return FALLBACK_CATEGORIES;

  const categories: BoardCategory[] = result.map((cat: Record<string, unknown>) => ({
    id: String(cat._id || cat.id || ''),
    name: unescapeNgaHtml(String(cat.name || '')),
    groups: (Array.isArray(cat.groups) ? cat.groups : []).map((g: Record<string, unknown>) => ({
      id: String(g.id || ''),
      name: unescapeNgaHtml(String(g.name || '')),
      forums: (Array.isArray(g.forums) ? g.forums : [])
        .filter((f: Record<string, unknown>) => f && (f.fid !== undefined || f.stid !== undefined))
        .map((f: Record<string, unknown>) => ({
          fid: String(f.fid ?? ''),
          stid: f.stid ? String(f.stid) : undefined,
          name: unescapeNgaHtml(String(f.name || '')),
          info: f.info ? unescapeNgaHtml(String(f.info)) : undefined,
          icon: typeof f.icon === 'string' && f.icon.trim() ? f.icon.trim() : undefined,
        })),
    })),
  }));

  return categories.length > 0 ? categories : FALLBACK_CATEGORIES;
}

export function parseFavoriteBoardsPayload(payload: Record<string, unknown>): BoardEntry[] {
  const data = (payload.data || payload) as Record<string, unknown>;
  const list = normalizeObjectList<Record<string, unknown>>(data['0'] ?? data);
  const seen = new Set<string>();
  const out: BoardEntry[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    if ((item.fid === undefined && item.id === undefined && item.stid === undefined) || !item.name) {
      continue;
    }
    const stid = item.stid ? String(item.stid) : undefined;
    const fid =
      item.fid !== undefined
        ? String(item.fid)
        : stid
          ? ''
          : String(item.id ?? '0');
    const entry: BoardEntry = {
      fid,
      stid,
      name: unescapeNgaHtml(String(item.name)),
      info: item.info ? unescapeNgaHtml(String(item.info)) : undefined,
      icon: typeof item.icon === 'string' && item.icon.trim() ? item.icon.trim() : undefined,
    };
    const key = getBoardKey(entry);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(entry);
  }
  return out;
}

async function mutateFavoriteBoard(
  session: NgaSession,
  action: 'add' | 'del',
  board: { fid?: string | number; stid?: string | number }
): Promise<void> {
  const stid = board.stid !== undefined ? String(board.stid).trim() : '';
  const fid = board.fid !== undefined ? String(board.fid).trim() : '';
  await requestNga('/nuke.php', {
    method: 'POST',
    query: {
      __lib: 'forum_favor2',
      __act: 'forum_favor',
      action,
      __output: 11,
    },
    form: {
      action,
      raw: 3,
      fid: stid && stid !== '0' ? undefined : fid,
      stid: stid && stid !== '0' ? stid : undefined,
    },
    session,
  });
}

export function isNoSearchMatchMessage(msg: string): boolean {
  return /没找到符合条件|没有符合条件|无符合条件|无此页|没有找到相关/.test(msg || '');
}

export const ngaApi = {
  async fetchCategories(session?: NgaSession | null): Promise<BoardCategory[]> {
    const payload = await requestNga('/app_api.php', {
      method: 'POST',
      query: { __lib: 'home', __act: 'category' },
      session,
    });
    return parseCategoriesPayload(payload);
  },

  async searchBoards(keyword: string, page = 1, session?: NgaSession | null): Promise<BoardEntry[]> {
    try {
      const payload = await requestNga('/forum.php', {
        method: 'GET',
        query: { key: keyword, page, __output: 11 },
        session,
      });
      const data = (payload.data || payload) as Record<string, unknown>;
      const raw = normalizeObjectList<Record<string, unknown>>(data['0'] ?? data.__F ?? data);
      return raw
        .filter((x) => x && (x.fid !== undefined || x.id !== undefined) && x.name)
        .map((x) => ({
          fid: String(x.fid ?? x.id),
          name: unescapeNgaHtml(String(x.name)),
          info: x.info ? unescapeNgaHtml(String(x.info)) : undefined,
        }));
    } catch (err) {
      if (err instanceof NgaApiError && isNoSearchMatchMessage(err.message)) {
        return [];
      }
      throw err;
    }
  },

  async searchGlobalThreads(params: {
    key: string;
    page?: number;
    content?: boolean;
    session?: NgaSession | null;
  }): Promise<NgaThreadListResult> {
    const cleanKey = params.key.trim();
    const page = Math.max(1, params.page || 1);
    if (!cleanKey) {
      return {
        forumName: '全站搜索',
        fid: 0,
        totalRows: 0,
        perPage: 35,
        threads: [],
        subForums: [],
      };
    }

    const threadReq = requestNga('/thread.php', {
      method: 'GET',
      query: {
        key: cleanKey,
        page,
        content: params.content ? 1 : undefined,
        __output: 11,
        __inchst: 'UTF8',
        _t: Date.now(),
      },
      session: params.session,
    }).catch((err) => {
      if (err instanceof NgaApiError && isNoSearchMatchMessage(err.message)) {
        return null;
      }
      throw err;
    });

    const appSearchReq = requestNga('/app_api.php', {
      method: 'POST',
      query: { __lib: 'subject', __act: 'search' },
      form: {
        key: cleanKey,
        page,
        content: params.content ? 1 : undefined,
      },
      session: params.session,
      userAgent: NGA_OFFICIAL_UA,
    }).catch(() => null);

    const [payload, appSearchPayload] = await Promise.all([threadReq, appSearchReq]);
    if (!payload) {
      return {
        forumName: '全站搜索',
        fid: 0,
        totalRows: 0,
        perPage: 35,
        threads: [],
        subForums: [],
      };
    }

    const listRes = parseThreadListPayload(payload, 0, { detectLeadingStickies: false });
    if (appSearchPayload && typeof appSearchPayload === 'object') {
      const thumbMap = extractAppApiThreadThumbnails(appSearchPayload);
      if (thumbMap.size > 0) {
        listRes.threads = listRes.threads.map((item) => {
          const hit = thumbMap.get(item.tid);
          if (!hit) return item;
          cacheThreadThumb(item.tid, hit);
          return {
            ...item,
            previewImages: hit.urls,
            totalImageCount: hit.total,
          };
        });
      }
    } else {
      listRes.threads = listRes.threads.map((item) => {
        if (item.previewImages?.length) return item;
        const cached = threadThumbCache.get(item.tid);
        if (!cached) return item;
        return {
          ...item,
          previewImages: cached.urls,
          totalImageCount: cached.total,
        };
      });
    }
    return listRes;
  },

  clearBoardHotCache(fid?: string | number): void {
    clearBoardHotCache(fid);
  },

  async fetchBoardHotThreads(params: {
    fid: string | number;
    days?: NgaHotDays;
    session?: NgaSession | null;
    forceRefresh?: boolean;
  }): Promise<NgaThreadListResult> {
    const days: NgaHotDays = params.days ?? 1;
    const fidStr = String(params.fid).trim();
    const fallbackFid = Number(params.fid || 0);
    const cacheKey = `${fidStr}::${params.session?.uid || 'anon'}`;

    if (params.forceRefresh) {
      boardHotPoolCache.delete(cacheKey);
    }

    const cachedEntry = boardHotPoolCache.get(cacheKey);
    if (cachedEntry && cachedEntry.expiresAt > Date.now()) {
      const ranked = rankBoardHotThreads({
        pools: cachedEntry.pools,
        days,
        excludedTids: cachedEntry.excludedTids,
      });
      return {
        forumName: cachedEntry.forumName,
        fid: cachedEntry.fid,
        totalRows: ranked.threads.length,
        perPage: ranked.threads.length || 35,
        threads: ranked.threads,
        subForums: cachedEntry.subForums,
        hotWindowMatch: ranked.windowMatch,
      };
    }

    const hotDaysList: NgaHotDays[] = [1, 3, 7];
    const officialPromises = hotDaysList.map(async (d) => {
      const payload = await requestNga('/app_api.php', {
        method: 'POST',
        query: { __lib: 'subject', __act: 'hot' },
        form: {
          __lib: 'subject',
          __act: 'hot',
          fid: params.fid,
          days: d,
        },
        session: params.session,
        userAgent: NGA_OFFICIAL_UA,
      });
      return parseBoardHotThreadsPayload(payload, fallbackFid);
    });

    const livePageSpecs: Array<{ page: number; orderBy: 'lastpostdesc' | 'postdatedesc' }> = [
      { page: 1, orderBy: 'lastpostdesc' },
      { page: 2, orderBy: 'lastpostdesc' },
      { page: 1, orderBy: 'postdatedesc' },
      { page: 2, orderBy: 'postdatedesc' },
    ];
    const livePromises = livePageSpecs.map((spec) =>
      ngaApi.fetchBoardThreads({
        fid: params.fid,
        page: spec.page,
        orderBy: spec.orderBy,
        session: params.session,
      })
    );

    const settled = await Promise.allSettled([...officialPromises, ...livePromises]);
    if (!settled.some((r) => r.status === 'fulfilled')) {
      const firstRejected = settled.find(
        (r): r is PromiseRejectedResult => r.status === 'rejected'
      );
      if (firstRejected?.reason) {
        throw firstRejected.reason;
      }
      throw new NgaApiError('加载版面热帖失败');
    }

    const officialSettled = settled.slice(0, 3);
    const liveSettled = settled.slice(3);

    const pools: Array<{ threads: NgaThreadItem[]; isOfficialHot?: boolean }> = [];
    const excludedTidSet = new Set<number>();
    let subForums: NgaSubForum[] = [];

    for (const r of officialSettled) {
      if (r.status !== 'fulfilled') continue;
      const res = r.value;
      pools.push({ threads: res.threads, isOfficialHot: true });
      if (typeof res.toppedTid === 'number' && Number.isFinite(res.toppedTid) && res.toppedTid > 0) {
        excludedTidSet.add(res.toppedTid);
      }
      if (Array.isArray(res.toppedTids)) {
        for (const id of res.toppedTids) {
          if (typeof id === 'number' && Number.isFinite(id) && id > 0) {
            excludedTidSet.add(id);
          }
        }
      }
      for (const t of res.threads) {
        if (
          (t.isTopped || t.isCollection || t.isForumMirror) &&
          Number.isFinite(t.tid) &&
          t.tid > 0
        ) {
          excludedTidSet.add(t.tid);
        }
      }
    }

    for (const r of liveSettled) {
      if (r.status !== 'fulfilled') continue;
      const res = r.value;
      pools.push({ threads: res.threads, isOfficialHot: false });
      if (subForums.length === 0 && res.subForums.length > 0) {
        subForums = res.subForums;
      }
      if (typeof res.toppedTid === 'number' && Number.isFinite(res.toppedTid) && res.toppedTid > 0) {
        excludedTidSet.add(res.toppedTid);
      }
      if (Array.isArray(res.toppedTids)) {
        for (const id of res.toppedTids) {
          if (typeof id === 'number' && Number.isFinite(id) && id > 0) {
            excludedTidSet.add(id);
          }
        }
      }
      for (const sf of res.subForums) {
        if (typeof sf.mirrorId === 'number' && Number.isFinite(sf.mirrorId) && sf.mirrorId > 0) {
          excludedTidSet.add(sf.mirrorId);
        }
      }
      for (const t of res.threads) {
        if (
          (t.isTopped || t.isCollection || t.isForumMirror) &&
          Number.isFinite(t.tid) &&
          t.tid > 0
        ) {
          excludedTidSet.add(t.tid);
        }
      }
    }

    let liveForumName = '';
    for (const r of liveSettled) {
      if (r.status === 'fulfilled') {
        const name = r.value.forumName?.trim() || '';
        if (name && name !== '版面主题') {
          liveForumName = name;
          break;
        }
      }
    }
    let officialForumName = '';
    if (!liveForumName) {
      for (const r of officialSettled) {
        if (r.status === 'fulfilled') {
          const name = r.value.forumName?.trim() || '';
          if (name && name !== '版面热帖') {
            officialForumName = name;
            break;
          }
        }
      }
    }
    const forumName = liveForumName || officialForumName || '版面热帖';

    let resolvedFid = Number.isFinite(fallbackFid) && fallbackFid !== 0 ? fallbackFid : 0;
    if (!resolvedFid) {
      for (const r of [...liveSettled, ...officialSettled]) {
        if (r.status === 'fulfilled' && Number.isFinite(r.value.fid) && r.value.fid !== 0) {
          resolvedFid = r.value.fid;
          break;
        }
      }
    }

    const excludedTids = Array.from(excludedTidSet);
    const nowMs = Date.now();
    for (const [k, v] of Array.from(boardHotPoolCache.entries())) {
      if (v.expiresAt <= nowMs) {
        boardHotPoolCache.delete(k);
      }
    }
    boardHotPoolCache.delete(cacheKey);
    while (boardHotPoolCache.size >= BOARD_HOT_POOL_CACHE_MAX_ENTRIES) {
      const oldestKey = boardHotPoolCache.keys().next().value;
      if (oldestKey === undefined) break;
      boardHotPoolCache.delete(oldestKey);
    }

    const entry: BoardHotPoolCacheEntry = {
      expiresAt: nowMs + BOARD_HOT_POOL_CACHE_TTL_MS,
      fid: resolvedFid,
      forumName,
      subForums,
      excludedTids,
      pools,
    };
    const hasPage1LiveStickyCheck =
      liveSettled[0]?.status === 'fulfilled' || liveSettled[2]?.status === 'fulfilled';
    if (hasPage1LiveStickyCheck) {
      boardHotPoolCache.set(cacheKey, entry);
    }

    const ranked = rankBoardHotThreads({
      pools: entry.pools,
      days,
      excludedTids: entry.excludedTids,
    });
    return {
      forumName: entry.forumName,
      fid: entry.fid,
      totalRows: ranked.threads.length,
      perPage: ranked.threads.length || 35,
      threads: ranked.threads,
      subForums: entry.subForums,
      hotWindowMatch: ranked.windowMatch,
    };
  },

  async fetchBoardThreads(params: {
    fid?: string | number;
    stid?: string | number;
    page?: number;
    recommend?: boolean;
    orderBy?: 'lastpostdesc' | 'postdatedesc';
    key?: string;
    content?: boolean;
    session?: NgaSession | null;
  }): Promise<NgaThreadListResult> {
    const query: Record<string, string | number | undefined> = {
      fid: params.fid !== undefined && params.fid !== '' ? params.fid : undefined,
      stid: params.stid !== undefined && params.stid !== '' ? params.stid : undefined,
      page: params.page || 1,
      order_by: params.orderBy,
      recommend: params.recommend ? 1 : undefined,
      key: params.key?.trim() ? params.key.trim() : undefined,
      content: params.key?.trim() && params.content ? 1 : undefined,
      __output: 11,
      __inchst: 'UTF8',
      _t: Date.now(),
    };

    const threadReq = requestNga('/thread.php', {
      method: 'GET',
      query,
      session: params.session,
    }).catch((err) => {
      if (params.key?.trim() && err instanceof NgaApiError && isNoSearchMatchMessage(err.message)) {
        return null;
      }
      throw err;
    });

    // Fetch official app_api subject/list in parallel to enrich threads with preview thumbnails
    const thumbReq =
      !params.key?.trim()
        ? requestNga('/app_api.php', {
            method: 'POST',
            query: { __lib: 'subject', __act: 'list' },
            form: {
              __lib: 'subject',
              __act: 'list',
              fid: params.fid !== undefined && params.fid !== '' ? params.fid : undefined,
              stid: params.stid !== undefined && params.stid !== '' ? params.stid : undefined,
              page: params.page || 1,
              order_by: params.orderBy,
              recommend: params.recommend ? 1 : undefined,
            },
            session: params.session,
            userAgent: NGA_OFFICIAL_UA,
          }).catch(() => null)
        : Promise.resolve(null);

    const [payload, appListPayload] = await Promise.all([threadReq, thumbReq]);
    if (!payload) {
      return {
        forumName: '搜索结果',
        fid: Number(params.fid || 0),
        totalRows: 0,
        perPage: 35,
        threads: [],
        subForums: [],
      };
    }
    const listRes = parseThreadListPayload(payload, Number(params.fid || 0), {
      detectLeadingStickies:
        (params.page || 1) === 1 &&
        !params.recommend &&
        !params.key?.trim() &&
        !(params.stid !== undefined && String(params.stid).trim() !== '' && String(params.stid).trim() !== '0'),
    });

    if (appListPayload && typeof appListPayload === 'object') {
      const thumbMap = extractAppApiThreadThumbnails(appListPayload);
      if (thumbMap.size > 0) {
        listRes.threads = listRes.threads.map((item) => {
          const hit = thumbMap.get(item.tid);
          if (!hit) return item;
          cacheThreadThumb(item.tid, hit);
          return {
            ...item,
            previewImages: hit.urls,
            totalImageCount: hit.total,
          };
        });
      }
    } else {
      // Apply any previously cached lazy thumbnails immediately (e.g. pull-to-refresh on fid=843)
      listRes.threads = listRes.threads.map((item) => {
        if (item.previewImages?.length) return item;
        const cached = threadThumbCache.get(item.tid);
        if (!cached) return item;
        return {
          ...item,
          previewImages: cached.urls,
          totalImageCount: cached.total,
        };
      });
    }
    return listRes;
  },

  getCachedThreadPreviewThumbnails(
    tid: number
  ): { urls: string[]; total: number } | null | undefined {
    return threadThumbCache.get(tid);
  },

  async fetchThreadPreviewThumbnails(
    tid: number,
    session?: NgaSession | null
  ): Promise<{ urls: string[]; total: number } | null> {
    if (!Number.isFinite(tid) || tid <= 0) return null;
    if (threadThumbCache.has(tid)) {
      return threadThumbCache.get(tid) ?? null;
    }
    try {
      const payload = await requestNga('/read.php', {
        method: 'GET',
        query: {
          tid,
          page: 1,
          __output: 11,
        },
        session,
      });
      const detail = parseThreadDetailPayload(payload);
      const result = extractPreviewThumbnailsFromDetail(detail);
      cacheThreadThumb(tid, result);
      return result;
    } catch {
      return null;
    }
  },

  async fetchThreadDetail(params: {
    tid?: number;
    pid?: number;
    page?: number | 'e';
    authorid?: number;
    session?: NgaSession | null;
  }): Promise<NgaThreadDetailResult> {
    const fetchViaAppApi = async (): Promise<NgaThreadDetailResult> => {
      // NOTE: Do NOT send access_uid / access_token without official app HMAC sign,
      // otherwise app_api.php rejects with code:5 "签名错误". Authenticate via Cookie header.
      const form: Record<string, string | number | undefined> = {
        tid: params.pid ? undefined : params.tid,
        pid: params.pid,
        page: params.pid ? undefined : params.page || 1,
        authorid: params.authorid || undefined,
      };
      const payload = await requestNga('/app_api.php', {
        method: 'POST',
        query: { __lib: 'post', __act: 'list' },
        form,
        session: params.session,
        userAgent: NGA_OFFICIAL_UA,
      });
      return parseAppApiThreadDetailPayload(payload);
    };

    const fetchViaReadPhp = async (): Promise<NgaThreadDetailResult> => {
      const query: Record<string, string | number | undefined> = {
        tid: params.pid ? undefined : params.tid,
        pid: params.pid,
        page: params.pid ? undefined : params.page || 1,
        authorid: params.authorid || undefined,
        __output: 11,
      };
      const payload = await requestNga('/read.php', {
        method: 'GET',
        query,
        session: params.session,
      });
      return parseThreadDetailPayload(payload);
    };

    const fetchViaReadHtml = async (): Promise<NgaThreadDetailResult> => {
      const query: Record<string, string | number | undefined> = {
        tid: params.pid ? undefined : params.tid,
        pid: params.pid,
        page: params.pid ? undefined : params.page || 1,
        authorid: params.authorid || undefined,
      };
      const qs = encodeFormBody(query);
      const url = `${NGA_BASE_URL}/read.php${qs ? `?${qs}` : ''}`;
      const doHtmlFetch = async (): Promise<string> => {
        const cookie = buildCookieHeader(params.session ?? null, cachedGuestJs);
        const headers: Record<string, string> = {
          'User-Agent': NGA_USER_AGENT,
          Referer: `${NGA_BASE_URL}/`,
        };
        if (cookie) headers.Cookie = cookie;
        const res = await fetch(url, { method: 'GET', headers, credentials: 'omit' });
        const buf = await res.arrayBuffer();
        return decodeNgaBuffer(buf, res.headers.get('content-type'));
      };
      let html = await doHtmlFetch();
      if (!params.session && html.includes('guestJs=')) {
        const match = html.match(/guestJs=([^;'"]+)/);
        if (match?.[1]) {
          cachedGuestJs = match[1];
          html = await doHtmlFetch();
        }
      }
      if (html.includes('你必须先登录') || html.includes('请先登录')) {
        throw new NgaApiError('需要登录 NGA 账号才能查看该版面帖子', {
          code: 2048,
          isAuthError: true,
        });
      }
      return parseReadHtmlThreadDetail(html, params.tid || 0);
    };

    const fetchReadWithHtmlFallback = async (): Promise<NgaThreadDetailResult> => {
      try {
        return await fetchViaReadPhp();
      } catch (readErr) {
        if (readErr instanceof NgaApiError && readErr.isAuthError) throw readErr;
        // NGA's read.php JSON serializer truncates some threads mid-response;
        // fall back to full read.php HTML which is never truncated.
        return await fetchViaReadHtml();
      }
    };

    if (params.pid) {
      try {
        return await fetchReadWithHtmlFallback();
      } catch (err) {
        if (err instanceof NgaApiError && err.isAuthError) throw err;
        return await fetchViaAppApi();
      }
    }

    // Try official app_api.php first (zero JSON truncation on public boards);
    // if a login-only board (e.g. fid=843) rejects cookie-only app_api with 2048,
    // automatically fall back to cookie-authenticated read.php + HTML fallback!
    try {
      return await fetchViaAppApi();
    } catch (err) {
      if (!params.session && err instanceof NgaApiError && err.isAuthError) {
        throw err;
      }
      return await fetchReadWithHtmlFallback();
    }
  },

  async fetchFavoriteFolders(session: NgaSession): Promise<NgaFavorFolder[]> {
    try {
      const payload = await requestNga('/nuke.php', {
        method: 'POST',
        query: { __lib: 'topic_favor_v2', __act: 'list_folder', __output: 11 },
        session,
      });
      return parseFavorFoldersPayload(payload);
    } catch (err) {
      if (err instanceof NgaApiError && err.isAuthError) throw err;
      return [{ id: '1', name: '默认收藏夹', isDefault: true }];
    }
  },

  async fetchFavoriteThreads(
    session: NgaSession,
    folderId = '1',
    page = 1
  ): Promise<NgaThreadListResult> {
    const payload = await requestNga('/thread.php', {
      method: 'GET',
      query: { favor: folderId, page, __output: 11 },
      session,
    });
    return parseThreadListPayload(payload, 0, { detectLeadingStickies: false });
  },

  async addFavoriteThread(session: NgaSession, tid: number, pid = 0, folder = '1'): Promise<void> {
    await requestNga('/nuke.php', {
      method: 'POST',
      query: { __lib: 'topic_favor_v2', __act: 'add', __output: 11 },
      form: {
        action: 'add',
        folder,
        tid,
        pid,
      },
      session,
    });
  },

  async removeFavoriteThread(
    session: NgaSession,
    tid: number,
    pid = 0,
    page = 1
  ): Promise<void> {
    const tidarray = pid > 0 ? `${tid}_${pid}` : String(tid);
    await requestNga('/nuke.php', {
      method: 'POST',
      query: { __lib: 'topic_favor', __act: 'topic_favor', __output: 11 },
      form: {
        action: 'del',
        raw: 3,
        tid,
        page,
        tidarray,
      },
      session,
    });
  },

  async fetchMyReplies(
    session: NgaSession,
    page = 1
  ): Promise<NgaThreadListResult> {
    const payload = await requestNga('/thread.php', {
      method: 'GET',
      query: {
        searchpost: 1,
        authorid: session.uid,
        page,
        __output: 11,
      },
      session,
    });
    return parseThreadListPayload(payload, 0, { detectLeadingStickies: false });
  },

  async fetchMyThreads(
    session: NgaSession,
    page = 1
  ): Promise<NgaThreadListResult> {
    return this.fetchUserThreads(session.uid, session, page);
  },

  async fetchUserThreads(
    uid: string | number,
    session?: NgaSession | null,
    page = 1
  ): Promise<NgaThreadListResult> {
    const payload = await requestNga('/thread.php', {
      method: 'GET',
      query: {
        authorid: uid,
        page,
        __output: 11,
      },
      session,
    });
    return parseThreadListPayload(payload, 0, { detectLeadingStickies: false });
  },

  async fetchUserReplies(
    uid: string | number,
    session?: NgaSession | null,
    page = 1
  ): Promise<NgaThreadListResult> {
    const payload = await requestNga('/thread.php', {
      method: 'GET',
      query: {
        searchpost: 1,
        authorid: uid,
        page,
        __output: 11,
      },
      session,
    });
    return parseThreadListPayload(payload, 0, { detectLeadingStickies: false });
  },

  async fetchNotifications(session: NgaSession): Promise<NgaNotificationsResult> {
    try {
      const payload = await requestNga('/nuke.php', {
        method: 'POST',
        query: {
          __lib: 'noti',
          __act: 'get_all',
          raw: 3,
          time_limit: 1,
          __output: 11,
        },
        session,
      });
      return parseNotificationsPayload(payload);
    } catch (err) {
      if (err instanceof NgaApiError && err.isAuthError) throw err;
      // Fallback to __output=8 (GBK loose JSON) in case __output=11 fails on certain noti payloads
      const payload = await requestNga('/nuke.php', {
        method: 'POST',
        query: {
          __lib: 'noti',
          __act: 'get_all',
          raw: 3,
          time_limit: 1,
          __output: 8,
        },
        session,
      });
      return parseNotificationsPayload(payload);
    }
  },

  async clearNotifications(session: NgaSession): Promise<void> {
    await requestNga('/nuke.php', {
      method: 'POST',
      query: { __lib: 'noti', __act: 'del', raw: 3, __output: 11 },
      session,
    });
  },

  async fetchPmList(
    session: NgaSession,
    page = 1
  ): Promise<{ threads: NgaPmThread[]; hasNextPage: boolean }> {
    const payload = await requestNga('/nuke.php', {
      method: 'POST',
      query: { __lib: 'message', __act: 'message', act: 'list', page, __output: 11 },
      session,
    });
    return parsePmListPayload(payload);
  },

  async fetchPmDetail(
    session: NgaSession,
    mid: number,
    page = 1
  ): Promise<NgaPmDetailResult> {
    try {
      const payload = await requestNga('/nuke.php', {
        method: 'GET',
        query: { __lib: 'message', __act: 'message', act: 'read', mid, page, __output: 11 },
        session,
      });
      return parsePmDetailPayload(payload, mid, page);
    } catch (err) {
      if (err instanceof NgaApiError && err.isAuthError) throw err;
      const payload = await requestNga('/nuke.php', {
        method: 'GET',
        query: { __lib: 'message', __act: 'message', act: 'read', mid, page, __output: 8 },
        session,
      });
      return parsePmDetailPayload(payload, mid, page);
    }
  },

  async sendNewPm(params: {
    session: NgaSession;
    to: string;
    subject: string;
    content: string;
  }): Promise<string> {
    const payload = await requestNga('/nuke.php', {
      method: 'POST',
      query: { __lib: 'message', __act: 'message', act: 'new', __output: 11, __inchst: 'UTF8' },
      form: {
        to: params.to.trim(),
        subject: params.subject.trim(),
        content: params.content.trim(),
        __inchst: 'UTF8',
      },
      session: params.session,
    });
    const data = (payload.data || {}) as Record<string, unknown>;
    return typeof data['0'] === 'string' && data['0'].trim()
      ? unescapeNgaHtml(data['0'].trim())
      : '私信已发送';
  },

  async replyPm(params: {
    session: NgaSession;
    mid: number;
    subject?: string;
    content: string;
  }): Promise<string> {
    const payload = await requestNga('/nuke.php', {
      method: 'POST',
      query: { __lib: 'message', __act: 'message', act: 'reply', __output: 11, __inchst: 'UTF8' },
      form: {
        mid: params.mid,
        subject: params.subject || '',
        content: params.content.trim(),
        __inchst: 'UTF8',
      },
      session: params.session,
    });
    const data = (payload.data || {}) as Record<string, unknown>;
    return typeof data['0'] === 'string' && data['0'].trim()
      ? unescapeNgaHtml(data['0'].trim())
      : '回复已发送';
  },

  async leavePm(session: NgaSession, mid: number): Promise<void> {
    await requestNga('/nuke.php', {
      method: 'POST',
      query: { __lib: 'message', __act: 'message', act: 'del', __output: 11 },
      form: { mid },
      session,
    });
  },

  async fetchUserProfile(uid: string | number, session?: NgaSession | null): Promise<NgaUserProfile | null> {
    const payload = await requestNga('/nuke.php', {
      method: 'GET',
      query: { __lib: 'ucp', __act: 'get', uid, __output: 11 },
      session,
    });
    const data = payload.data as Record<string, unknown> | unknown[] | undefined;
    const u = Array.isArray(data)
      ? (data[0] as Record<string, unknown>)
      : ((data?.['0'] || data) as Record<string, unknown>);
    if (!u || !u.uid) return null;
    return {
      uid: Number(u.uid),
      username: getAnonyName(String(u.username || `UID:${u.uid}`)).displayName,
      group: u.group ? unescapeNgaHtml(String(u.group)) : undefined,
      avatar: resolveAvatarUrl(u.avatar),
      rvrc: typeof u.rvrc === 'number' ? u.rvrc : undefined,
      money: typeof u.money === 'number' ? u.money : undefined,
      fame: typeof u.fame === 'number' ? u.fame : undefined,
      posts: typeof u.posts === 'number' ? u.posts : undefined,
      regdate: typeof u.regdate === 'number' ? u.regdate : undefined,
      ipLoc: u.ipLoc ? unescapeNgaHtml(String(u.ipLoc)) : undefined,
      sign: u.sign ? unescapeNgaHtml(String(u.sign)) : undefined,
      honor: u.honor ? unescapeNgaHtml(String(u.honor)) : undefined,
      muteTime: Number(u.muteTime ?? u.mute_time ?? 0) || 0,
    };
  },

  async fetchFavoriteBoards(session: NgaSession): Promise<BoardEntry[]> {
    const payload = await requestNga('/nuke.php', {
      method: 'POST',
      query: { __lib: 'forum_favor2', __act: 'forum_favor', action: 'get', __output: 11 },
      session,
    });
    return parseFavoriteBoardsPayload(payload);
  },

  async addFavoriteBoard(
    session: NgaSession,
    board: { fid?: string | number; stid?: string | number }
  ): Promise<void> {
    await mutateFavoriteBoard(session, 'add', board);
  },

  async removeFavoriteBoard(
    session: NgaSession,
    board: { fid?: string | number; stid?: string | number }
  ): Promise<void> {
    await mutateFavoriteBoard(session, 'del', board);
  },

  async fetchCheckInStat(session: NgaSession): Promise<NgaCheckInStat> {
    const payload = await requestNga('/nuke.php', {
      method: 'POST',
      query: { __lib: 'check_in', __act: 'get_stat', __output: 11 },
      session,
    });
    return parseCheckInStatPayload(payload);
  },

  async claimCheckInMissions(
    session: NgaSession,
    beforeStatOverride?: NgaCheckInStat | null
  ): Promise<{ stat: NgaCheckInStat | null; rewards: NgaCheckInMissionSummary }> {
    const beforeStat =
      beforeStatOverride !== undefined
        ? beforeStatOverride
        : await ngaApi.fetchCheckInStat(session).catch(() => null);

    const items: NgaMissionClaimItem[] = [];
    for (const mission of NGA_CHECKIN_MISSIONS) {
      try {
        const payload = await requestNga('/nuke.php', {
          method: 'POST',
          query: {
            __lib: 'mission',
            __act: 'checkin_count_add',
            __output: 11,
          },
          form: {
            access_uid: session.uid,
            access_token: session.cid,
            app_id: '1010',
            mid: mission.mid,
            get_success_repeat: 1,
            no_compatible_fix: 1,
          },
          session,
          userAgent: NGA_OFFICIAL_UA,
        });
        items.push(parseMissionClaimPayload(payload, mission.mid, mission.label));
      } catch (err) {
        const msg = err instanceof Error ? err.message : '任务请求失败';
        const alreadyCompleted = /已完成|已经完成|已领取|已经领取|重复|已签到|已经签到|达上限|次数/.test(
          msg
        );
        items.push({
          mid: mission.mid,
          label: mission.label,
          claimed: false,
          alreadyCompleted,
          message: msg,
        });
      }
    }

    const afterStat = await ngaApi.fetchCheckInStat(session).catch(() => null);
    const rewards = summarizeCheckInRewards(items, beforeStat, afterStat);
    return { stat: afterStat ?? beforeStat, rewards };
  },

  async performCheckIn(
    session: NgaSession
  ): Promise<{
    message: string;
    alreadyCheckedIn: boolean;
    stat: NgaCheckInStat | null;
    rewards: NgaCheckInMissionSummary;
  }> {
    const beforeStat = await ngaApi.fetchCheckInStat(session).catch(() => null);
    let message = '签到成功';
    let alreadyCheckedIn = false;
    try {
      const payload = await requestNga('/nuke.php', {
        method: 'POST',
        query: { __lib: 'check_in', __act: 'check_in', __output: 11 },
        form: {
          access_uid: session.uid,
          access_token: session.cid,
          app_id: '1010',
        },
        session,
        userAgent: NGA_OFFICIAL_UA,
      });
      const data = (payload.data || payload) as Record<string, unknown>;
      if (typeof data['0'] === 'string' && data['0'].trim()) {
        message = unescapeNgaHtml(data['0'].trim());
      } else if (typeof payload.msg === 'string' && payload.msg.trim()) {
        message = unescapeNgaHtml(payload.msg.trim());
      }
    } catch (err) {
      if (
        err instanceof NgaApiError &&
        (err.message.includes('已签到') || err.message.includes('已经签到'))
      ) {
        alreadyCheckedIn = true;
        message = err.message;
      } else {
        throw err;
      }
    }

    const { stat, rewards } = await ngaApi.claimCheckInMissions(session, beforeStat);
    const fullMessage = rewards.summaryText ? `${message}\n${rewards.summaryText}` : message;
    return { message: fullMessage, alreadyCheckedIn, stat, rewards };
  },

  async votePost(
    session: NgaSession,
    tid: number,
    pid: number,
    value: 1 | -1
  ): Promise<number> {
    const payload = await requestNga('/nuke.php', {
      method: 'POST',
      query: { __lib: 'topic_recommend', __act: 'add', __output: 11 },
      form: { tid, pid, raw: 3, value },
      session,
    });
    const data = (payload.data || {}) as Record<string, unknown>;
    const delta = Number(data['1'] ?? data['0'] ?? 0);
    return Number.isFinite(delta) ? delta : 0;
  },

  async preparePostAttach(params: {
    session: NgaSession;
    action: 'new' | 'reply' | 'quote';
    fid?: string | number;
    tid?: number;
    pid?: number;
  }): Promise<{ auth: string; attachUrl: string; fid: string }> {
    const payload = await requestNga('/post.php', {
      method: 'GET',
      query: {
        action: params.action,
        fid: params.fid,
        tid: params.tid,
        pid: params.pid,
        lite: 'js',
      },
      session: params.session,
    });
    const data = (payload.data || payload) as Record<string, unknown>;
    const auth = String(data.auth || '');
    const rawAttachUrl = String(data.attach_url || 'https://img.nga.cn/attach.php');
    const resolvedAttachUrl = rawAttachUrl.startsWith('/')
      ? `${NGA_BASE_URL}${rawAttachUrl}`
      : normalizeNgaImageHost(upgradeToHttps(rawAttachUrl));
    const fid = String(data.fid ?? params.fid ?? '');
    if (!auth) {
      throw new NgaApiError('未能获取图片上传凭证，请确认已登录并具有该版面发帖权限');
    }
    return { auth, attachUrl: resolvedAttachUrl, fid };
  },

  async uploadAttachment(params: {
    session: NgaSession;
    auth: string;
    attachUrl: string;
    fid: string;
    fileUri: string;
    fileName: string;
    mimeType?: string;
    base64Data?: string | null;
    autoSize?: boolean;
  }): Promise<NgaUploadedAttachment> {
    const cookie = buildCookieHeader(params.session, cachedGuestJs);
    let fileBytes: Uint8Array;
    if (params.base64Data) {
      const buf = Buffer.from(params.base64Data, 'base64');
      fileBytes = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
    } else {
      const localResp = await fetch(params.fileUri);
      const ab = await localResp.arrayBuffer();
      fileBytes = new Uint8Array(ab);
    }

    if (fileBytes.byteLength === 0) {
      throw new NgaApiError('未能读取到图片数据，请重新选择图片');
    }

    const multipart = buildMultipartUploadBody(
      {
        v2: '1',
        func: 'upload',
        fid: params.fid || '0',
        auth: params.auth,
        origin_domain: 'bbs.nga.cn',
        lite: 'js',
        __output: '8',
        attachment_file1_url_utf8_name: encodeURIComponent(params.fileName),
        attachment_file1_dscp: '',
        attachment_file1_img: '1',
        attachment_file1_auto_size: params.autoSize === false ? '' : '1',
        attachment_file1_watermark: '',
      },
      {
        fieldName: 'attachment_file1',
        fileName: params.fileName,
        mimeType: params.mimeType || 'image/jpeg',
        bytes: fileBytes,
      }
    );

    const headers: Record<string, string> = {
      'User-Agent': NGA_USER_AGENT,
      Referer: `${NGA_BASE_URL}/`,
      'Content-Type': multipart.contentType,
    };
    if (cookie) headers.Cookie = cookie;

    const res = await fetch(params.attachUrl, {
      method: 'POST',
      headers,
      body: multipart.body as unknown as BodyInit,
      credentials: 'omit',
    });
    const buffer = await res.arrayBuffer();
    const rawText = decodeNgaBuffer(buffer, res.headers.get('content-type'));
    return parseUploadAttachmentResponse(rawText);
  },

  async submitPost(params: {
    session: NgaSession;
    action: 'new' | 'reply' | 'quote';
    fid?: string | number;
    tid?: number;
    pid?: number;
    subject?: string;
    content: string;
    attachments?: string;
    attachmentsCheck?: string;
  }): Promise<{ message: string; tid?: number; pid?: number }> {
    const payload = await requestNga('/post.php', {
      method: 'POST',
      query: {
        lite: 'js',
        __inchst: 'UTF8',
      },
      form: {
        step: 2,
        action: params.action,
        fid: params.fid,
        tid: params.tid,
        pid: params.pid,
        post_subject: params.subject || '',
        post_content: params.content,
        attachments: params.attachments || undefined,
        attachments_check: params.attachmentsCheck || undefined,
        __inchst: 'UTF8',
      },
      session: params.session,
    });

    const data = (payload.data || {}) as Record<string, unknown>;
    const msg = data.__MESSAGE as Record<string, unknown> | undefined;
    const textMsg =
      (msg && typeof msg['1'] === 'string' && msg['1']) || '操作已提交';
    return {
      message: unescapeNgaHtml(textMsg),
      tid: data.tid ? Number(data.tid) : undefined,
      pid: data.pid ? Number(data.pid) : undefined,
    };
  },
};
