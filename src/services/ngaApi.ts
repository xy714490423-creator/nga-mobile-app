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
const DEFAULT_REQUEST_TIMEOUT_MS = 15_000;
const UPLOAD_REQUEST_TIMEOUT_MS = 30_000;
const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;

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

function stringifyContent(val: unknown): string {
  if (val === undefined || val === null) return '';
  return String(val);
}

function toOptionalNumber(val: unknown): number | undefined {
  if (val === undefined || val === null) return undefined;
  if (typeof val === 'string' && val.trim() === '') return undefined;
  const n = Number(val);
  return Number.isFinite(n) ? n : undefined;
}

function parseNextPageFlag(raw: unknown): boolean {
  if (raw === null || raw === undefined || raw === false || raw === 0) return false;
  if (typeof raw === 'string') {
    const t = raw.trim().toLowerCase();
    if (!t || t === '0' || t === 'false' || t === 'null') return false;
    return true;
  }
  return Boolean(raw);
}

function stripLoneSurrogates(input: string): string {
  let out = '';
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < input.length ? input.charCodeAt(i + 1) : 0;
      if (next >= 0xdc00 && next <= 0xdfff) {
        out += input[i] + input[i + 1];
        i += 1;
      }
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      // Skip lone low surrogate to prevent URIError in encodeURIComponent
    } else {
      out += input[i];
    }
  }
  return out;
}

function encodeAstralCharsAsEntities(input: string): string {
  const clean = stripLoneSurrogates(input);
  let out = '';
  for (const ch of clean) {
    const cp = ch.codePointAt(0);
    if (cp !== undefined && cp > 0xffff) {
      out += `&#${cp};`;
    } else {
      out += ch;
    }
  }
  return out;
}

function encodeFormBody(params: Record<string, string | number | undefined>): string {
  const parts: string[] = [];
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined) continue;
    parts.push(
      `${encodeURIComponent(stripLoneSurrogates(k))}=${encodeURIComponent(stripLoneSurrogates(String(v)))}`
    );
  }
  return parts.join('&');
}

function hasValidSessionCredentials(session?: NgaSession | null): boolean {
  if (!session) return false;
  const uid =
    typeof session.uid === 'string'
      ? session.uid.replace(/[\u0000-\u001f\u007f-\uffff;]/g, '').trim()
      : '';
  const cid =
    typeof session.cid === 'string'
      ? session.cid.replace(/[\u0000-\u001f\u007f-\uffff;]/g, '').trim()
      : '';
  return Boolean(uid && cid);
}

function extractGuestJsChallengeToken(text: string): string | null {
  if (!text || text.length > 16_384) return null;
  const trimmed = text.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('window.script_muti_get_var_store=')) {
    return null;
  }
  const looksLikeChallenge =
    /ERROR\s*:\s*15/i.test(trimmed) ||
    (/<script\b/i.test(trimmed) && /document\.cookie/i.test(trimmed)) ||
    trimmed.includes('访客不能直接访问');
  if (!looksLikeChallenge) return null;
  const match = trimmed.match(/guestJs=([A-Za-z0-9._-]{4,128})/);
  return match?.[1] || null;
}

function assertSafeNgaUploadUrl(attachUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(attachUrl);
  } catch {
    throw new NgaApiError('无效的图片上传地址');
  }
  if (parsed.protocol !== 'https:') {
    throw new NgaApiError('拒绝通过非 HTTPS 地址上传附件');
  }
  const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
  const allowed =
    host === 'nga.cn' ||
    host.endsWith('.nga.cn') ||
    host === 'ngabbs.com' ||
    host.endsWith('.ngabbs.com') ||
    host === '178.com' ||
    host.endsWith('.178.com');
  if (!allowed) {
    throw new NgaApiError('拒绝向非 NGA 官方域名发送上传凭证与 Cookie');
  }
  return parsed.toString();
}

async function fetchAndReadWithTimeout<T>(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  reader: (res: Response, controller: AbortController) => Promise<T>,
  externalSignal?: AbortSignal
): Promise<{ status: number; ok: boolean; headers: Response['headers']; data: T }> {
  if (externalSignal?.aborted) {
    throw new NgaApiError('请求已取消');
  }
  const controller = new AbortController();
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onExternalAbort: (() => void) | undefined;

  const abortPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
      reject(new NgaApiError(`网络请求超时（${Math.round(timeoutMs / 1000)}秒），请稍后重试`));
    }, timeoutMs);

    onExternalAbort = () => {
      controller.abort();
      reject(new NgaApiError('请求已取消'));
    };
    if (externalSignal) {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  });
  abortPromise.catch(() => {});

  try {
    const workPromise = (async () => {
      const res = await fetch(url, {
        ...init,
        signal: controller.signal,
      });
      const data = await reader(res, controller);
      return {
        status: res.status,
        ok: res.ok,
        headers: res.headers,
        data,
      };
    })();
    workPromise.catch(() => {});

    return await Promise.race([workPromise, abortPromise]);
  } catch (err) {
    if (timedOut) {
      throw new NgaApiError(`网络请求超时（${Math.round(timeoutMs / 1000)}秒），请稍后重试`);
    }
    if (externalSignal?.aborted) {
      throw new NgaApiError('请求已取消');
    }
    throw err;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    if (externalSignal && onExternalAbort) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

export async function fetchBufferWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  externalSignal?: AbortSignal,
  beforeRead?: (res: Response) => void
): Promise<{ status: number; ok: boolean; headers: Response['headers']; buffer: ArrayBuffer }> {
  const { status, ok, headers, data } = await fetchAndReadWithTimeout(
    url,
    init,
    timeoutMs,
    async (res, controller) => {
      if (beforeRead) {
        try {
          beforeRead(res);
        } catch (err) {
          controller.abort();
          throw err;
        }
      }
      return await res.arrayBuffer();
    },
    externalSignal
  );
  return { status, ok, headers, buffer: data };
}

export async function fetchTextWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  externalSignal?: AbortSignal
): Promise<{ status: number; ok: boolean; headers: Response['headers']; text: string }> {
  const { status, ok, headers, data } = await fetchAndReadWithTimeout(
    url,
    init,
    timeoutMs,
    async (res) => await res.text(),
    externalSignal
  );
  return { status, ok, headers, text: data };
}

const AUTH_ERROR_CODES = new Set([1, 14, 2048]);
const AUTH_ERROR_TEXT_RE =
  /请先登录|请登录|你必须先登录|你必须登录|你没有登录|登录已失效|登录失效|登录已过期|尚未登录|未登录|需要登录|访客不能直接访问/;
const NGA_SUCCESS_MESSAGE_RE =
  /发[贴帖]完毕|发[贴帖]成功|发表成功|回复完毕|回复成功|编辑完毕|修改完毕|操作成功|操作完毕|提交成功|发送成功|修改成功|删除成功|收藏成功|取消收藏成功|签到成功|任务已完成/;
const NGA_FAILURE_HINT_RE =
  /请先登录|请登录|你必须先登录|你必须登录|你没有登录|登录已失效|登录失效|未登录|访客不能直接访问|权限不足|没有权限|无权|禁言|禁止|封禁|间隔|过短|过长|太短|太长|不能|无法|失败|错误|不存在|已被删除|已锁定|没找到|没有符合|无符合|无此页|没有找到相关|签名|敏感|频繁|威望不足|审核中|待审核|冷却/;

function parseNonZeroCode(val: unknown): number | undefined {
  if (val === undefined || val === null) return undefined;
  const str = String(val).trim();
  if (!str || !/^-?\d+$/.test(str)) return undefined;
  const num = Number(str);
  return Number.isFinite(num) && num !== 0 ? num : undefined;
}

function parsePositiveIntId(val: unknown): number | undefined {
  if (val === undefined || val === null) return undefined;
  const str = String(val).trim();
  if (!/^\d+$/.test(str)) return undefined;
  const num = Number(str);
  return Number.isSafeInteger(num) && num > 0 ? num : undefined;
}

