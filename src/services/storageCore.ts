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

export function getBjtDayKey(nowMs = Date.now()): string {
  const bjt = new Date(nowMs + 8 * 3600 * 1000);
  const y = bjt.getUTCFullYear();
  const m = String(bjt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(bjt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

const MAX_HISTORY_ITEMS = 300;
const MAX_VISITED_BOARDS = 16;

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

export function createNgaStorage(adapter: KeyValueStorage) {
  return {
    async loadSession(): Promise<NgaSession | null> {
      const raw = await adapter.getItem(KEYS.SESSION);
      if (!raw) return null;
      try {
        const parsed = JSON.parse(raw) as NgaSession;
        if (parsed && parsed.uid && parsed.cid) return parsed;
        return null;
      } catch {
        return null;
      }
    },

    async saveSession(session: NgaSession | null): Promise<void> {
      if (!session) {
        await adapter.removeItem(KEYS.SESSION);
        return;
      }
      await adapter.setItem(KEYS.SESSION, JSON.stringify(session));
    },

    async loadHistory(): Promise<NgaHistoryItem[]> {
      const raw = await adapter.getItem(KEYS.HISTORY);
      if (!raw) return [];
      try {
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
      } catch {
        return [];
      }
    },

    async upsertHistory(item: NgaHistoryItem): Promise<NgaHistoryItem[]> {
      const list = await this.loadHistory();
      const filtered = list.filter((x) => x.tid !== item.tid);
      const next = [item, ...filtered].slice(0, MAX_HISTORY_ITEMS);
      await adapter.setItem(KEYS.HISTORY, JSON.stringify(next));
      return next;
    },

    async removeHistoryItem(tid: number): Promise<NgaHistoryItem[]> {
      const list = await this.loadHistory();
      const next = list.filter((x) => x.tid !== tid);
      await adapter.setItem(KEYS.HISTORY, JSON.stringify(next));
      return next;
    },

    async clearHistory(): Promise<void> {
      await adapter.removeItem(KEYS.HISTORY);
    },

    async loadPinnedBoards(): Promise<BoardEntry[]> {
      const raw = await adapter.getItem(KEYS.PINNED_BOARDS);
      if (!raw) return DEFAULT_PINNED_BOARDS;
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
        return DEFAULT_PINNED_BOARDS;
      } catch {
        return DEFAULT_PINNED_BOARDS;
      }
    },

    async savePinnedBoards(boards: BoardEntry[]): Promise<void> {
      await adapter.setItem(KEYS.PINNED_BOARDS, JSON.stringify(boards));
    },

    async loadVisitedBoards(): Promise<BoardEntry[]> {
      const raw = await adapter.getItem(KEYS.VISITED_BOARDS);
      if (!raw) return [];
      try {
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
      } catch {
        return [];
      }
    },

    async upsertVisitedBoard(board: BoardEntry): Promise<BoardEntry[]> {
      const list = await this.loadVisitedBoards();
      const targetKey = getBoardKey(board);
      const filtered = list.filter((x) => getBoardKey(x) !== targetKey);
      const next = [board, ...filtered].slice(0, MAX_VISITED_BOARDS);
      await adapter.setItem(KEYS.VISITED_BOARDS, JSON.stringify(next));
      return next;
    },

    async clearVisitedBoards(): Promise<void> {
      await adapter.removeItem(KEYS.VISITED_BOARDS);
    },

    async loadBoardOrder(): Promise<string[]> {
      const raw = await adapter.getItem(KEYS.BOARD_ORDER);
      if (!raw) return [];
      try {
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed.map(String) : [];
      } catch {
        return [];
      }
    },

    async saveBoardOrder(keys: string[]): Promise<void> {
      await adapter.setItem(KEYS.BOARD_ORDER, JSON.stringify(keys));
    },

    async loadThemePref(): Promise<ThemePreference> {
      const raw = await adapter.getItem(KEYS.THEME);
      if (raw === 'light' || raw === 'dark' || raw === 'auto') return raw;
      return 'auto';
    },

    async saveThemePref(pref: ThemePreference): Promise<void> {
      await adapter.setItem(KEYS.THEME, pref);
    },

    async loadNotiReadTs(): Promise<number> {
      const raw = await adapter.getItem(KEYS.NOTI_READ_TS);
      const num = Number(raw);
      return Number.isFinite(num) ? num : 0;
    },

    async saveNotiReadTs(ts: number): Promise<void> {
      await adapter.setItem(KEYS.NOTI_READ_TS, String(ts));
    },

    async loadAutoCheckIn(): Promise<boolean> {
      const raw = await adapter.getItem(KEYS.AUTO_CHECKIN);
      if (raw === '0' || raw === 'false') return false;
      return true;
    },

    async saveAutoCheckIn(enabled: boolean): Promise<void> {
      await adapter.setItem(KEYS.AUTO_CHECKIN, enabled ? '1' : '0');
    },

    async loadLastAutoCheckIn(): Promise<string> {
      return (await adapter.getItem(KEYS.LAST_AUTO_CHECKIN)) || '';
    },

    async saveLastAutoCheckIn(val: string): Promise<void> {
      await adapter.setItem(KEYS.LAST_AUTO_CHECKIN, val);
    },

    async loadBackgroundPref(): Promise<BackgroundPreference> {
      const raw = await adapter.getItem(KEYS.BACKGROUND_PREF);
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
      await adapter.setItem(KEYS.BACKGROUND_PREF, JSON.stringify(pref));
    },

    async loadCardOpacity(): Promise<number> {
      const raw = await adapter.getItem(KEYS.CARD_OPACITY);
      if (!raw) return DEFAULT_CARD_OPACITY;
      const num = Number(raw);
      return Number.isFinite(num) ? clampCardOpacity(num) : DEFAULT_CARD_OPACITY;
    },

    async saveCardOpacity(opacity: number): Promise<void> {
      await adapter.setItem(KEYS.CARD_OPACITY, String(clampCardOpacity(opacity)));
    },

    async loadFontScale(): Promise<number> {
      const raw = await adapter.getItem(KEYS.FONT_SCALE);
      if (!raw) return DEFAULT_FONT_SCALE;
      const num = Number(raw);
      return Number.isFinite(num) ? clampFontScale(num) : DEFAULT_FONT_SCALE;
    },

    async saveFontScale(scale: number): Promise<void> {
      await adapter.setItem(KEYS.FONT_SCALE, String(clampFontScale(scale)));
    },

    async loadAppBrightness(): Promise<number | null> {
      const raw = await adapter.getItem(KEYS.APP_BRIGHTNESS);
      if (!raw || raw === 'system') return null;
      const num = Number(raw);
      return Number.isFinite(num) ? clampAppBrightness(num) : null;
    },

    async saveAppBrightness(brightness: number | null): Promise<void> {
      if (brightness === null) {
        await adapter.removeItem(KEYS.APP_BRIGHTNESS);
        return;
      }
      await adapter.setItem(KEYS.APP_BRIGHTNESS, String(clampAppBrightness(brightness)));
    },

    async loadCustomUpdateMirror(): Promise<string> {
      return ((await adapter.getItem(KEYS.UPDATE_CUSTOM_MIRROR)) || '').trim();
    },

    async saveCustomUpdateMirror(mirror: string): Promise<void> {
      const clean = mirror.trim();
      if (!clean) {
        await adapter.removeItem(KEYS.UPDATE_CUSTOM_MIRROR);
        return;
      }
      await adapter.setItem(KEYS.UPDATE_CUSTOM_MIRROR, clean);
    },

    async loadSubForumHiddenMap(): Promise<Record<string, string[]>> {
      const raw = await adapter.getItem(KEYS.SUBFORUM_FILTERS);
      if (!raw) return {};
      try {
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' ? (parsed as Record<string, string[]>) : {};
      } catch {
        return {};
      }
    },

    async saveBoardHiddenSubForums(boardKey: string, hiddenKeys: string[]): Promise<void> {
      const all = await this.loadSubForumHiddenMap();
      all[boardKey] = hiddenKeys;
      await adapter.setItem(KEYS.SUBFORUM_FILTERS, JSON.stringify(all));
    },

    async loadPrevPageLanding(): Promise<PrevPageLanding> {
      const raw = await adapter.getItem(KEYS.PREV_PAGE_LANDING);
      return raw === 'top' ? 'top' : 'bottom';
    },

    async savePrevPageLanding(pref: PrevPageLanding): Promise<void> {
      await adapter.setItem(KEYS.PREV_PAGE_LANDING, pref === 'top' ? 'top' : 'bottom');
    },
  };
}
