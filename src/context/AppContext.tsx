import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useColorScheme } from 'react-native';

import { DEFAULT_PINNED_BOARDS, type BoardEntry } from '../constants/boards';
import { getNgaPalette, type NgaPalette } from '../constants/ngaTheme';
import { ngaApi } from '../services/ngaApi';
import { ngaStorage } from '../services/storage';
import type {
  NgaHistoryItem,
  NgaSession,
  NgaUserProfile,
  ThemePreference,
} from '../types/nga';

interface AppContextValue {
  isHydrated: boolean;
  session: NgaSession | null;
  profile: NgaUserProfile | null;
  history: NgaHistoryItem[];
  pinnedBoards: BoardEntry[];
  themePref: ThemePreference;
  isDark: boolean;
  palette: NgaPalette;
  notiReadTs: number;
  loginWithCredentials: (uid: string, cid: string, extraCookie?: string) => Promise<NgaUserProfile | null>;
  refreshProfile: () => Promise<void>;
  logout: () => Promise<void>;
  recordHistory: (item: NgaHistoryItem) => Promise<void>;
  removeHistory: (tid: number) => Promise<void>;
  clearAllHistory: () => Promise<void>;
  togglePinBoard: (board: BoardEntry) => Promise<void>;
  isBoardPinned: (fid: string, stid?: string) => boolean;
  setThemePref: (pref: ThemePreference) => Promise<void>;
  markNotificationsRead: (ts?: number) => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const systemScheme = useColorScheme();
  const [isHydrated, setIsHydrated] = useState(false);
  const [session, setSession] = useState<NgaSession | null>(null);
  const [profile, setProfile] = useState<NgaUserProfile | null>(null);
  const [history, setHistory] = useState<NgaHistoryItem[]>([]);
  const [pinnedBoards, setPinnedBoards] = useState<BoardEntry[]>(DEFAULT_PINNED_BOARDS);
  const [themePref, setThemePrefState] = useState<ThemePreference>('auto');
  const [notiReadTs, setNotiReadTs] = useState<number>(0);

  useEffect(() => {
    let active = true;
    (async () => {
      const [s, h, b, t, n] = await Promise.all([
        ngaStorage.loadSession(),
        ngaStorage.loadHistory(),
        ngaStorage.loadPinnedBoards(),
        ngaStorage.loadThemePref(),
        ngaStorage.loadNotiReadTs(),
      ]);
      if (!active) return;
      setSession(s);
      setHistory(h);
      setPinnedBoards(b);
      setThemePrefState(t);
      setNotiReadTs(n);
      setIsHydrated(true);

      if (s?.uid) {
        try {
          const p = await ngaApi.fetchUserProfile(s.uid, s);
          if (active && p) setProfile(p);
        } catch {
          // ignore transient network errors on cold start
        }
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const refreshProfile = useCallback(async () => {
    if (!session?.uid) return;
    try {
      const p = await ngaApi.fetchUserProfile(session.uid, session);
      if (p) {
        setProfile(p);
        const updatedSession: NgaSession = {
          ...session,
          username: p.username,
          avatar: p.avatar,
        };
        setSession(updatedSession);
        await ngaStorage.saveSession(updatedSession);
      }
    } catch {
      // ignore
    }
  }, [session]);

  const loginWithCredentials = useCallback(
    async (uid: string, cid: string, extraCookie?: string) => {
      const cleanUid = uid.trim();
      const cleanCid = cid.trim();
      const nextSession: NgaSession = {
        uid: cleanUid,
        cid: cleanCid,
        extraCookie: extraCookie?.trim() || undefined,
        updatedAt: Date.now(),
      };

      // Verify session can read user favorites (confirms valid auth cookie)
      await ngaApi.fetchFavoriteThreads(nextSession, '1', 1);

      let fetchedProfile: NgaUserProfile | null = null;
      try {
        fetchedProfile = await ngaApi.fetchUserProfile(cleanUid, nextSession);
      } catch {
        // profile fetch is optional if favorite check already passed
      }

      const finalSession: NgaSession = {
        ...nextSession,
        username: fetchedProfile?.username,
        avatar: fetchedProfile?.avatar,
      };
      setSession(finalSession);
      setProfile(fetchedProfile);
      await ngaStorage.saveSession(finalSession);
      return fetchedProfile;
    },
    []
  );

  const logout = useCallback(async () => {
    setSession(null);
    setProfile(null);
    await ngaStorage.saveSession(null);
  }, []);

  const recordHistory = useCallback(async (item: NgaHistoryItem) => {
    const next = await ngaStorage.upsertHistory(item);
    setHistory(next);
  }, []);

  const removeHistory = useCallback(async (tid: number) => {
    const next = await ngaStorage.removeHistoryItem(tid);
    setHistory(next);
  }, []);

  const clearAllHistory = useCallback(async () => {
    await ngaStorage.clearHistory();
    setHistory([]);
  }, []);

  const isBoardPinned = useCallback(
    (fid: string, stid?: string) => {
      return pinnedBoards.some((b) =>
        stid ? b.stid === stid : b.fid === fid && !b.stid
      );
    },
    [pinnedBoards]
  );

  const togglePinBoard = useCallback(
    async (board: BoardEntry) => {
      const exists = pinnedBoards.some((b) =>
        board.stid ? b.stid === board.stid : b.fid === board.fid && !b.stid
      );
      const next = exists
        ? pinnedBoards.filter((b) =>
            board.stid ? b.stid !== board.stid : !(b.fid === board.fid && !b.stid)
          )
        : [board, ...pinnedBoards];
      setPinnedBoards(next);
      await ngaStorage.savePinnedBoards(next);
    },
    [pinnedBoards]
  );

  const setThemePref = useCallback(async (pref: ThemePreference) => {
    setThemePrefState(pref);
    await ngaStorage.saveThemePref(pref);
  }, []);

  const markNotificationsRead = useCallback(async (ts?: number) => {
    const val = ts ?? Math.floor(Date.now() / 1000);
    setNotiReadTs(val);
    await ngaStorage.saveNotiReadTs(val);
  }, []);

  const isDark = themePref === 'dark' || (themePref === 'auto' && systemScheme === 'dark');
  const palette = useMemo(() => getNgaPalette(isDark), [isDark]);

  const value = useMemo<AppContextValue>(
    () => ({
      isHydrated,
      session,
      profile,
      history,
      pinnedBoards,
      themePref,
      isDark,
      palette,
      notiReadTs,
      loginWithCredentials,
      refreshProfile,
      logout,
      recordHistory,
      removeHistory,
      clearAllHistory,
      togglePinBoard,
      isBoardPinned,
      setThemePref,
      markNotificationsRead,
    }),
    [
      isHydrated,
      session,
      profile,
      history,
      pinnedBoards,
      themePref,
      isDark,
      palette,
      notiReadTs,
      loginWithCredentials,
      refreshProfile,
      logout,
      recordHistory,
      removeHistory,
      clearAllHistory,
      togglePinBoard,
      isBoardPinned,
      setThemePref,
      markNotificationsRead,
    ]
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