function hasDataBusinessPayload(dataField: unknown): boolean {
  if (Array.isArray(dataField)) return dataField.length > 0;
  if (!dataField || typeof dataField !== 'object') return false;
  return Object.entries(dataField as Record<string, unknown>).some(([k, v]) => {
    if (k === '__MESSAGE' || k === 'time' || k === 'encode') return false;
    if (k === 'tid' || k === 'pid') {
      return parsePositiveIntId(v) !== undefined;
    }
    return v !== undefined && v !== null && v !== '';
  });
}

function extractPostSuccessRedirect(
  data: Record<string, unknown>,
  msg?: Record<string, unknown>
): { url: string; tid?: number; pid?: number } | null {
  const candidates = [msg?.['4'], msg?.['2'], msg?.['5'], data.url, data.redirect, data.jump];
  for (const raw of candidates) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const readM = trimmed.match(/(?:^|\/)read\.php\?([^"'#\s]+)/i);
    if (!readM?.[1]) continue;
    const qs = readM[1];
    const tidM = qs.match(/(?:^|&)tid=([1-9]\d*)(?:&|$)/i);
    const pidM = qs.match(/(?:^|&)pid=([1-9]\d*)(?:&|$)/i);
    const tid = tidM?.[1] ? parsePositiveIntId(tidM[1]) : undefined;
    const pid = pidM?.[1] ? parsePositiveIntId(pidM[1]) : undefined;
    if (tid !== undefined || pid !== undefined) {
      return { url: trimmed, tid, pid };
    }
  }
  return null;
}

export function extractApiError(
  payload: Record<string, unknown> | null | undefined,
  options?: { allowSuccessMessage?: boolean }
): NgaApiError | null {
  void options;
  if (!payload || typeof payload !== 'object') return null;

  const errField = payload.error;
  const dataField =
    payload.data && typeof payload.data === 'object'
      ? (payload.data as Record<string, unknown>)
      : undefined;
  const msgObj =
    dataField?.__MESSAGE && typeof dataField.__MESSAGE === 'object'
      ? (dataField.__MESSAGE as Record<string, unknown>)
      : undefined;

  let code: number | undefined;
  let msgText = '';
  let hasExplicitMsgErrorCode = false;

  if (msgObj) {
    // In NGA data.__MESSAGE, key '0' is often the banner text "提示信息" while key '3' holds
    // the HTTP/status code (200 on success, or an error code like 2048/403/39).
    const rawCode3 = parseNonZeroCode(msgObj['3']);
    const code3 = rawCode3 !== undefined && rawCode3 !== 200 ? rawCode3 : undefined;
    const rawCode0 = parseNonZeroCode(msgObj['0']);
    const code0 = rawCode0 !== undefined && rawCode0 !== 200 ? rawCode0 : undefined;
    if (code3 !== undefined) {
      code = code3;
      hasExplicitMsgErrorCode = true;
    } else if (code0 !== undefined) {
      code = code0;
      hasExplicitMsgErrorCode = true;
    }
    if (typeof msgObj['1'] === 'string' && msgObj['1'].trim()) {
      msgText = msgObj['1'].trim();
    }
  }

  let errMessage = '';
  let hasErrFieldCode = false;
  if (typeof errField === 'number') {
    const parsedNum = parseNonZeroCode(errField);
    if (parsedNum !== undefined) {
      if (code === undefined) code = parsedNum;
      hasErrFieldCode = true;
    }
  } else if (typeof errField === 'string') {
    const trimmed = errField.trim();
    if (trimmed) {
      if (/^-?\d+$/.test(trimmed)) {
        const parsedNum = parseNonZeroCode(trimmed);
        if (parsedNum !== undefined) {
          if (code === undefined) code = parsedNum;
          hasErrFieldCode = true;
        }
      } else {
        errMessage = trimmed;
      }
    }
  } else if (errField && typeof errField === 'object') {
    const errItems = normalizeObjectList<unknown>(errField);
    let fallbackStr = '';
    for (const item of errItems) {
      if (typeof item === 'number' && Number.isFinite(item) && item !== 0) {
        if (code === undefined) code = item;
        hasErrFieldCode = true;
      } else if (typeof item === 'string') {
        const trimmed = item.trim();
        if (!trimmed) continue;
        if (/^-?\d+$/.test(trimmed)) {
          const parsedNum = parseNonZeroCode(trimmed);
          if (parsedNum !== undefined) {
            if (code === undefined) code = parsedNum;
            hasErrFieldCode = true;
            if (!fallbackStr) fallbackStr = trimmed;
          }
        } else if (!errMessage) {
          errMessage = trimmed;
        }
      }
    }
    if (!errMessage && fallbackStr) {
      errMessage = fallbackStr;
    }
  }

  if (code === undefined && errMessage) {
    const prefixCodeM = errMessage.match(/^(\d+)\s*[:：]/);
    if (prefixCodeM?.[1]) {
      const parsedPrefix = parseNonZeroCode(prefixCodeM[1]);
      if (parsedPrefix !== undefined) code = parsedPrefix;
    }
  }

  const topCode = parseNonZeroCode(payload.code);
  let rawMessage = '';

  if (errMessage) {
    rawMessage = msgText && !NGA_SUCCESS_MESSAGE_RE.test(msgText) ? msgText : errMessage;
  } else if (hasErrFieldCode || hasExplicitMsgErrorCode) {
    rawMessage = msgText || `NGA 接口返回错误 (${code})`;
  } else if (topCode !== undefined) {
    code = topCode;
    rawMessage =
      (typeof payload.msg === 'string' && payload.msg.trim()) ||
      msgText ||
      `NGA 接口返回错误 (${topCode})`;
  } else if (msgObj && msgText) {
    // No payload.error and no explicit non-200 error code.
    // Check failure hints FIRST so echoed/invalid IDs can never suppress an error message.
    if (NGA_FAILURE_HINT_RE.test(msgText)) {
      rawMessage = msgText;
    } else if (NGA_SUCCESS_MESSAGE_RE.test(msgText)) {
      return null;
    } else {
      const hasValidPostResultIds =
        parsePositiveIntId(msgObj['6']) !== undefined ||
        parsePositiveIntId(msgObj['7']) !== undefined ||
        parsePositiveIntId(dataField?.tid) !== undefined ||
        parsePositiveIntId(dataField?.pid) !== undefined;
      if (hasValidPostResultIds || hasDataBusinessPayload(dataField)) {
        return null;
      }
      // Unrecognized __MESSAGE['1'] without success wording or business payload: treat as error
      rawMessage = msgText;
    }
  }

  if (!rawMessage) return null;

  const decodedMessage = unescapeNgaHtml(rawMessage);
  const isAuthError =
    (code !== undefined && AUTH_ERROR_CODES.has(code)) ||
    AUTH_ERROR_TEXT_RE.test(decodedMessage);

  return new NgaApiError(decodedMessage, { code, isAuthError });
}

async function requestNga(
  path: string,
  options: {
    method?: 'GET' | 'POST';
    query?: Record<string, string | number | undefined>;
    form?: Record<string, string | number | undefined>;
    session?: NgaSession | null;
    userAgent?: string;
    signal?: AbortSignal;
    timeoutMs?: number;
    allowSuccessMessage?: boolean;
  } = {}
): Promise<Record<string, unknown>> {
  const method = options.method || 'GET';
  const qs = options.query ? encodeFormBody(options.query) : '';
  const url = `${NGA_BASE_URL}${path}${qs ? `?${qs}` : ''}`;
  const timeoutMs = options.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;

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

    const { buffer, headers: respHeaders, status } = await fetchBufferWithTimeout(
      url,
      fetchInit,
      timeoutMs,
      options.signal
    );
    const text = decodeNgaBuffer(buffer, respHeaders.get('content-type'));
    return { text, status };
  };

  let { text, status } = await doFetch();

  // Recover automatically only on genuine short non-JSON ERROR:15 guestJs challenge pages
  if (!hasValidSessionCredentials(options.session)) {
    const guestToken = extractGuestJsChallengeToken(text);
    if (guestToken) {
      cachedGuestJs = guestToken;
      ({ text, status } = await doFetch());
    }
  }

  const trimmed = text.trim();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('window.script_muti_get_var_store=')) {
    if (trimmed.includes('访客不能直接访问')) {
      throw new NgaApiError('访客校验受限，请稍后重试或登录 NGA 账号', {
        code: status >= 400 ? status : 15,
        isAuthError: true,
      });
    }
    if (status >= 400) {
      throw new NgaApiError(`NGA 服务返回异常状态 (${status})`, { code: status });
    }
    throw new NgaApiError('NGA 返回了非预期网页响应，可能需要登录或网络受限');
  }

  const parsed = parseNgaJson<Record<string, unknown>>(trimmed);
  const apiErr = extractApiError(parsed, { allowSuccessMessage: options.allowSuccessMessage });
  if (apiErr) {
    throw apiErr;
  }
  if (status >= 400) {
    const hasBusinessData =
      hasDataBusinessPayload(parsed.data) ||
      (Array.isArray(parsed.result) && parsed.result.length > 0) ||
      (Boolean(parsed.result && typeof parsed.result === 'object') &&
        Object.keys(parsed.result as Record<string, unknown>).length > 0);
    if (!hasBusinessData) {
      throw new NgaApiError(`NGA 服务返回异常状态 (${status})`, { code: status });
    }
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
  const safePage = Math.max(1, currentPage || 1);
  // On page 2+, totalRows === receivedCount (<= safePerPage) is mathematically impossible as
  // a cross-page total and indicates an endpoint that omitted __ROWS (e.g. favorites).
  const isOmittedCrossPageTotal =
    safePage >= 2 &&
    totalRows > 0 &&
    totalRows === receivedCount &&
    receivedCount <= safePerPage;
  if (totalRows > 0 && !isOmittedCrossPageTotal) {
    if (totalRows > safePage * safePerPage) {
      return true;
    }
    // Favorites and certain endpoints omit __ROWS so totalRows equals page-1 receivedCount;
    // allow advancing when page 1 is nearly full (e.g. 34/35 with a deleted item).
    if (
      safePage === 1 &&
      totalRows === receivedCount &&
      receivedCount >= Math.max(1, safePerPage - 2)
    ) {
      return true;
    }
    return false;
  }
  // Unknown/omitted totalRows (<= 0, e.g. __ROWS omitted/-1, or omitted cross-page total)
  return receivedCount >= Math.min(safePerPage, Math.max(10, Math.floor(safePerPage * 0.5)));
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

    const rawSubjectStr = stringifyContent(t.subject);
    threads.push({
      tid,
      fid: mirrorFid ?? Number(t.fid ?? fallbackFid),
      forumName: effectiveForumName || undefined,
      stid: font.stid,
      subject: rawSubjectStr !== '' ? unescapeNgaHtml(rawSubjectStr) : '无标题',
      author: authorName || (t.authorid ? String(t.authorid) : '未知用户'),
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
          existing.author &&
          existing.author.trim() &&
          existing.author !== '未知' &&
          existing.author !== '未知用户'
            ? existing.author
            : item.author &&
                item.author.trim() &&
                item.author !== '未知' &&
                item.author !== '未知用户'
              ? item.author
              : existing.author || '未知用户';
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
const inFlightHotRequests = new Map<string, Promise<BoardHotPoolCacheEntry>>();

export function clearBoardHotCache(fid?: string | number): void {
  if (fid !== undefined) {
    const prefix = `${String(fid).trim()}::`;
    for (const key of Array.from(boardHotPoolCache.keys())) {
      if (key.startsWith(prefix)) {
        boardHotPoolCache.delete(key);
      }
    }
    for (const key of Array.from(inFlightHotRequests.keys())) {
      if (key.startsWith(prefix)) {
        inFlightHotRequests.delete(key);
      }
    }
  } else {
    boardHotPoolCache.clear();
    inFlightHotRequests.clear();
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
  const fObj = (data.__F && typeof data.__F === 'object' ? data.__F : {}) as Record<string, unknown>;
  const rawThreads = normalizeObjectList<unknown>(data.__T).filter(
    (x): x is Record<string, unknown> => Boolean(x && typeof x === 'object' && !Array.isArray(x))
  );

  const subForums: NgaSubForum[] = [];
  if (fObj.sub_forums && typeof fObj.sub_forums === 'object') {
    for (const [key, val] of Object.entries(fObj.sub_forums as Record<string, unknown>)) {
      if (!val || typeof val !== 'object') continue;
      const entry = val as Record<string | number, unknown>;
      const rawName = entry[1] ?? entry['1'];
      if (rawName === undefined || rawName === null) continue;
      const isStid = key.startsWith('t');
      const rawId = entry[0] ?? entry['0'];
      const idPart = isStid ? key.slice(1) : String(rawId ?? key);
      const rawInfo = entry[2] ?? entry['2'];
      const mirrorNum = toOptionalNumber(entry[3] ?? entry['3']);
      const bitNum = toOptionalNumber(entry[4] ?? entry['4']);
      subForums.push({
        key,
        fid: isStid ? undefined : idPart,
        stid: isStid ? idPart : undefined,
        name: unescapeNgaHtml(stringifyContent(rawName)),
        info:
          rawInfo !== undefined && rawInfo !== null && stringifyContent(rawInfo) !== ''
            ? unescapeNgaHtml(stringifyContent(rawInfo))
            : undefined,
        mirrorId: mirrorNum !== undefined && mirrorNum !== 0 ? mirrorNum : undefined,
        defaultSelected: bitNum !== undefined ? (bitNum & 4) !== 0 : true,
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
    if (!Number.isFinite(tidNum) || tidNum <= 0) continue;
    const typeNum = Number(t.type || 0);
    const font = parseTitleFont(typeof t.topic_misc === 'string' ? t.topic_misc : null);
    const rawAuthor = stringifyContent(t.author);
    const { displayName: authorName } = getAnonyName(rawAuthor);
    const rawLastPoster = stringifyContent(t.lastposter);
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
        content: unescapeNgaHtml(stringifyContent(pObj.content)),
        postdate: Number(pObj.postdate || 0),
      };
    }

    const dedupeKey = `${tidNum}_${replySnippet?.pid || 0}`;
    if (seenRowKeys.has(dedupeKey)) {
      continue;
    }
    seenRowKeys.add(dedupeKey);

    const parentObj = t.parent as Record<string, unknown> | undefined;
    const rawForumName =
      (parentObj && typeof parentObj['2'] === 'string' && parentObj['2'].trim()) ||
      (typeof t.forumname === 'string' && t.forumname.trim()) ||
      '';
    const cleanedForumName = rawForumName ? unescapeNgaHtml(rawForumName) : '';
    const effectiveForumName =
      isForumMirror && cleanedForumName === '版面镜像' ? undefined : cleanedForumName || undefined;

    const rawSubjectStr = stringifyContent(t.subject);
    threads.push({
      tid: tidNum,
      fid: mirrorFid ?? Number(t.fid ?? fallbackFid),
      forumName: effectiveForumName,
      stid: font.stid,
      subject: rawSubjectStr !== '' ? unescapeNgaHtml(rawSubjectStr) : '无标题',
      author: authorName || (t.authorid ? String(t.authorid) : '未知用户'),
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

  const rawPerPage = toOptionalNumber(data.__T__ROWS_PAGE);
  const perPage = rawPerPage !== undefined && rawPerPage > 0 ? rawPerPage : 35;
  const rawTotalRows = toOptionalNumber(data.__ROWS);
  // When __ROWS is omitted (e.g. favorites) or negative (__ROWS: -1), normalize to 0 so
  // pagination falls back to heuristics rather than truncating at page 2.
  const totalRows =
    rawTotalRows === undefined || rawTotalRows < 0 ? 0 : rawTotalRows;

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

export function parseThreadDetailPayload(
  payload: Record<string, unknown>,
  fallbackTid = 0
): NgaThreadDetailResult {
  const data = (payload.data || payload) as Record<string, unknown>;
  const globalObj = (data.__GLOBAL && typeof data.__GLOBAL === 'object' ? data.__GLOBAL : {}) as Record<string, unknown>;
  const attachBaseUrl = String(globalObj._ATTACH_BASE_VIEW || 'img.nga.cn/attachments');
  const tObj = (data.__T && typeof data.__T === 'object' ? data.__T : {}) as Record<string, unknown>;
  const fObj = (data.__F && typeof data.__F === 'object' ? data.__F : {}) as Record<string, unknown>;
  const usersMap = (data.__U && typeof data.__U === 'object' ? data.__U : {}) as Record<string, Record<string, unknown>>;
  const rawPosts = normalizeObjectList<unknown>(data.__R).filter(
    (x): x is Record<string, unknown> => Boolean(x && typeof x === 'object' && !Array.isArray(x))
  );

  const inferredNames = new Map<number, string>();
  if (tObj.authorid && tObj.author && !/^UID:?\d+$/.test(String(tObj.author))) {
    inferredNames.set(Number(tObj.authorid), String(tObj.author));
  }
  for (const r of rawPosts) {
    const contentStr = stringifyContent(r.content);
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
      name: displayName || '未知用户',
      isAnonymous: isAnonymous || uidNum < 0,
      avatar: resolveAvatarUrl(u?.avatar),
      group: u?.honor ? unescapeNgaHtml(String(u.honor)) : undefined,
      reputation: typeof u?.reputation === 'string' ? u.reputation : undefined,
    };
  };

  const mapRawPost = (r: Record<string, unknown>, index: number): NgaPostItem => {
    const authorid = Number(r.authorid || 0);
    const user = resolveUser(authorid, typeof r.author === 'string' ? r.author : undefined);

    const rawAttachs = normalizeObjectList<unknown>(r.attachs).filter(
      (x): x is Record<string, unknown> => Boolean(x && typeof x === 'object' && !Array.isArray(x))
    );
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

    const rawComments = normalizeObjectList<unknown>(r.comment).filter(
      (x): x is Record<string, unknown> => Boolean(x && typeof x === 'object' && !Array.isArray(x))
    );
    const comments: NgaPostComment[] = rawComments.map((c) => {
      const cUid = Number(c.authorid || 0);
      const cUser = resolveUser(cUid, typeof c.author === 'string' ? c.author : undefined);
      return {
        pid: Number(c.pid || 0),
        tid: Number(c.tid || tObj.tid || fallbackTid || 0),
        author: cUser.name,
        authorid: cUid,
        avatar: cUser.avatar,
        content: stringifyContent(c.content),
        postdate: stringifyContent(c.postdate),
      };
    });

    const postType = Number(r.type || 0) || 0;
    const isHidden = (postType & 2) !== 0 || Boolean(r.hidden || r.is_hidden);

    return {
      pid: Number(r.pid || 0),
      tid: Number(r.tid || tObj.tid || fallbackTid || 0),
      fid: Number(r.fid || tObj.fid || 0),
      lou: r.lou !== undefined ? Number(r.lou) : index,
      authorid,
      author: user.name,
      authorGroup: user.group,
      avatar: user.avatar,
      reputation: user.reputation,
      subject: unescapeNgaHtml(stringifyContent(r.subject)),
      content: stringifyContent(r.content),
      postdate: stringifyContent(r.postdate),
      postTimestamp: Number(r.postdatetimestamp || 0),
      fromClient: typeof r.from_client === 'string' ? r.from_client : undefined,
      recommend: Number(r.recommend || 0),
      score: Number(r.score || 0),
      alterinfo: typeof r.alterinfo === 'string' && r.alterinfo ? unescapeNgaHtml(r.alterinfo) : undefined,
      attachs,
      comments,
      isAnonymous: user.isAnonymous,
      isHidden,
    };
  };

  const posts: NgaPostItem[] = rawPosts.map((r, index) => mapRawPost(r, index));

  // Extract official NGA hot replies (`hotreply` / `hotpost`) embedded on the OP post
  const rawHotReplies = normalizeObjectList<unknown>(
    rawPosts[0]?.hotreply ?? rawPosts[0]?.hotpost
  ).filter(
    (x): x is Record<string, unknown> => Boolean(x && typeof x === 'object' && !Array.isArray(x))
  );
  const seenHotPid = new Set<number>();
  const hotReplies: NgaPostItem[] = [];
  for (let i = 0; i < rawHotReplies.length; i++) {
    const hr = rawHotReplies[i];
    const mapped = mapRawPost(hr, i + 1);
    if (mapped.content === '' && mapped.attachs.length === 0) continue;
    if (mapped.pid > 0 && seenHotPid.has(mapped.pid)) continue;
    if (mapped.pid > 0) seenHotPid.add(mapped.pid);
    hotReplies.push(mapped);
  }

  const currentPage = Math.max(1, Number(data.__PAGE || 1) || 1);
  const rawPerPage = toOptionalNumber(data.__R__ROWS_PAGE);
  const perPage = rawPerPage !== undefined && rawPerPage > 0 ? rawPerPage : 20;
  const rawRows = toOptionalNumber(data.__ROWS);
  const isUnknownRows = rawRows === undefined || rawRows < 0;
  const totalRows = isUnknownRows
    ? (currentPage - 1) * perPage + posts.length + (posts.length >= perPage ? perPage : 0)
    : Math.max(posts.length, rawRows);
  const totalPages = isUnknownRows
    ? Math.max(1, posts.length >= perPage ? currentPage + 1 : currentPage)
    : Math.max(1, currentPage, Math.ceil(totalRows / perPage));
  const opAuthor = getAnonyName(stringifyContent(tObj.author)).displayName;
  const tType = Number(tObj.type || 0) || 0;
  const rawSubject = stringifyContent(tObj.subject);

  return {
    tid: Number(tObj.tid || posts[0]?.tid || fallbackTid || 0),
    fid: Number(tObj.fid || fObj.fid || posts[0]?.fid || 0),
    forumName: unescapeNgaHtml(String(fObj.name || '论坛主题')),
    subject: rawSubject !== '' ? unescapeNgaHtml(rawSubject) : posts[0]?.subject || '无标题',
    author: opAuthor || (tObj.authorid ? String(tObj.authorid) : posts[0]?.author || '未知用户'),
    authorid: Number(tObj.authorid || posts[0]?.authorid || 0),
    replies: toOptionalNumber(tObj.replies) ?? Math.max(0, totalRows - 1),
    locked: Number(tObj.locked || 0) === 1 || (tType & (1 << 10)) !== 0,
    digest: Number(tObj.digest || 0) === 1 || (tType & (1 << 4)) !== 0,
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
  payload: Record<string, unknown>,
  fallbackTid = 0
): NgaThreadDetailResult {
  const rawPosts = (Array.isArray(payload.result) ? payload.result : []).filter(
    (x): x is Record<string, unknown> => Boolean(x && typeof x === 'object' && !Array.isArray(x))
  );
  const attachBaseUrl = String(payload.attachPrefix || 'https://img.nga.cn/attachments/')
    .replace(/^https?:\/\//i, '')
    .replace(/\/+$/, '');
  const tAuthorId = Number(payload.tauthorid || 0);
  const tAuthorStr = stringifyContent(payload.tauthor);

  const inferredNames = new Map<number, string>();
  if (tAuthorId && tAuthorStr && !/^UID:?\d+$/.test(tAuthorStr)) {
    inferredNames.set(tAuthorId, tAuthorStr);
  }
  for (const r of rawPosts) {
    const contentStr = stringifyContent(r.content);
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
      name: displayName || '未知用户',
      isAnonymous: isAnonymous || uidNum < 0,
      avatar: resolveAvatarUrl(aObj?.avatar),
      group: groupText ? unescapeNgaHtml(groupText) : undefined,
      reputation: typeof aObj?.reputation === 'string' ? aObj.reputation : undefined,
    };
  };

  const mapAppApiPost = (r: Record<string, unknown>, index: number): NgaPostItem => {
    const author = resolveAuthorObj(r.author, Number(r.authorid || 0));
    const rawAttachs = normalizeObjectList<unknown>(r.attches ?? r.attachs).filter(
      (x): x is Record<string, unknown> => Boolean(x && typeof x === 'object' && !Array.isArray(x))
    );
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

    const rawComments = normalizeObjectList<unknown>(r.comments ?? r.comment).filter(
      (x): x is Record<string, unknown> => Boolean(x && typeof x === 'object' && !Array.isArray(x))
    );
    const comments: NgaPostComment[] = rawComments.map((c) => {
      const cAuthor = resolveAuthorObj(c.author, Number(c.authorid || 0));
      return {
        pid: Number(c.pid || 0),
        tid: Number(c.tid || r.tid || fallbackTid || 0),
        author: cAuthor.name,
        authorid: cAuthor.uid,
        avatar: cAuthor.avatar,
        content: stringifyContent(c.content),
        postdate: stringifyContent(c.postdate),
      };
    });

    const postType = Number(r.type || 0) || 0;
    const isHidden = (postType & 2) !== 0 || Boolean(r.hidden || r.is_hidden);

    return {
      pid: Number(r.pid || 0),
      tid: Number(r.tid || fallbackTid || 0),
      fid: Number(r.fid || payload.fid || 0),
      lou: r.lou !== undefined ? Number(r.lou) : index,
      authorid: author.uid,
      author: author.name,
      authorGroup: author.group,
      avatar: author.avatar,
      reputation: author.reputation,
      subject: unescapeNgaHtml(stringifyContent(r.subject)),
      content: stringifyContent(r.content),
      postdate: stringifyContent(r.postdate),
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
      isHidden,
    };
  };

  const posts: NgaPostItem[] = rawPosts.map((r, index) => mapAppApiPost(r, index));

  // Extract official NGA app_api hot replies (`payload.hot_post`)
  const rawHotPosts = normalizeObjectList<unknown>(
    payload.hot_post ?? payload.hotpost ?? payload.hotreply ?? rawPosts[0]?.hot_post ?? rawPosts[0]?.hotreply
  ).filter(
    (x): x is Record<string, unknown> => Boolean(x && typeof x === 'object' && !Array.isArray(x))
  );
  const seenHotPid = new Set<number>();
  const hotReplies: NgaPostItem[] = [];
  for (let i = 0; i < rawHotPosts.length; i++) {
    const hr = rawHotPosts[i];
    const mapped = mapAppApiPost(hr, i + 1);
    if (mapped.content === '' && mapped.attachs.length === 0) continue;
    if (mapped.pid > 0 && seenHotPid.has(mapped.pid)) continue;
    if (mapped.pid > 0) seenHotPid.add(mapped.pid);
    hotReplies.push(mapped);
  }

  const currentPage = Math.max(1, Number(payload.currentPage || 1) || 1);
  const perPage = Math.max(1, Number(payload.perPage || 20) || 20);
  const rawVrows = toOptionalNumber(payload.vrows);
  const totalRows =
    rawVrows !== undefined && rawVrows >= 0
      ? Math.max(posts.length, rawVrows)
      : Math.max(posts.length, currentPage * perPage);
  const rawTotalPage = toOptionalNumber(payload.totalPage);
  const totalPages = Math.max(
    1,
    rawTotalPage !== undefined && rawTotalPage > 0
      ? rawTotalPage
      : Math.ceil(totalRows / perPage)
  );
  const opAuthor = getAnonyName(tAuthorStr).displayName;

  const topicObj =
    payload.topic && typeof payload.topic === 'object'
      ? (payload.topic as Record<string, unknown>)
      : undefined;
  const topicType =
    Number(payload.ttype ?? payload.topic_type ?? payload.type ?? topicObj?.type ?? 0) || 0;
  const opRaw = rawPosts[0] && Number(rawPosts[0].lou) === 0 ? rawPosts[0] : undefined;
  const opType = opRaw ? Number(opRaw.type || 0) || 0 : 0;
  const locked =
    Number(payload.locked ?? payload.is_lock ?? payload.is_locked ?? topicObj?.locked ?? topicObj?.is_lock ?? 0) === 1 ||
    payload.locked === true ||
    payload.is_lock === true ||
    payload.is_locked === true ||
    (topicType & (1 << 10)) !== 0 ||
    (opType & (1 << 10)) !== 0;
  const digest =
    Number(payload.digest ?? payload.is_digest ?? topicObj?.digest ?? topicObj?.is_digest ?? 0) === 1 ||
    payload.digest === true ||
    payload.is_digest === true ||
    (topicType & (1 << 4)) !== 0;
  const rawSubject = stringifyContent(payload.tsubject);

  return {
    tid: Number(payload.tid || posts[0]?.tid || fallbackTid || 0),
    fid: Number(payload.fid || posts[0]?.fid || 0),
    forumName: unescapeNgaHtml(String(payload.forum_name || '论坛主题')),
    subject: rawSubject !== '' ? unescapeNgaHtml(rawSubject) : posts[0]?.subject || '无标题',
    author: opAuthor || (tAuthorId ? String(tAuthorId) : posts[0]?.author || '未知用户'),
    authorid: tAuthorId || posts[0]?.authorid || 0,
    replies: Math.max(0, totalRows - 1),
    locked,
    digest,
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
  let quote: "'" | '"' | null = null;
  let escaped = false;
  for (let i = startIdx; i < source.length; i++) {
    const ch = source[i];
    if (quote !== null) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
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
  const safeBoundary = boundary.replace(/[\r\n"]/g, '');
  const chunks: Buffer[] = [];
  for (const [k, v] of Object.entries(fields)) {
    const safeKey = k.replace(/[\r\n"\\]/g, '_');
    chunks.push(
      Buffer.from(
        `--${safeBoundary}\r\nContent-Disposition: form-data; name="${safeKey}"\r\n\r\n${v}\r\n`,
        'utf8'
      )
    );
  }
  const safeFieldName = file.fieldName.replace(/[\r\n"\\]/g, '_');
  const safeFileName = file.fileName.replace(/["\r\n\\]/g, '_');
  const cleanedMime = (file.mimeType || 'image/jpeg').replace(/[\r\n"]/g, '').trim();
  const safeMimeType = /^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+(?:;\s*[a-z0-9_.-]+=[a-z0-9_.-]+)*$/i.test(
    cleanedMime
  )
    ? cleanedMime
    : 'application/octet-stream';
  chunks.push(
    Buffer.from(
      `--${safeBoundary}\r\nContent-Disposition: form-data; name="${safeFieldName}"; filename="${safeFileName}"\r\nContent-Type: ${safeMimeType}\r\n\r\n`,
      'utf8'
    )
  );
  chunks.push(Buffer.from(file.bytes));
  chunks.push(Buffer.from(`\r\n--${safeBoundary}--\r\n`, 'utf8'));
  const combined = Buffer.concat(chunks);
  return {
    body: new Uint8Array(combined.buffer, combined.byteOffset, combined.byteLength),
    contentType: `multipart/form-data; boundary=${safeBoundary}`,
    boundary: safeBoundary,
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

function extractBalancedParenCall(
  source: string,
  openParenIdx: number
): { body: string; endIdx: number } | null {
  let depth = 0;
  let quote: "'" | '"' | null = null;
  let escaped = false;
  for (let i = openParenIdx; i < source.length; i++) {
    const ch = source[i];
    if (quote) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
    } else if (ch === '(') {
      depth += 1;
    } else if (ch === ')') {
      depth -= 1;
      if (depth === 0) {
        return { body: source.slice(openParenIdx + 1, i), endIdx: i + 1 };
      }
    }
  }
  return null;
}

function splitTopLevelJsArgs(argBody: string): string[] {
  const args: string[] = [];
  let depth = 0;
  let quote: "'" | '"' | null = null;
  let escaped = false;
  let start = 0;
  for (let i = 0; i < argBody.length; i++) {
    const ch = argBody[i];
    if (quote) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
    } else if (ch === '(' || ch === '[' || ch === '{') {
      depth += 1;
    } else if (ch === ')' || ch === ']' || ch === '}') {
      if (depth > 0) depth -= 1;
    } else if (ch === ',' && depth === 0) {
      args.push(argBody.slice(start, i).trim());
      start = i + 1;
    }
  }
  args.push(argBody.slice(start).trim());
  return args;
}

function unquoteJsLiteral(raw: string): string {
  const trimmed = raw.trim();
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith("'") && trimmed.endsWith("'")) ||
      (trimmed.startsWith('"') && trimmed.endsWith('"')))
  ) {
    return trimmed.slice(1, -1).replace(/\\(['"\\])/g, '$1');
  }
  if (trimmed === 'null' || trimmed === 'undefined') {
    return '';
  }
  return trimmed;
}

export function parseReadHtmlThreadDetail(
  html: string,
  fallbackTid = 0
): NgaThreadDetailResult {
  const attachBaseUrl = 'img.nga.cn/attachments';

  // 1. Pagination: var __PAGE = {0:'/read.php?tid=...',1:totalPages,2:currentPage,3:perPage}
  let totalPages = 1;
  let totalPagesUnknown = false;
  let currentPage = 1;
  let perPage = 20;
  const pageMatch = html.match(/var\s+__PAGE\s*=\s*\{([^}]+)\}/);
  if (pageMatch) {
    const m1 = pageMatch[1].match(/\b1\s*:\s*(-?\d+)/);
    const m2 = pageMatch[1].match(/\b2\s*:\s*(\d+)/);
    const m3 = pageMatch[1].match(/\b3\s*:\s*(\d+)/);
    if (m2) currentPage = Math.max(1, Number(m2[1]) || 1);
    if (m3) perPage = Math.max(1, Number(m3[1]) || 20);
    if (m1) {
      const parsedTotal = Number(m1[1]);
      if (parsedTotal < 0) {
        totalPagesUnknown = true;
      } else {
        totalPages = Math.max(1, parsedTotal || 1);
      }
    }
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

  // 7. Parse each isolated commonui.postArg.proc(...) call within its balanced parentheses
  //    so a malformed call can never cross floor boundaries.
  const posts: NgaPostItem[] = [];
  const procStartRe = /commonui\.postArg\.proc\s*\(/g;
  let pm: RegExpExecArray | null;
  while ((pm = procStartRe.exec(html)) !== null) {
    const openParenIdx = pm.index + pm[0].length - 1;
    const call = extractBalancedParenCall(html, openParenIdx);
    if (!call) continue;
    procStartRe.lastIndex = call.endIdx;

    const args = splitTopLevelJsArgs(call.body);
    if (args.length < 16) continue;

    const lou = toOptionalNumber(unquoteJsLiteral(args[0]));
    const pid = toOptionalNumber(unquoteJsLiteral(args[10]));
    const postType = toOptionalNumber(unquoteJsLiteral(args[11])) ?? 0;
    const authorid = toOptionalNumber(unquoteJsLiteral(args[13]));
    const postTimestamp = toOptionalNumber(unquoteJsLiteral(args[14])) ?? 0;
    if (lou === undefined || pid === undefined || authorid === undefined) continue;

    const scoreParts = unquoteJsLiteral(args[15] || '').split(',');
    const recommend = Number(scoreParts[0] || 0) || 0;
    const fromClient = args.length > 19 ? unquoteJsLiteral(args[19]) || undefined : undefined;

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
      author: displayName || '未知用户',
      authorGroup: u?.honor ? unescapeNgaHtml(String(u.honor)) : undefined,
      avatar: resolveAvatarUrl(u?.avatar),
      reputation: typeof u?.reputation === 'string' ? u.reputation : undefined,
      subject: lou === 0 ? subject : '',
      content: contentByIdx.get(lou) ?? '',
      postdate: dateByIdx.get(lou) || '',
      postTimestamp,
      fromClient,
      recommend,
      score: 0,
      attachs: attachsByIdx.get(lou) || [],
      comments: [],
      isAnonymous: isAnonymous || authorid < 0,
      isHidden: (postType & 2) !== 0,
    });
  }

  if (posts.length === 0) {
    throw new NgaApiError('未能从网页内容中解析出楼层数据，可能需要登录或刷新重试');
  }

  if (totalPagesUnknown) {
    totalPages = Math.max(1, posts.length >= perPage ? currentPage + 1 : currentPage);
  } else {
    totalPages = Math.max(1, totalPages, currentPage);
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
    author: getAnonyName(opAuthorRaw).displayName || '未知用户',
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
  const hasNextPage = parseNextPageFlag(listObj.nextPage);
  const rawItems = normalizeObjectList<Record<string, unknown>>(listObj);
  const threads: NgaPmThread[] = [];

  for (const item of rawItems) {
    if (!item || typeof item !== 'object') continue;
    const mid = Number(item.mid || item.did || 0);
    if (!mid) continue;
    const rawUsers = stringifyContent(item.all_user);
    const participants: string[] = [];
    const trimmedUsers = rawUsers.replace(/^\t+|\t+$/g, '');
    if (trimmedUsers) {
      const parts = trimmedUsers.split('\t');
      for (let i = 0; i + 1 < parts.length; i += 2) {
        const uname = (parts[i + 1] || '').trim();
        if (uname) participants.push(unescapeNgaHtml(uname));
      }
    }
    const fromUid = Number(item.from || 0);
    const fromUsername =
      getAnonyName(
        unescapeNgaHtml(String(item.from_username || (fromUid ? `UID:${fromUid}` : '系统')))
      ).displayName || '未知用户';
    const lastFromUid = Number(item.last_from || fromUid || 0);
    const lastFromUsername =
      getAnonyName(
        unescapeNgaHtml(
          String(item.last_from_username || item.from_username || (lastFromUid ? `UID:${lastFromUid}` : '系统'))
        )
      ).displayName || '未知用户';
    const bit = Number(item.bit || 0);
    const rawSubject = stringifyContent(item.subject);

    threads.push({
      mid,
      subject: rawSubject !== '' ? unescapeNgaHtml(rawSubject) : '无标题私信',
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
  const hasNextPage = parseNextPageFlag(root.nextPage);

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
      const username =
        getAnonyName(unescapeNgaHtml(String(u.username || `UID:${uid}`))).displayName ||
        `UID:${uid}`;
      const avatar = resolveAvatarUrl(u.avatar);
      userMap.set(uid, { username, avatar });
      if (!participantUids.has(uid)) {
        participantUids.add(uid);
        participants.push({ uid, username, avatar });
      }
    }
  }

  // Fallback participants from tab-delimited `allUsers` ("\tuid\tname\tuid\tname\t")
  const rawAllUsers = typeof root.allUsers === 'string' ? root.allUsers : '';
  const trimmedAllUsers = rawAllUsers.replace(/^\t+|\t+$/g, '').trim();
  if (trimmedAllUsers) {
    const parts = trimmedAllUsers.split('\t');
    for (let i = 0; i + 1 < parts.length; i += 2) {
      const uid = Number(parts[i].trim());
      const uname = unescapeNgaHtml((parts[i + 1] || '').trim());
      if (!Number.isFinite(uid) || uid === 0 || !uname) continue;
      const display = getAnonyName(uname).displayName || uname;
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
    const rowSubject = unescapeNgaHtml(stringifyContent(row.subject));
    if (!subject && rowSubject) subject = rowSubject;

    let content = stringifyContent(row.content);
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
        : getAnonyName(unescapeNgaHtml(String(row.from_username || `UID:${fromUid}`))).displayName ||
          `UID:${fromUid}`);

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
        const authorName = getAnonyName(rawAuthor).displayName || '未知用户';
        const repliedId = Number(item['3'] || 0);
        const repliedName = String(item['4'] || '');
        const rawSubject = stringifyContent(item['5'] ?? item.title);
        const threadSubject = rawSubject !== '' ? unescapeNgaHtml(rawSubject) : '主题回复';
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
          fid: f.fid !== undefined && String(f.fid).trim() !== '' ? String(f.fid).trim() : '0',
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
    const rawFid = item.fid !== undefined ? String(item.fid).trim() : '';
    const fid =
      rawFid !== ''
        ? rawFid
        : stid
          ? '0'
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

function isBoardEntryCandidate(val: unknown): val is Record<string, unknown> {
  if (!val || typeof val !== 'object' || Array.isArray(val)) return false;
  const obj = val as Record<string, unknown>;
  return (
    (obj.fid !== undefined || obj.id !== undefined || obj.stid !== undefined) &&
    obj.name !== undefined &&
    obj.name !== null &&
    String(obj.name).trim() !== ''
  );
}

export function parseSearchBoardsPayload(payload: Record<string, unknown>): BoardEntry[] {
  const data = payload.data ?? payload;
  let raw: Record<string, unknown>[];

  if (Array.isArray(data)) {
    raw = normalizeObjectList<Record<string, unknown>>(data);
  } else if (data && typeof data === 'object') {
    const dataRec = data as Record<string, unknown>;
    if (isBoardEntryCandidate(data as unknown)) {
      raw = [dataRec];
    } else if (dataRec['0'] !== undefined) {
      // Distinguish flat numeric-keyed board dictionary ({ '0': { fid, name }, '1': ... })
      // from nested container ({ '0': [ { fid, name }, ... ] } or { '0': { '0': { fid, name } } }).
      raw = isBoardEntryCandidate(dataRec['0'])
        ? normalizeObjectList<Record<string, unknown>>(dataRec)
        : normalizeObjectList<Record<string, unknown>>(dataRec['0']);
    } else if (dataRec.__F !== undefined) {
      const fVal = dataRec.__F;
      raw = isBoardEntryCandidate(fVal)
        ? [fVal]
        : normalizeObjectList<Record<string, unknown>>(fVal);
    } else {
      raw = normalizeObjectList<Record<string, unknown>>(dataRec);
    }
  } else {
    raw = [];
  }

  return raw
    .filter((x) => isBoardEntryCandidate(x))
    .map((x) => {
      const stidRaw = x.stid !== undefined && x.stid !== null ? String(x.stid).trim() : '';
      const stid = stidRaw && stidRaw !== '0' ? stidRaw : undefined;
      const rawFid = x.fid !== undefined && x.fid !== null ? String(x.fid).trim() : '';
      const fid =
        rawFid !== ''
          ? rawFid
          : x.id !== undefined && x.id !== null && String(x.id).trim() !== ''
            ? String(x.id).trim()
            : '0';
      return {
        fid,
        stid,
        name: unescapeNgaHtml(String(x.name)),
        info: x.info ? unescapeNgaHtml(String(x.info)) : undefined,
        icon: typeof x.icon === 'string' && x.icon.trim() ? x.icon.trim() : undefined,
      };
    });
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
        query: { key: keyword, page, __output: 11, __inchst: 'UTF8' },
        session,
      });
      return parseSearchBoardsPayload(payload);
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
    signal?: AbortSignal;
  }): Promise<NgaThreadListResult> {
    const days: NgaHotDays = params.days ?? 1;
    const fidStr = String(params.fid).trim();
    const fallbackFid = Number(params.fid || 0);
    const cacheKey = `${fidStr}::${params.session?.uid || 'anon'}`;

    const buildRankedResult = (entry: BoardHotPoolCacheEntry): NgaThreadListResult => {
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
    };

    if (params.forceRefresh) {
      boardHotPoolCache.delete(cacheKey);
      inFlightHotRequests.delete(cacheKey);
    }

    const cachedEntry = boardHotPoolCache.get(cacheKey);
    if (cachedEntry && cachedEntry.expiresAt > Date.now()) {
      return buildRankedResult(cachedEntry);
    }

    let poolPromise = inFlightHotRequests.get(cacheKey);
    if (!poolPromise) {
      poolPromise = (async (): Promise<BoardHotPoolCacheEntry> => {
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
        // Skip extra app_api subject/list thumbnail fan-out on live pages to avoid 4 redundant requests
        const livePromises = livePageSpecs.map((spec) =>
          ngaApi.fetchBoardThreads({
            fid: params.fid,
            page: spec.page,
            orderBy: spec.orderBy,
            session: params.session,
            skipThumbFetch: true,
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
        return entry;
      })();

      inFlightHotRequests.set(cacheKey, poolPromise);
      const tracked = poolPromise;
      const cleanup = () => {
        if (inFlightHotRequests.get(cacheKey) === tracked) {
          inFlightHotRequests.delete(cacheKey);
        }
      };
      tracked.then(cleanup, cleanup);
    }

    if (params.signal?.aborted) {
      throw new NgaApiError('请求已取消');
    }

    let entry: BoardHotPoolCacheEntry;
    if (params.signal) {
      const sig = params.signal;
      let onAbort: (() => void) | undefined;
      try {
        entry = await Promise.race([
          poolPromise,
          new Promise<never>((_, reject) => {
            onAbort = () => reject(new NgaApiError('请求已取消'));
            sig.addEventListener('abort', onAbort, { once: true });
          }),
        ]);
      } finally {
        if (onAbort) sig.removeEventListener('abort', onAbort);
      }
    } else {
      entry = await poolPromise;
    }

    return buildRankedResult(entry);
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
    skipThumbFetch?: boolean;
    signal?: AbortSignal;
  }): Promise<NgaThreadListResult> {
    const cleanStid =
      params.stid !== undefined &&
      String(params.stid).trim() !== '' &&
      String(params.stid).trim() !== '0'
        ? String(params.stid).trim()
        : undefined;
    const rawFidStr = params.fid !== undefined ? String(params.fid).trim() : '';
    const cleanFid =
      rawFidStr !== '' && !(cleanStid && rawFidStr === '0') ? params.fid : undefined;

    const query: Record<string, string | number | undefined> = {
      fid: cleanFid,
      stid: cleanStid,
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
      signal: params.signal,
    }).catch((err) => {
      if (params.key?.trim() && err instanceof NgaApiError && isNoSearchMatchMessage(err.message)) {
        return null;
      }
      throw err;
    });

    // Fetch official app_api subject/list in parallel to enrich threads with preview thumbnails
    const thumbReq =
      !params.key?.trim() && !params.skipThumbFetch
        ? requestNga('/app_api.php', {
            method: 'POST',
            query: { __lib: 'subject', __act: 'list' },
            form: {
              __lib: 'subject',
              __act: 'list',
              fid: cleanFid,
              stid: cleanStid,
              page: params.page || 1,
              order_by: params.orderBy,
              recommend: params.recommend ? 1 : undefined,
            },
            session: params.session,
            userAgent: NGA_OFFICIAL_UA,
            signal: params.signal,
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
    signal?: AbortSignal;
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
        signal: params.signal,
      });
      return parseAppApiThreadDetailPayload(payload, params.tid || 0);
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
        signal: params.signal,
      });
      return parseThreadDetailPayload(payload, params.tid || 0);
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
      const doHtmlFetch = async (): Promise<{ html: string; status: number }> => {
        const cookie = buildCookieHeader(params.session ?? null, cachedGuestJs);
        const headers: Record<string, string> = {
          'User-Agent': NGA_USER_AGENT,
          Referer: `${NGA_BASE_URL}/`,
        };
        if (cookie) headers.Cookie = cookie;
        const { buffer, headers: respHeaders, status } = await fetchBufferWithTimeout(
          url,
          { method: 'GET', headers, credentials: 'omit' },
          DEFAULT_REQUEST_TIMEOUT_MS,
          params.signal
        );
        return { html: decodeNgaBuffer(buffer, respHeaders.get('content-type')), status };
      };
      let { html, status } = await doHtmlFetch();
      if (!hasValidSessionCredentials(params.session)) {
        const guestToken = extractGuestJsChallengeToken(html);
        if (guestToken) {
          cachedGuestJs = guestToken;
          ({ html, status } = await doHtmlFetch());
        }
      }
      const hasPostContainer =
        /id=['"]postcontent\d+['"]/i.test(html) || /commonui\.postArg\.proc\s*\(/i.test(html);
      if (!hasPostContainer) {
        const hasErrorBoxOrTitle =
          /<title>[^<]*(?:提示信息|错误|登录)[^<]*<\/title>/i.test(html) ||
          /commonui\.errorAlert|__ERROR|class=['"][^'"]*(?:err|alert|prompt|message)[^'"]*['"]/i.test(
            html
          ) ||
          html.length < 12_000;
        if (
          hasErrorBoxOrTitle &&
          /你必须先登录|请先登录|你必须登录|登录已失效|未登录|访客不能直接访问/.test(html)
        ) {
          throw new NgaApiError('需要登录 NGA 账号才能查看该版面帖子', {
            code: 2048,
            isAuthError: true,
          });
        }
        if (status >= 400) {
          throw new NgaApiError(`NGA 服务返回异常状态 (${status})`, { code: status });
        }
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

    // app_api.php does not understand symbolic page='e' (last page); use read.php directly
    if (params.page === 'e') {
      return await fetchReadWithHtmlFallback();
    }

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
      if (!hasValidSessionCredentials(params.session) && err instanceof NgaApiError && err.isAuthError) {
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
    page = 1,
    folder = '1'
  ): Promise<void> {
    const tidarray = pid > 0 ? `${tid}_${pid}` : String(tid);
    await requestNga('/nuke.php', {
      method: 'POST',
      query: { __lib: 'topic_favor_v2', __act: 'del', __output: 11 },
      form: {
        action: 'del',
        folder: folder || '1',
        raw: 3,
        tid,
        pid,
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
        subject: encodeAstralCharsAsEntities(params.subject.trim()),
        content: encodeAstralCharsAsEntities(params.content.trim()),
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
        subject: encodeAstralCharsAsEntities(params.subject || ''),
        content: encodeAstralCharsAsEntities(params.content.trim()),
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
    const uidNum = toOptionalNumber(u?.uid);
    if (!u || !uidNum) return null;
    return {
      uid: uidNum,
      username: getAnonyName(String(u.username || `UID:${uidNum}`)).displayName || `UID:${uidNum}`,
      group: u.group ? unescapeNgaHtml(String(u.group)) : undefined,
      avatar: resolveAvatarUrl(u.avatar),
      rvrc: toOptionalNumber(u.rvrc),
      money: toOptionalNumber(u.money),
      fame: toOptionalNumber(u.fame),
      posts: toOptionalNumber(u.posts),
      regdate: toOptionalNumber(u.regdate),
      ipLoc: u.ipLoc ? unescapeNgaHtml(String(u.ipLoc)) : undefined,
      sign: u.sign ? unescapeNgaHtml(String(u.sign)) : undefined,
      honor: u.honor ? unescapeNgaHtml(String(u.honor)) : undefined,
      muteTime: toOptionalNumber(u.muteTime ?? u.mute_time) ?? 0,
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
    signal?: AbortSignal;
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
      signal: params.signal,
    });
    const data = (payload.data || payload) as Record<string, unknown>;
    const auth = String(data.auth || '');
    const rawAttachUrl = String(data.attach_url || 'https://img.nga.cn/attach.php').trim();
    let resolvedAttachUrl: string;
    if (rawAttachUrl.startsWith('//')) {
      resolvedAttachUrl = normalizeNgaImageHost(`https:${rawAttachUrl}`);
    } else if (rawAttachUrl.startsWith('/')) {
      resolvedAttachUrl = `${NGA_BASE_URL}${rawAttachUrl}`;
    } else {
      resolvedAttachUrl = normalizeNgaImageHost(upgradeToHttps(rawAttachUrl));
    }
    const safeAttachUrl = assertSafeNgaUploadUrl(resolvedAttachUrl);
    const fid = String(data.fid ?? params.fid ?? '');
    if (!auth) {
      throw new NgaApiError('未能获取图片上传凭证，请确认已登录并具有该版面发帖权限');
    }
    return { auth, attachUrl: safeAttachUrl, fid };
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
    signal?: AbortSignal;
  }): Promise<NgaUploadedAttachment> {
    // Strictly validate upload destination BEFORE sending credentials / Cookie
    const safeAttachUrl = assertSafeNgaUploadUrl(params.attachUrl);
    const cookie = buildCookieHeader(params.session, cachedGuestJs);
    let fileBytes: Uint8Array;
    if (params.base64Data) {
      const approxBytes = Math.ceil((params.base64Data.length * 3) / 4);
      if (approxBytes > MAX_UPLOAD_BYTES + 1024) {
        throw new NgaApiError('图片体积超过 15MB 上限，请压缩后再上传');
      }
      const buf = Buffer.from(params.base64Data, 'base64');
      fileBytes = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
    } else {
      const { buffer: ab } = await fetchBufferWithTimeout(
        params.fileUri,
        {},
        UPLOAD_REQUEST_TIMEOUT_MS,
        params.signal,
        (localResp) => {
          if (!localResp.ok) {
            throw new NgaApiError(`读取本地图片失败 (HTTP ${localResp.status})`);
          }
          const contentLen = Number(localResp.headers.get('content-length') || 0);
          if (Number.isFinite(contentLen) && contentLen > MAX_UPLOAD_BYTES) {
            throw new NgaApiError('图片体积超过 15MB 上限，请压缩后再上传');
          }
        }
      );
      fileBytes = new Uint8Array(ab);
    }

    if (fileBytes.byteLength === 0) {
      throw new NgaApiError('未能读取到图片数据，请重新选择图片');
    }
    if (fileBytes.byteLength > MAX_UPLOAD_BYTES) {
      throw new NgaApiError('图片体积超过 15MB 上限，请压缩后再上传');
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
        attachment_file1_url_utf8_name: encodeURIComponent(stripLoneSurrogates(params.fileName)),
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

    const { buffer, headers: respHeaders, ok, status } = await fetchBufferWithTimeout(
      safeAttachUrl,
      {
        method: 'POST',
        headers,
        body: multipart.body as unknown as BodyInit,
        credentials: 'omit',
      },
      UPLOAD_REQUEST_TIMEOUT_MS,
      params.signal
    );
    const rawText = decodeNgaBuffer(buffer, respHeaders.get('content-type'));
    if (!ok) {
      try {
        const parsed = parseNgaJson<Record<string, unknown>>(rawText);
        const apiErr = extractApiError(parsed);
        if (apiErr) throw apiErr;
      } catch (e) {
        if (e instanceof NgaApiError) throw e;
      }
      throw new NgaApiError(`图片上传失败 (HTTP ${status})`, { code: status });
    }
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
    signal?: AbortSignal;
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
        post_subject: encodeAstralCharsAsEntities(params.subject || ''),
        post_content: encodeAstralCharsAsEntities(params.content),
        attachments: params.attachments || undefined,
        attachments_check: params.attachmentsCheck || undefined,
        __inchst: 'UTF8',
      },
      session: params.session,
      signal: params.signal,
    });

    const data = (
      payload.data && typeof payload.data === 'object' ? payload.data : {}
    ) as Record<string, unknown>;
    const msg =
      data.__MESSAGE && typeof data.__MESSAGE === 'object'
        ? (data.__MESSAGE as Record<string, unknown>)
        : undefined;
    const rawMsgText =
      (msg && typeof msg['1'] === 'string' && msg['1'].trim()) ||
      (typeof data['0'] === 'string' && data['0'].trim()) ||
      (typeof payload.msg === 'string' && payload.msg.trim()) ||
      '';

    if (rawMsgText && NGA_FAILURE_HINT_RE.test(rawMsgText)) {
      throw new NgaApiError(unescapeNgaHtml(rawMsgText));
    }

    const redirectInfo = extractPostSuccessRedirect(data, msg);
    const tidNum =
      parsePositiveIntId(data.tid) ??
      parsePositiveIntId(msg?.['6']) ??
      redirectInfo?.tid;
    const pidNum =
      parsePositiveIntId(data.pid) ??
      parsePositiveIntId(msg?.['7']) ??
      redirectInfo?.pid;

    const hasSuccessMessage = Boolean(rawMsgText && NGA_SUCCESS_MESSAGE_RE.test(rawMsgText));
    const hasNewTid =
      tidNum !== undefined && (params.tid === undefined || tidNum !== params.tid);
    const hasNewPid =
      pidNum !== undefined && (params.pid === undefined || pidNum !== params.pid);
    const hasValidNewId =
      params.action === 'new'
        ? tidNum !== undefined || pidNum !== undefined
        : hasNewPid || hasNewTid;
    const hasSuccessRedirect = Boolean(redirectInfo);

    if (!hasSuccessMessage && !hasValidNewId && !hasSuccessRedirect) {
      throw new NgaApiError(
        rawMsgText
          ? unescapeNgaHtml(rawMsgText)
          : '未收到 NGA 发帖成功回执，请检查是否发送成功'
      );
    }

    return {
      message: unescapeNgaHtml(rawMsgText || '发表成功'),
      tid: tidNum,
      pid: pidNum,
    };
  },
};
