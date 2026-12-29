import { DEFAULT_PINNED_BOARDS, getBoardKey, type BoardEntry } from '../constants/boards';
import {
  clampAppBrightness,
  clampCardOpacity,
  clampFontScale,
  DEFAULT_BACKGROUND_PREF,
  DEFAULT_CARD_OPACITY,
  DEFAULT_FONT_SCALE,
  type BackgroundPreference,
} from '../constants/ngaTheme';
import type { NgaHistoryItem, NgaSession, PrevPageLanding, ThemePreference } from '../types/nga';

export interface KeyValueStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

export interface SecureStorageAdapter {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<boolean | void>;
  removeItem(key: string): Promise<boolean | void>;
}

const KEYS = {
  SESSION: 'nga_app_session_v1',
  HISTORY: 'nga_app_history_v1',
  PINNED_BOARDS: 'nga_app_pinned_boards_v1',
  VISITED_BOARDS: 'nga_app_visited_boards_v1',
  BOARD_ORDER: 'nga_app_board_order_v1',
  THEME: 'nga_app_theme_v1',
  NOTI_READ_TS: 'nga_app_noti_read_ts_v1',
  AUTO_CHECKIN: 'nga_app_auto_checkin_v1',
  LAST_AUTO_CHECKIN: 'nga_app_last_auto_checkin_v1',
  BACKGROUND_PREF: 'nga_app_background_pref_v1',
  CARD_OPACITY: 'nga_app_card_opacity_v1',
  FONT_SCALE: 'nga_app_font_scale_v1',
  APP_BRIGHTNESS: 'nga_app_brightness_v1',
  UPDATE_CUSTOM_MIRROR: 'nga_app_update_custom_mirror_v1',
  SUBFORUM_FILTERS: 'nga_app_subforum_filters_v1',
  PREV_PAGE_LANDING: 'nga_app_prev_page_landing_v1',
} as const;

