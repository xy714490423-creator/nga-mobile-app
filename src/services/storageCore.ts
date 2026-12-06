import { DEFAULT_PINNED_BOARDS, type BoardEntry } from '../constants/boards';
import type { NgaHistoryItem, NgaSession, ThemePreference } from '../types/nga';

export interface KeyValueStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

const KEYS = {
  SESSION: 'nga_app_session_v1',
  HISTORY: 'nga_app_history_v1',
  PINNED_BOARDS: 'nga_app_pinned_boards_v1',
  THEME: 'nga_app_theme_v1',
  NOTI_READ_TS: 'nga_app_noti_read_ts_v1',
} as const;

const MAX_HISTORY_ITEMS = 300;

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
  };
}
