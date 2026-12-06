import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useColorScheme } from 'react-native';

import {
  boardMatches,
  DEFAULT_PINNED_BOARDS,
  getBoardKey,
  type BoardEntry,
} from '../constants/boards';
import { getNgaPalette, type NgaPalette } from '../constants/ngaTheme';
import { ngaApi } from '../services/ngaApi';
import { ngaStorage } from '../services/storage';
import { applyBoardOrder } from '../services/storageCore';
import type {
  NgaHistoryItem,
  NgaSession,
  NgaUserProfile,
  ThemePreference,
} from '../types/nga';

export interface PostMutationSignal {
  kind: 'reply' | 'new';
  tid?: number;
  fid?: string;
  ts: number;
}

interface AppContextValue {
  isHydrated: boolean;
  session: NgaSession | null;
  profile: NgaUserProfile | null;
  history: NgaHistoryItem[];
  pinnedBoards: BoardEntry[];
  favoriteBoards: BoardEntry[];
  visitedBoards: BoardEntry[];
  isAccountBoardsSynced: boolean;
  themePref: ThemePreference;
  isDark: boolean;
  palette: NgaPalette;
  notiReadTs: number;
  postMutationSignal: PostMutationSignal | null;
  notifyPostCreated: (signal: Omit<PostMutationSignal, 'ts'>) => void;
  loginWithCredentials: (uid: string, cid: string, extraCookie?: string) => Promise<NgaUserProfile | null>;
  refreshProfile: () => Promise<void>;
  refreshFavoriteBoards: () => Promise<void>;
  logout: () => Promise<void>;
  recordHistory: (item: NgaHistoryItem) => Promise<void>;
  removeHistory: (tid: number) => Promise<void>;
  clearAllHistory: () => Promise<void>;
  recordVisitedBoard: (board: BoardEntry) => Promise<void>;
  clearVisitedBoards: () => Promise<void>;
  togglePinBoard: (board: BoardEntry) => Promise<boolean>;
  removeFavoriteBoard: (board: BoardEntry) => Promise<void>;
  moveFavoriteBoard: (board: BoardEntry, direction: 'left' | 'right' | 'top') => Promise<void>;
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
  const [accountBoards, setAccountBoards] = useState<BoardEntry[] | null>(null);
  const [boardOrder, setBoardOrder] = useState<string[]>([]);
  const [visitedBoards, setVisitedBoards] = useState<BoardEntry[]>([]);
  const [themePref, setThemePrefState] = useState<ThemePreference>('auto');
  const [notiReadTs, setNotiReadTs] = useState<number>(0);
  const [postMutationSignal, setPostMutationSignal] = useState<PostMutationSignal | null>(null);