const FORBIDDEN_MAP_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function getBjtDayKey(nowMs = Date.now()): string {
  const bjt = new Date(nowMs + 8 * 3600 * 1000);
  const y = bjt.getUTCFullYear();
  const m = String(bjt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(bjt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

const MAX_HISTORY_ITEMS = 300;
const MAX_VISITED_BOARDS = 16;

function isPlainRecord(val: unknown): val is Record<string, unknown> {
  return Boolean(val) && typeof val === 'object' && !Array.isArray(val);
}

function normalizeSession(raw: unknown): NgaSession | null {
  if (!isPlainRecord(raw)) return null;
  if (typeof raw.uid !== 'string' || typeof raw.cid !== 'string') return null;
  const uid = raw.uid.trim();
  const cid = raw.cid.trim();
  if (!uid || !cid) return null;

  const extraCookie =
    typeof raw.extraCookie === 'string' && raw.extraCookie.trim()
      ? raw.extraCookie.trim()
      : undefined;
  const username =
    typeof raw.username === 'string' && raw.username.trim()
      ? raw.username.trim()
      : undefined;
  const avatar =
    typeof raw.avatar === 'string' && raw.avatar.trim() ? raw.avatar.trim() : undefined;
  const updatedAtNum = Number(raw.updatedAt);
  const updatedAt = Number.isFinite(updatedAtNum) && updatedAtNum > 0 ? updatedAtNum : Date.now();

  return {
    uid,
    cid,
    ...(extraCookie ? { extraCookie } : {}),
    ...(username ? { username } : {}),
    ...(avatar ? { avatar } : {}),
    updatedAt,
  };
}

function parseValidSessionJson(raw: string | null): NgaSession | null {
  if (!raw) return null;
  try {
    return normalizeSession(JSON.parse(raw));
  } catch {
    return null;
  }
}

function normalizeHistoryItem(raw: unknown): NgaHistoryItem | null {
  if (!isPlainRecord(raw)) return null;
  const tidNum = Number(raw.tid);
  if (!Number.isFinite(tidNum) || tidNum <= 0) return null;
  if (typeof raw.subject !== 'string' || !raw.subject.trim()) return null;

  const fidNum = Number(raw.fid);
  const authorIdNum = Number(raw.authorid);
  const repliesNum = Number(raw.replies);
  const lastReadPageNum = Number(raw.lastReadPage);
  const visitedAtNum = Number(raw.visitedAt);

  return {
    tid: Math.floor(tidNum),
    fid: Number.isFinite(fidNum) ? Math.trunc(fidNum) : 0,
    forumName: typeof raw.forumName === 'string' ? raw.forumName : '',
    subject: raw.subject,
    author: typeof raw.author === 'string' ? raw.author : '',
    authorid: Number.isFinite(authorIdNum) ? Math.trunc(authorIdNum) : 0,
    replies: Number.isFinite(repliesNum) && repliesNum >= 0 ? Math.floor(repliesNum) : 0,
    lastReadPage:
      Number.isFinite(lastReadPageNum) && lastReadPageNum >= 1
        ? Math.floor(lastReadPageNum)
        : 1,
    visitedAt: Number.isFinite(visitedAtNum) && visitedAtNum >= 0 ? visitedAtNum : 0,
  };
}

function normalizeBoardEntry(raw: unknown): BoardEntry | null {
  if (!isPlainRecord(raw)) return null;
  if (typeof raw.name !== 'string' || !raw.name.trim()) return null;
  const fid = typeof raw.fid === 'string' ? raw.fid.trim() : raw.fid !== undefined ? String(raw.fid).trim() : '';
  const stid =
    typeof raw.stid === 'string' && raw.stid.trim()
      ? raw.stid.trim()
      : typeof raw.stid === 'number' && Number.isFinite(raw.stid)
        ? String(raw.stid)
        : undefined;
  if (!fid && !stid) return null;
  const icon = typeof raw.icon === 'string' && raw.icon.trim() ? raw.icon.trim() : undefined;
  return {
    fid: fid || '0',
    ...(stid ? { stid } : {}),
    name: raw.name,
    ...(icon ? { icon } : {}),
  };
}

export function applyBoardOrder(boards: BoardEntry[], orderKeys: string[]): BoardEntry[] {
  if (!orderKeys.length || boards.length <= 1) return boards;
  const rank = new Map<string, number>();
  orderKeys.forEach((k, idx) => {
    if (!rank.has(k)) rank.set(k, idx);
  });
  return [...boards].sort((a, b) => {
    const ra = rank.get(getBoardKey(a));
    const rb = rank.get(getBoardKey(b));
    if (ra !== undefined && rb !== undefined) return ra - rb;
    if (ra !== undefined) return -1;
    if (rb !== undefined) return 1;
    return 0;
  });
}

export function createNgaStorage(
  adapter: KeyValueStorage,
  secureAdapter?: SecureStorageAdapter
) {
  const keyQueues = new Map<string, Promise<unknown>>();

  function enqueueKeyOp<T>(key: string, op: () => Promise<T>): Promise<T> {
    const prev = keyQueues.get(key) ?? Promise.resolve();
    const next = prev.catch(() => undefined).then(op);
    const tail = next.then(
      () => undefined,
      () => undefined
    );
    keyQueues.set(key, tail);
    tail.finally(() => {
      if (keyQueues.get(key) === tail) {
        keyQueues.delete(key);
      }
    });
    return next;
  }

  async function safeGetItem(key: string): Promise<string | null> {
    try {
      const value = await adapter.getItem(key);
      return typeof value === 'string' ? value : null;
    } catch {
      return null;
    }
  }

  async function safeSetItem(key: string, value: string): Promise<boolean> {
    try {
      await adapter.setItem(key, value);
      return true;
    } catch {
      return false;
    }
  }

  async function safeRemoveItem(key: string): Promise<boolean> {
    try {
      await adapter.removeItem(key);
      return true;
    } catch {
      return false;
    }
  }

  async function safeSecureGet(key: string): Promise<string | null> {
    if (!secureAdapter) return null;
    try {
      const value = await secureAdapter.getItem(key);
      return typeof value === 'string' ? value : null;
    } catch {
      return null;
    }
  }

  async function safeSecureSet(key: string, value: string): Promise<boolean> {
    if (!secureAdapter) return false;
    try {
      const res = await secureAdapter.setItem(key, value);
      return res !== false;
    } catch {
      return false;
    }
  }

  async function safeSecureRemove(key: string): Promise<boolean> {
    if (!secureAdapter) return true;
    try {
      const res = await secureAdapter.removeItem(key);
      return res !== false;
    } catch {
      return false;
    }
  }

  async function readHistoryUnlocked(): Promise<NgaHistoryItem[]> {
    const raw = await safeGetItem(KEYS.HISTORY);
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      const out: NgaHistoryItem[] = [];
      for (const entry of parsed) {
        const normalized = normalizeHistoryItem(entry);
        if (normalized) out.push(normalized);
      }
      return out;
    } catch {
      return [];
    }
  }

  async function readVisitedBoardsUnlocked(): Promise<BoardEntry[]> {
    const raw = await safeGetItem(KEYS.VISITED_BOARDS);
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      const out: BoardEntry[] = [];
      for (const entry of parsed) {
        const normalized = normalizeBoardEntry(entry);
        if (normalized) out.push(normalized);
      }
      return out;
    } catch {
      return [];
    }
  }

  async function readSubForumHiddenMapUnlocked(): Promise<Record<string, string[]>> {
    const raw = await safeGetItem(KEYS.SUBFORUM_FILTERS);
    if (!raw) return {};
    try {
      const parsed = JSON.parse(raw);
      if (!isPlainRecord(parsed)) return {};
      const out: Record<string, string[]> = {};
      for (const [k, v] of Object.entries(parsed)) {
        if (FORBIDDEN_MAP_KEYS.has(k)) continue;
        if (Array.isArray(v)) {
          out[k] = v.filter((item): item is string => typeof item === 'string');
        }
      }
      return out;
    } catch {
      return {};
    }
  }

  async function saveSessionInternal(session: NgaSession | null): Promise<void> {
    const valid = session ? normalizeSession(session) : null;
    if (!valid) {
      await Promise.all([safeSecureRemove(KEYS.SESSION), safeRemoveItem(KEYS.SESSION)]);
      return;
    }
    const serialized = JSON.stringify(valid);
    if (secureAdapter) {
      const storedSecurely = await safeSecureSet(KEYS.SESSION, serialized);
      if (storedSecurely) {
        await safeRemoveItem(KEYS.SESSION);
        return;
      }
      // Clear any stale KeyStore entry before falling back to AsyncStorage so an old
      // account cannot resurrect on next cold start and overwrite the newer session.
      await safeSecureRemove(KEYS.SESSION);
    }
    await safeSetItem(KEYS.SESSION, serialized);
  }

  return {
    async loadSession(): Promise<NgaSession | null> {
      return enqueueKeyOp(KEYS.SESSION, async () => {
        if (secureAdapter) {
          const secureRaw = await safeSecureGet(KEYS.SESSION);
          const secureSession = parseValidSessionJson(secureRaw);
          if (secureSession) {
            // Ensure no leftover plaintext copy remains in AsyncStorage
            const leftoverPlain = await safeGetItem(KEYS.SESSION);
            if (leftoverPlain !== null) {
              await safeRemoveItem(KEYS.SESSION);
            }
            return secureSession;
          }

          // One-time migration from legacy AsyncStorage plaintext session to AndroidKeyStore
          const legacyRaw = await safeGetItem(KEYS.SESSION);
          const legacySession = parseValidSessionJson(legacyRaw);
          if (legacySession) {
            const migrated = await safeSecureSet(KEYS.SESSION, JSON.stringify(legacySession));
            if (migrated) {
              await safeRemoveItem(KEYS.SESSION);
            }
            return legacySession;
          }
          if (legacyRaw !== null) {
            await safeRemoveItem(KEYS.SESSION);
          }
          return null;
        }

        const raw = await safeGetItem(KEYS.SESSION);
        return parseValidSessionJson(raw);
      });
    },

    async saveSession(session: NgaSession | null): Promise<void> {
      return enqueueKeyOp(KEYS.SESSION, () => saveSessionInternal(session));
    },

    async clearSession(): Promise<void> {
      return enqueueKeyOp(KEYS.SESSION, () => saveSessionInternal(null));
    },

    async loadHistory(): Promise<NgaHistoryItem[]> {
      return readHistoryUnlocked();
    },

    async upsertHistory(item: NgaHistoryItem): Promise<NgaHistoryItem[]> {
      return enqueueKeyOp(KEYS.HISTORY, async () => {
        const list = await readHistoryUnlocked();
        const normalized = normalizeHistoryItem(item);
        if (!normalized) return list;
        const filtered = list.filter((x) => x.tid !== normalized.tid);
        const next = [normalized, ...filtered].slice(0, MAX_HISTORY_ITEMS);
        await safeSetItem(KEYS.HISTORY, JSON.stringify(next));
        return next;
      });
    },

    async removeHistoryItem(tid: number): Promise<NgaHistoryItem[]> {
      return enqueueKeyOp(KEYS.HISTORY, async () => {
        const list = await readHistoryUnlocked();
        const next = list.filter((x) => x.tid !== tid);
        await safeSetItem(KEYS.HISTORY, JSON.stringify(next));
        return next;
      });
    },

    async clearHistory(): Promise<void> {
      return enqueueKeyOp(KEYS.HISTORY, async () => {
        await safeRemoveItem(KEYS.HISTORY);
      });
    },

    async loadPinnedBoards(): Promise<BoardEntry[]> {
      const raw = await safeGetItem(KEYS.PINNED_BOARDS);
      // Distinguish "never configured" (null -> default boards) from user intentionally clearing all ("[]" -> [])
      if (raw === null) return DEFAULT_PINNED_BOARDS;
      try {
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return DEFAULT_PINNED_BOARDS;
        const out: BoardEntry[] = [];
        for (const entry of parsed) {
          const normalized = normalizeBoardEntry(entry);
          if (normalized) out.push(normalized);
        }
        return out;
      } catch {
        return DEFAULT_PINNED_BOARDS;
      }
    },

    async savePinnedBoards(boards: BoardEntry[]): Promise<void> {
      await safeSetItem(KEYS.PINNED_BOARDS, JSON.stringify(boards));
    },

    async loadVisitedBoards(): Promise<BoardEntry[]> {
      return readVisitedBoardsUnlocked();
    },

    async upsertVisitedBoard(board: BoardEntry): Promise<BoardEntry[]> {
      return enqueueKeyOp(KEYS.VISITED_BOARDS, async () => {
        const list = await readVisitedBoardsUnlocked();
        const normalized = normalizeBoardEntry(board);
        if (!normalized) return list;
        const targetKey = getBoardKey(normalized);
        const filtered = list.filter((x) => getBoardKey(x) !== targetKey);
        const next = [normalized, ...filtered].slice(0, MAX_VISITED_BOARDS);
        await safeSetItem(KEYS.VISITED_BOARDS, JSON.stringify(next));
        return next;
      });
    },

    async clearVisitedBoards(): Promise<void> {
      return enqueueKeyOp(KEYS.VISITED_BOARDS, async () => {
        await safeRemoveItem(KEYS.VISITED_BOARDS);
      });
    },

    async loadBoardOrder(): Promise<string[]> {
      const raw = await safeGetItem(KEYS.BOARD_ORDER);
      if (!raw) return [];
      try {
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed.map(String) : [];
      } catch {
        return [];
      }
    },

    async saveBoardOrder(keys: string[]): Promise<void> {
      await safeSetItem(KEYS.BOARD_ORDER, JSON.stringify(keys));
    },

    async loadThemePref(): Promise<ThemePreference> {
      const raw = await safeGetItem(KEYS.THEME);
      if (raw === 'light' || raw === 'dark' || raw === 'auto') return raw;
      return 'auto';
    },

    async saveThemePref(pref: ThemePreference): Promise<void> {
      await safeSetItem(KEYS.THEME, pref);
    },

    async loadNotiReadTs(): Promise<number> {
      const raw = await safeGetItem(KEYS.NOTI_READ_TS);
      const num = Number(raw);
      return Number.isFinite(num) ? num : 0;
    },

    async saveNotiReadTs(ts: number): Promise<void> {
      await safeSetItem(KEYS.NOTI_READ_TS, String(ts));
    },

    async loadAutoCheckIn(): Promise<boolean> {
      const raw = await safeGetItem(KEYS.AUTO_CHECKIN);
      if (raw === '0' || raw === 'false') return false;
      return true;
    },

    async saveAutoCheckIn(enabled: boolean): Promise<void> {
      await safeSetItem(KEYS.AUTO_CHECKIN, enabled ? '1' : '0');
    },

    async loadLastAutoCheckIn(): Promise<string> {
      return (await safeGetItem(KEYS.LAST_AUTO_CHECKIN)) || '';
    },

    async saveLastAutoCheckIn(val: string): Promise<void> {
      await safeSetItem(KEYS.LAST_AUTO_CHECKIN, val);
    },

    async loadBackgroundPref(): Promise<BackgroundPreference> {
      const raw = await safeGetItem(KEYS.BACKGROUND_PREF);
      if (!raw) return DEFAULT_BACKGROUND_PREF;
      try {
        const parsed = JSON.parse(raw) as BackgroundPreference;
        if (parsed && parsed.kind === 'preset' && typeof parsed.id === 'string') {
          return parsed;
        }
        if (parsed && parsed.kind === 'custom' && typeof parsed.uri === 'string' && parsed.uri) {
          return parsed;
        }
      } catch {
        // ignore invalid stored JSON
      }
      return DEFAULT_BACKGROUND_PREF;
    },

    async saveBackgroundPref(pref: BackgroundPreference): Promise<void> {
      await safeSetItem(KEYS.BACKGROUND_PREF, JSON.stringify(pref));
    },

    async loadCardOpacity(): Promise<number> {
      const raw = await safeGetItem(KEYS.CARD_OPACITY);
      if (!raw) return DEFAULT_CARD_OPACITY;
      const num = Number(raw);
      return Number.isFinite(num) ? clampCardOpacity(num) : DEFAULT_CARD_OPACITY;
    },

    async saveCardOpacity(opacity: number): Promise<void> {
      await safeSetItem(KEYS.CARD_OPACITY, String(clampCardOpacity(opacity)));
    },

    async loadFontScale(): Promise<number> {
      const raw = await safeGetItem(KEYS.FONT_SCALE);
      if (!raw) return DEFAULT_FONT_SCALE;
      const num = Number(raw);
      return Number.isFinite(num) ? clampFontScale(num) : DEFAULT_FONT_SCALE;
    },

    async saveFontScale(scale: number): Promise<void> {
      await safeSetItem(KEYS.FONT_SCALE, String(clampFontScale(scale)));
    },

    async loadAppBrightness(): Promise<number | null> {
      const raw = await safeGetItem(KEYS.APP_BRIGHTNESS);
      if (!raw || raw === 'system') return null;
      const num = Number(raw);
      return Number.isFinite(num) ? clampAppBrightness(num) : null;
    },

    async saveAppBrightness(brightness: number | null): Promise<void> {
      if (brightness === null) {
        await safeRemoveItem(KEYS.APP_BRIGHTNESS);
        return;
      }
      await safeSetItem(KEYS.APP_BRIGHTNESS, String(clampAppBrightness(brightness)));
    },

    async loadCustomUpdateMirror(): Promise<string> {
      return ((await safeGetItem(KEYS.UPDATE_CUSTOM_MIRROR)) || '').trim();
    },

    async saveCustomUpdateMirror(mirror: string): Promise<void> {
      const clean = mirror.trim();
      if (!clean) {
        await safeRemoveItem(KEYS.UPDATE_CUSTOM_MIRROR);
        return;
      }
      await safeSetItem(KEYS.UPDATE_CUSTOM_MIRROR, clean);
    },

    async loadSubForumHiddenMap(): Promise<Record<string, string[]>> {
      return readSubForumHiddenMapUnlocked();
    },

    async saveBoardHiddenSubForums(boardKey: string, hiddenKeys: string[]): Promise<void> {
      if (!boardKey || FORBIDDEN_MAP_KEYS.has(boardKey)) return;
      return enqueueKeyOp(KEYS.SUBFORUM_FILTERS, async () => {
        const all = await readSubForumHiddenMapUnlocked();
        all[boardKey] = hiddenKeys.filter((item): item is string => typeof item === 'string');
        await safeSetItem(KEYS.SUBFORUM_FILTERS, JSON.stringify(all));
      });
    },

    async loadPrevPageLanding(): Promise<PrevPageLanding> {
      const raw = await safeGetItem(KEYS.PREV_PAGE_LANDING);
      return raw === 'top' ? 'top' : 'bottom';
    },

    async savePrevPageLanding(pref: PrevPageLanding): Promise<void> {
      await safeSetItem(KEYS.PREV_PAGE_LANDING, pref === 'top' ? 'top' : 'bottom');
    },
  };
}
