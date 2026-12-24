import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, useColorScheme } from 'react-native';

import {
  boardMatches,
  DEFAULT_PINNED_BOARDS,
  getBoardKey,
  type BoardEntry,
} from '../constants/boards';
import {
  clampAppBrightness,
  clampCardOpacity,
  clampFontScale,
  DEFAULT_BACKGROUND_PREF,
  DEFAULT_CARD_OPACITY,
  DEFAULT_FONT_SCALE,
  getNgaPalette,
  type BackgroundPreference,
  type NgaPalette,
} from '../constants/ngaTheme';
import {
  restoreSystemBrightness,
  setAppBrightness as setNativeAppBrightness,
} from '../../modules/nga-native-tools';
import {
  ngaApi,
  type NgaCheckInMissionSummary,
  type NgaCheckInStat,
} from '../services/ngaApi';
import { ngaStorage } from '../services/storage';
import { applyBoardOrder, getBjtDayKey } from '../services/storageCore';
import type {
  NgaHistoryItem,
  NgaSession,
  NgaUserProfile,
  PrevPageLanding,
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
  backgroundPref: BackgroundPreference;
  cardOpacity: number;
  fontScale: number;
  appBrightness: number | null;
  prevPageLanding: PrevPageLanding;
  isDark: boolean;
  palette: NgaPalette;
  notiReadTs: number;
  unreadNotiCount: number;
  autoCheckIn: boolean;
  checkInStat: NgaCheckInStat | null;
  lastCheckInRewardText: string | null;
  postMutationSignal: PostMutationSignal | null;
  notifyPostCreated: (signal: Omit<PostMutationSignal, 'ts'>) => void;
  refreshUnreadCount: () => Promise<number>;
  syncUnreadCountFromItems: (timestamps: number[]) => void;
  setBackgroundPref: (pref: BackgroundPreference) => Promise<void>;
  setCardOpacity: (opacity: number) => Promise<void>;
  setFontScale: (scale: number) => Promise<void>;
  setAppBrightness: (brightness: number | null) => Promise<void>;
  setPrevPageLanding: (pref: PrevPageLanding) => Promise<void>;
  setAutoCheckIn: (enabled: boolean) => Promise<void>;
  refreshCheckInStat: () => Promise<NgaCheckInStat | null>;
  performCheckInNow: () => Promise<{
    message: string;
    alreadyCheckedIn: boolean;
    stat: NgaCheckInStat | null;
    rewards: NgaCheckInMissionSummary;
  } | null>;
  claimCheckInRewardsNow: () => Promise<{
    stat: NgaCheckInStat | null;
    rewards: NgaCheckInMissionSummary;
  } | null>;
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
  const [backgroundPref, setBackgroundPrefState] = useState<BackgroundPreference>(
    DEFAULT_BACKGROUND_PREF
  );
  const [cardOpacity, setCardOpacityState] = useState<number>(DEFAULT_CARD_OPACITY);
  const [fontScale, setFontScaleState] = useState<number>(DEFAULT_FONT_SCALE);
  const [appBrightness, setAppBrightnessState] = useState<number | null>(null);
  const [prevPageLanding, setPrevPageLandingState] = useState<PrevPageLanding>('bottom');
  const appBrightnessRef = useRef<number | null>(null);
  appBrightnessRef.current = appBrightness;
  const [notiReadTs, setNotiReadTs] = useState<number>(0);
  const [unreadNotiCount, setUnreadNotiCount] = useState<number>(0);
  const notiReadTsRef = useRef<number>(0);
  notiReadTsRef.current = notiReadTs;
  const [autoCheckIn, setAutoCheckInState] = useState<boolean>(true);
  const [checkInStat, setCheckInStat] = useState<NgaCheckInStat | null>(null);
  const [lastCheckInRewardText, setLastCheckInRewardText] = useState<string | null>(null);
  const [postMutationSignal, setPostMutationSignal] = useState<PostMutationSignal | null>(null);
  const lastAutoCheckInKeyRef = useRef<string>('');
  const autoCheckInRunningRef = useRef<boolean>(false);

  const notifyPostCreated = useCallback((signal: Omit<PostMutationSignal, 'ts'>) => {
    setPostMutationSignal({ ...signal, ts: Date.now() });
  }, []);

  const runAutoCheckInIfNeeded = useCallback(
    async (activeSession: NgaSession | null, enabled: boolean) => {
      if (!activeSession?.uid || !enabled || autoCheckInRunningRef.current) return;
      // v2 suffix ensures users upgrading from <=1.4.0 automatically claim today's check-in missions once
      const todayKey = `v2:${activeSession.uid}:${getBjtDayKey()}`;
      if (lastAutoCheckInKeyRef.current === todayKey) return;

      autoCheckInRunningRef.current = true;
      try {
        const stat = await ngaApi.fetchCheckInStat(activeSession);
        setCheckInStat(stat);
        if (stat.checkedInToday) {
          // Already checked in today -> still sync check-in mission rewards once for today
          const claimed = await ngaApi.claimCheckInMissions(activeSession, stat).catch(() => null);
          if (claimed?.stat) setCheckInStat(claimed.stat);
          if (claimed?.rewards?.summaryText) {
            setLastCheckInRewardText(claimed.rewards.summaryText);
          }
          lastAutoCheckInKeyRef.current = todayKey;
          await ngaStorage.saveLastAutoCheckIn(todayKey);
          return;
        }
        const res = await ngaApi.performCheckIn(activeSession);
        if (res.stat) {
          setCheckInStat(res.stat);
        } else {
          setCheckInStat({
            ...stat,
            checkedInToday: true,
            sum: res.alreadyCheckedIn ? stat.sum : stat.sum + 1,
            continued: res.alreadyCheckedIn ? stat.continued : stat.continued + 1,
          });
        }
        if (res.rewards?.summaryText) {
          setLastCheckInRewardText(res.rewards.summaryText);
        }
        lastAutoCheckInKeyRef.current = todayKey;
        await ngaStorage.saveLastAutoCheckIn(todayKey);
      } catch {
        // Silent failure on background auto check-in; user can still manually tap
      } finally {
        autoCheckInRunningRef.current = false;
      }
    },
    []
  );

  useEffect(() => {
    let active = true;
    (async () => {
      const [s, h, b, vb, bo, t, n, ac, lastAc, bgPref, opacityVal, fontScaleVal, brightnessVal, prevLandingVal] = await Promise.all([
        ngaStorage.loadSession(),
        ngaStorage.loadHistory(),
        ngaStorage.loadPinnedBoards(),
        ngaStorage.loadVisitedBoards(),
        ngaStorage.loadBoardOrder(),
        ngaStorage.loadThemePref(),
        ngaStorage.loadNotiReadTs(),
        ngaStorage.loadAutoCheckIn(),
        ngaStorage.loadLastAutoCheckIn(),
        ngaStorage.loadBackgroundPref(),
        ngaStorage.loadCardOpacity(),
        ngaStorage.loadFontScale(),
        ngaStorage.loadAppBrightness(),
        ngaStorage.loadPrevPageLanding(),
      ]);
      if (!active) return;
      setSession(s);
      setHistory(h);
      setPinnedBoards(b);
      setVisitedBoards(vb);
      setBoardOrder(bo);
      setThemePrefState(t);
      setNotiReadTs(n);
      setAutoCheckInState(ac);
      lastAutoCheckInKeyRef.current = lastAc;
      setBackgroundPrefState(bgPref);
      setCardOpacityState(opacityVal);
      setFontScaleState(fontScaleVal);
      setAppBrightnessState(brightnessVal);
      setPrevPageLandingState(prevLandingVal);
      if (brightnessVal !== null) {
        setNativeAppBrightness(brightnessVal).catch(() => undefined);
      } else {
        restoreSystemBrightness().catch(() => undefined);
      }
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
        if (active) {
          if (ac) {
            runAutoCheckInIfNeeded(s, true).catch(() => undefined);
          } else {
            ngaApi.fetchCheckInStat(s).then((st) => active && setCheckInStat(st)).catch(() => undefined);
          }
          ngaApi
            .fetchNotifications(s)
            .then((res) => {
              if (!active) return;
              const all = [...res.replies, ...res.pms, ...res.approbations];
              setUnreadNotiCount(all.filter((item) => item.timestamp > n).length);
            })
            .catch(() => undefined);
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
      if (autoCheckIn) {
        runAutoCheckInIfNeeded(finalSession, true).catch(() => undefined);
      }
      return fetchedProfile;
    },
    [autoCheckIn, runAutoCheckInIfNeeded]
  );

  const syncUnreadCountFromItems = useCallback((timestamps: number[]) => {
    const readTs = notiReadTsRef.current;
    const count = timestamps.filter((t) => t > readTs).length;
    setUnreadNotiCount(count);
  }, []);

  const refreshUnreadCount = useCallback(
    async (sessionOverride?: NgaSession | null, readTsOverride?: number): Promise<number> => {
      const activeSession = sessionOverride !== undefined ? sessionOverride : session;
      if (!activeSession?.uid) {
        setUnreadNotiCount(0);
        return 0;
      }
      try {
        const res = await ngaApi.fetchNotifications(activeSession);
        const all = [...res.replies, ...res.pms, ...res.approbations];
        const threshold = readTsOverride !== undefined ? readTsOverride : notiReadTsRef.current;
        const count = all.filter((item) => item.timestamp > threshold).length;
        setUnreadNotiCount(count);
        return count;
      } catch {
        return 0;
      }
    },
    [session]
  );

  const logout = useCallback(async () => {
    setSession(null);
    setProfile(null);
    setAccountBoards(null);
    setCheckInStat(null);
    setLastCheckInRewardText(null);
    setUnreadNotiCount(0);
    await ngaStorage.saveSession(null);
  }, []);

  const setAutoCheckIn = useCallback(
    async (enabled: boolean) => {
      setAutoCheckInState(enabled);
      await ngaStorage.saveAutoCheckIn(enabled);
      if (enabled && session) {
        runAutoCheckInIfNeeded(session, true).catch(() => undefined);
      }
    },
    [session, runAutoCheckInIfNeeded]
  );

  const refreshCheckInStat = useCallback(async (): Promise<NgaCheckInStat | null> => {
    if (!session) {
      setCheckInStat(null);
      return null;
    }
    const stat = await ngaApi.fetchCheckInStat(session);
    setCheckInStat(stat);
    if (stat.checkedInToday) {
      const todayKey = `${session.uid}:${getBjtDayKey()}`;
      lastAutoCheckInKeyRef.current = todayKey;
      await ngaStorage.saveLastAutoCheckIn(todayKey);
    }
    return stat;
  }, [session]);

  const performCheckInNow = useCallback(async () => {
    if (!session) return null;
    const res = await ngaApi.performCheckIn(session);
    if (res.stat) {
      setCheckInStat(res.stat);
    } else {
      setCheckInStat((prev) =>
        prev
          ? {
              ...prev,
              checkedInToday: true,
              sum: res.alreadyCheckedIn ? prev.sum : prev.sum + 1,
              continued: res.alreadyCheckedIn ? prev.continued : prev.continued + 1,
            }
          : {
              continued: 1,
              sum: 1,
              lastTime: Math.floor(Date.now() / 1000),
              checkedInToday: true,
            }
      );
    }
    if (res.rewards?.summaryText) {
      setLastCheckInRewardText(res.rewards.summaryText);
    }
    const todayKey = `v2:${session.uid}:${getBjtDayKey()}`;
    lastAutoCheckInKeyRef.current = todayKey;
    await ngaStorage.saveLastAutoCheckIn(todayKey);
    return res;
  }, [session]);

  const claimCheckInRewardsNow = useCallback(async () => {
    if (!session) return null;
    const res = await ngaApi.claimCheckInMissions(session, checkInStat);
    if (res.stat) {
      setCheckInStat(res.stat);
    }
    if (res.rewards?.summaryText) {
      setLastCheckInRewardText(res.rewards.summaryText);
    }
    const todayKey = `v2:${session.uid}:${getBjtDayKey()}`;
    lastAutoCheckInKeyRef.current = todayKey;
    await ngaStorage.saveLastAutoCheckIn(todayKey);
    return res;
  }, [session, checkInStat]);

  // Also check on returning to foreground (auto check-in across midnight + unread notifications badge)
  useEffect(() => {
    if (!isHydrated || !session) return;
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        if (autoCheckIn) {
          runAutoCheckInIfNeeded(session, autoCheckIn).catch(() => undefined);
        }
        refreshUnreadCount(session).catch(() => undefined);
      }
    });
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') {
        refreshUnreadCount(session).catch(() => undefined);
      }
    }, 90_000);
    return () => {
      sub.remove();
      clearInterval(timer);
    };
  }, [isHydrated, session, autoCheckIn, runAutoCheckInIfNeeded, refreshUnreadCount]);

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

  const setBackgroundPref = useCallback(async (pref: BackgroundPreference) => {
    setBackgroundPrefState(pref);
    await ngaStorage.saveBackgroundPref(pref);
  }, []);

  const setCardOpacity = useCallback(async (opacity: number) => {
    const safe = clampCardOpacity(opacity);
    setCardOpacityState(safe);
    await ngaStorage.saveCardOpacity(safe);
  }, []);

  const setFontScale = useCallback(async (scale: number) => {
    const safe = clampFontScale(scale);
    setFontScaleState(safe);
    await ngaStorage.saveFontScale(safe);
  }, []);

  const setAppBrightness = useCallback(async (brightness: number | null) => {
    if (brightness === null) {
      setAppBrightnessState(null);
      await restoreSystemBrightness();
      await ngaStorage.saveAppBrightness(null);
      return;
    }
    const safe = clampAppBrightness(brightness);
    setAppBrightnessState(safe);
    await setNativeAppBrightness(safe);
    await ngaStorage.saveAppBrightness(safe);
  }, []);

  const setPrevPageLanding = useCallback(async (pref: PrevPageLanding) => {
    const safe: PrevPageLanding = pref === 'top' ? 'top' : 'bottom';
    setPrevPageLandingState(safe);
    await ngaStorage.savePrevPageLanding(safe);
  }, []);

  // Re-apply per-app brightness whenever user returns to the app from background
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        const current = appBrightnessRef.current;
        if (current !== null) {
          setNativeAppBrightness(current).catch(() => undefined);
        } else {
          restoreSystemBrightness().catch(() => undefined);
        }
      }
    });
    return () => sub.remove();
  }, []);

  const markNotificationsRead = useCallback(async (ts?: number) => {
    const val = ts ?? Math.floor(Date.now() / 1000);
    notiReadTsRef.current = val;
    setNotiReadTs(val);
    setUnreadNotiCount(0);
    await ngaStorage.saveNotiReadTs(val);
  }, []);

  const isDark = themePref === 'dark' || (themePref === 'auto' && systemScheme === 'dark');
  const palette = useMemo(() => getNgaPalette(isDark, cardOpacity), [isDark, cardOpacity]);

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
      backgroundPref,
      cardOpacity,
      fontScale,
      appBrightness,
      prevPageLanding,
      isDark,
      palette,
      notiReadTs,
      unreadNotiCount,
      autoCheckIn,
      checkInStat,
      lastCheckInRewardText,
      postMutationSignal,
      notifyPostCreated,
      refreshUnreadCount,
      syncUnreadCountFromItems,
      setBackgroundPref,
      setCardOpacity,
      setFontScale,
      setAppBrightness,
      setPrevPageLanding,
      setAutoCheckIn,
      refreshCheckInStat,
      performCheckInNow,
      claimCheckInRewardsNow,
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
      backgroundPref,
      cardOpacity,
      fontScale,
      appBrightness,
      prevPageLanding,
      isDark,
      palette,
      notiReadTs,
      unreadNotiCount,
      autoCheckIn,
      checkInStat,
      lastCheckInRewardText,
      postMutationSignal,
      notifyPostCreated,
      refreshUnreadCount,
      syncUnreadCountFromItems,
      setBackgroundPref,
      setCardOpacity,
      setFontScale,
      setAppBrightness,
      setPrevPageLanding,
      setAutoCheckIn,
      refreshCheckInStat,
      performCheckInNow,
      claimCheckInRewardsNow,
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