  const notifyPostCreated = useCallback((signal: Omit<PostMutationSignal, 'ts'>) => {
    setPostMutationSignal({ ...signal, ts: Date.now() });
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      const [s, h, b, vb, bo, t, n] = await Promise.all([
        ngaStorage.loadSession(),
        ngaStorage.loadHistory(),
        ngaStorage.loadPinnedBoards(),
        ngaStorage.loadVisitedBoards(),
        ngaStorage.loadBoardOrder(),
        ngaStorage.loadThemePref(),
        ngaStorage.loadNotiReadTs(),
      ]);
      if (!active) return;
      setSession(s);
      setHistory(h);
      setPinnedBoards(b);
      setVisitedBoards(vb);
      setBoardOrder(bo);
      setThemePrefState(t);
      setNotiReadTs(n);
      setIsHydrated(true);

      if (s?.uid) {
        try {
          const [p, favBoards] = await Promise.all([
            ngaApi.fetchUserProfile(s.uid, s).catch(() => null),
            ngaApi.fetchFavoriteBoards(s).catch(() => null),
          ]);
          if (active && p) setProfile(p);
          if (active && favBoards) setAccountBoards(favBoards);
        } catch {
          // ignore transient network errors on cold start
        }
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const refreshFavoriteBoards = useCallback(async () => {
    if (!session) return;
    const favBoards = await ngaApi.fetchFavoriteBoards(session);
    setAccountBoards(favBoards);
  }, [session]);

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

      const [fetchedProfile, favBoards] = await Promise.all([
        ngaApi.fetchUserProfile(cleanUid, nextSession).catch(() => null),
        ngaApi.fetchFavoriteBoards(nextSession).catch(() => null),
      ]);

      const finalSession: NgaSession = {
        ...nextSession,
        username: fetchedProfile?.username,
        avatar: fetchedProfile?.avatar,
      };
      setSession(finalSession);
      setProfile(fetchedProfile);
      if (favBoards) setAccountBoards(favBoards);
      await ngaStorage.saveSession(finalSession);
      return fetchedProfile;
    },
    []
  );

  const logout = useCallback(async () => {
    setSession(null);
    setProfile(null);
    setAccountBoards(null);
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

  const recordVisitedBoard = useCallback(async (board: BoardEntry) => {
    if (!board.name || (!board.fid && !board.stid)) return;
    if (board.fid === '0' && !board.stid) return;
    const next = await ngaStorage.upsertVisitedBoard(board);
    setVisitedBoards(next);
  }, []);

  const clearVisitedBoards = useCallback(async () => {
    await ngaStorage.clearVisitedBoards();
    setVisitedBoards([]);
  }, []);

  const isAccountBoardsSynced = Boolean(session && accountBoards !== null);

  const favoriteBoards = useMemo(() => {
    const base = isAccountBoardsSynced && accountBoards ? accountBoards : pinnedBoards;
    return applyBoardOrder(base, boardOrder);
  }, [accountBoards, boardOrder, isAccountBoardsSynced, pinnedBoards]);

  const isBoardPinned = useCallback(
    (fid: string, stid?: string) => {
      const target = { fid, stid };
      return favoriteBoards.some((b) => boardMatches(b, target));
    },
    [favoriteBoards]
  );

  const togglePinBoard = useCallback(
    async (board: BoardEntry): Promise<boolean> => {
      const targetKey = getBoardKey(board);

      if (session && accountBoards !== null) {
        const prevAccount = accountBoards;
        const prevOrder = boardOrder;
        const exists = prevAccount.some((b) => boardMatches(b, board));
        const nextAccount = exists
          ? prevAccount.filter((b) => !boardMatches(b, board))
          : [board, ...prevAccount];
        const nextOrder = exists
          ? prevOrder.filter((k) => k !== targetKey)
          : [targetKey, ...prevOrder.filter((k) => k !== targetKey)];

        setAccountBoards(nextAccount);
        setBoardOrder(nextOrder);
        try {
          if (exists) {
            await ngaApi.removeFavoriteBoard(session, board);
          } else {
            await ngaApi.addFavoriteBoard(session, board);
          }
          await ngaStorage.saveBoardOrder(nextOrder);
          return !exists;
        } catch (err) {
          setAccountBoards(prevAccount);
          setBoardOrder(prevOrder);
          throw err;
        }
      }

      const exists = pinnedBoards.some((b) => boardMatches(b, board));
      const next = exists
        ? pinnedBoards.filter((b) => !boardMatches(b, board))
        : [board, ...pinnedBoards];
      const nextOrder = exists
        ? boardOrder.filter((k) => k !== targetKey)
        : [targetKey, ...boardOrder.filter((k) => k !== targetKey)];
      setPinnedBoards(next);
      setBoardOrder(nextOrder);
      await Promise.all([
        ngaStorage.savePinnedBoards(next),
        ngaStorage.saveBoardOrder(nextOrder),
      ]);
      return !exists;
    },
    [accountBoards, boardOrder, pinnedBoards, session]
  );

  const removeFavoriteBoard = useCallback(
    async (board: BoardEntry) => {
      const exists = favoriteBoards.some((b) => boardMatches(b, board));
      if (!exists) return;
      await togglePinBoard(board);
    },
    [favoriteBoards, togglePinBoard]
  );

  const moveFavoriteBoard = useCallback(
    async (board: BoardEntry, direction: 'left' | 'right' | 'top') => {
      const current = [...favoriteBoards];
      const idx = current.findIndex((b) => boardMatches(b, board));
      if (idx < 0) return;

      let targetIdx = idx;
      if (direction === 'top') targetIdx = 0;
      else if (direction === 'left') targetIdx = Math.max(0, idx - 1);
      else if (direction === 'right') targetIdx = Math.min(current.length - 1, idx + 1);
      if (targetIdx === idx) return;

      const [moved] = current.splice(idx, 1);
      current.splice(targetIdx, 0, moved);
      const nextOrder = current.map((b) => getBoardKey(b));
      setBoardOrder(nextOrder);
      if (isAccountBoardsSynced) {
        setAccountBoards(current);
        await ngaStorage.saveBoardOrder(nextOrder);
      } else {
        setPinnedBoards(current);
        await Promise.all([
          ngaStorage.savePinnedBoards(current),
          ngaStorage.saveBoardOrder(nextOrder),
        ]);
      }
    },
    [favoriteBoards, isAccountBoardsSynced]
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
      pinnedBoards: favoriteBoards,
      favoriteBoards,
      visitedBoards,
      isAccountBoardsSynced,
      themePref,
      isDark,
      palette,
      notiReadTs,
      postMutationSignal,
      notifyPostCreated,
      loginWithCredentials,
      refreshProfile,
      refreshFavoriteBoards,
      logout,
      recordHistory,
      removeHistory,
      clearAllHistory,
      recordVisitedBoard,
      clearVisitedBoards,
      togglePinBoard,
      removeFavoriteBoard,
      moveFavoriteBoard,
      isBoardPinned,
      setThemePref,
      markNotificationsRead,
    }),
    [
      isHydrated,
      session,
      profile,
      history,
      favoriteBoards,
      visitedBoards,
      isAccountBoardsSynced,
      themePref,
      isDark,
      palette,
      notiReadTs,
      postMutationSignal,
      notifyPostCreated,
      loginWithCredentials,
      refreshProfile,
      refreshFavoriteBoards,
      logout,
      recordHistory,
      removeHistory,
      clearAllHistory,
      recordVisitedBoard,
      clearVisitedBoards,
      togglePinBoard,
      removeFavoriteBoard,
      moveFavoriteBoard,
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
