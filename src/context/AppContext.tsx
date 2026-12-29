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
  clearWebViewCookiesNative,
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

const SLIDER_PERSIST_DEBOUNCE_MS = 200;
const FOREGROUND_SYNC_THROTTLE_MS = 15_000;

function settledValue<T>(res: PromiseSettledResult<T>, fallback: T): T {
  return res.status === 'fulfilled' ? res.value : fallback;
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
  const [notiReadTs, setNotiReadTs] = useState<number>(0);
  const [unreadNotiCount, setUnreadNotiCount] = useState<number>(0);
  const [autoCheckIn, setAutoCheckInState] = useState<boolean>(true);
  const [checkInStat, setCheckInStat] = useState<NgaCheckInStat | null>(null);
  const [lastCheckInRewardText, setLastCheckInRewardText] = useState<string | null>(null);
  const [postMutationSignal, setPostMutationSignal] = useState<PostMutationSignal | null>(null);

  // Monotonic session epoch guards every async account operation against cross-account pollution
  const sessionEpochRef = useRef<number>(0);
  const loginAttemptSeqRef = useRef<number>(0);
  const sessionRef = useRef<NgaSession | null>(null);
  sessionRef.current = session;

  const autoCheckInRef = useRef<boolean>(true);
  autoCheckInRef.current = autoCheckIn;
  const checkInStatRef = useRef<NgaCheckInStat | null>(null);
  checkInStatRef.current = checkInStat;
  const notiReadTsRef = useRef<number>(0);
  notiReadTsRef.current = notiReadTs;
  const appBrightnessRef = useRef<number | null>(null);
  appBrightnessRef.current = appBrightness;

  const accountBoardsRef = useRef<BoardEntry[] | null>(null);
  accountBoardsRef.current = accountBoards;
  const pinnedBoardsRef = useRef<BoardEntry[]>(DEFAULT_PINNED_BOARDS);
  pinnedBoardsRef.current = pinnedBoards;
  const boardOrderRef = useRef<string[]>([]);
  boardOrderRef.current = boardOrder;

  const lastAutoCheckInKeyRef = useRef<string>('');
  const autoCheckInRunningEpochRef = useRef<number | null>(null);
  const lastForegroundSyncAtRef = useRef<number>(0);

  // Debounced & serialized persistence for high-frequency sliders (cardOpacity / appBrightness)
  const cardOpacityTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingCardOpacityRef = useRef<number | null>(null);
  const cardOpacityPersistChainRef = useRef<Promise<void>>(Promise.resolve());
  const cardOpacityResolversRef = useRef<Array<() => void>>([]);

  const brightnessSeqRef = useRef<number>(0);
  const brightnessTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingBrightnessRef = useRef<{ seq: number; value: number | null } | null>(null);
  const nativeBrightnessChainRef = useRef<Promise<void>>(Promise.resolve());
  const brightnessPersistChainRef = useRef<Promise<void>>(Promise.resolve());
  const brightnessResolversRef = useRef<Array<() => void>>([]);

  // Flush any pending slider debounced writes cleanly on unmount
  useEffect(() => {
    return () => {
      if (cardOpacityTimerRef.current) {
        clearTimeout(cardOpacityTimerRef.current);
        cardOpacityTimerRef.current = null;
      }
      if (pendingCardOpacityRef.current !== null) {
        const val = pendingCardOpacityRef.current;
        pendingCardOpacityRef.current = null;
        const resolvers = cardOpacityResolversRef.current.splice(0);
        cardOpacityPersistChainRef.current = cardOpacityPersistChainRef.current
          .then(() => ngaStorage.saveCardOpacity(val))
          .catch(() => undefined)
          .finally(() => {
            resolvers.forEach((resolve) => resolve());
          });
      }

      if (brightnessTimerRef.current) {
        clearTimeout(brightnessTimerRef.current);
        brightnessTimerRef.current = null;
      }
      if (pendingBrightnessRef.current !== null) {
        const pending = pendingBrightnessRef.current;
        pendingBrightnessRef.current = null;
        const resolvers = brightnessResolversRef.current.splice(0);
        brightnessPersistChainRef.current = brightnessPersistChainRef.current
          .then(async () => {
            if (pending.seq !== brightnessSeqRef.current) return;
            await ngaStorage.saveAppBrightness(pending.value);
          })
          .catch(() => undefined)
          .finally(() => {
            resolvers.forEach((resolve) => resolve());
          });
      }
    };
  }, []);

  const notifyPostCreated = useCallback((signal: Omit<PostMutationSignal, 'ts'>) => {
    setPostMutationSignal({ ...signal, ts: Date.now() });
  }, []);

  const runAutoCheckInIfNeeded = useCallback(
    async (activeSession: NgaSession | null, enabled: boolean, expectedEpoch?: number) => {
      const epoch = expectedEpoch ?? sessionEpochRef.current;
      if (!activeSession?.uid || !enabled) return;
      if (epoch !== sessionEpochRef.current) return;
      if (autoCheckInRunningEpochRef.current === epoch) return;

      // v2 suffix ensures users upgrading from <=1.4.0 automatically claim today's check-in missions once
      const todayKey = `v2:${activeSession.uid}:${getBjtDayKey()}`;
      if (lastAutoCheckInKeyRef.current === todayKey) return;

      autoCheckInRunningEpochRef.current = epoch;
      try {
        const stat = await ngaApi.fetchCheckInStat(activeSession);
        if (epoch !== sessionEpochRef.current) return;
        checkInStatRef.current = stat;
        setCheckInStat(stat);

        if (stat.checkedInToday) {
          const claimed = await ngaApi.claimCheckInMissions(activeSession, stat).catch(() => null);
          if (epoch !== sessionEpochRef.current) return;
          if (claimed?.stat) {
            checkInStatRef.current = claimed.stat;
            setCheckInStat(claimed.stat);
          }
          if (claimed?.rewards?.summaryText) {
            setLastCheckInRewardText(claimed.rewards.summaryText);
          }
          lastAutoCheckInKeyRef.current = todayKey;
          await ngaStorage.saveLastAutoCheckIn(todayKey);
          return;
        }

        const res = await ngaApi.performCheckIn(activeSession);
        if (epoch !== sessionEpochRef.current) return;
        if (res.stat) {
          checkInStatRef.current = res.stat;
          setCheckInStat(res.stat);
        } else {
          const fallbackStat: NgaCheckInStat = {
            ...stat,
            checkedInToday: true,
            sum: res.alreadyCheckedIn ? stat.sum : stat.sum + 1,
            continued: res.alreadyCheckedIn ? stat.continued : stat.continued + 1,
          };
          checkInStatRef.current = fallbackStat;
          setCheckInStat(fallbackStat);
        }
        if (res.rewards?.summaryText) {
          setLastCheckInRewardText(res.rewards.summaryText);
        }
        lastAutoCheckInKeyRef.current = todayKey;
        await ngaStorage.saveLastAutoCheckIn(todayKey);
      } catch {
        // Silent failure on background auto check-in; user can still manually tap
      } finally {
        if (autoCheckInRunningEpochRef.current === epoch) {
          autoCheckInRunningEpochRef.current = null;
        }
      }
    },
    []
  );

  // Cold-start hydration: Promise.allSettled + try/finally guarantees splash screen NEVER hangs
  useEffect(() => {
    let active = true;
    const hydrateEpoch = sessionEpochRef.current;

    (async () => {
      let hydratedSession: NgaSession | null = null;
      let hydratedNotiReadTs = 0;
      let hydratedAutoCheckIn = true;

      try {
        const results = await Promise.allSettled([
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

        const s = settledValue(results[0], null);
        const h = settledValue(results[1], []);
        const b = settledValue(results[2], DEFAULT_PINNED_BOARDS);
        const vb = settledValue(results[3], []);
        const bo = settledValue(results[4], []);
        const t = settledValue(results[5], 'auto' as ThemePreference);
        const n = settledValue(results[6], 0);
        const ac = settledValue(results[7], true);
        const lastAc = settledValue(results[8], '');
        const bgPref = settledValue(results[9], DEFAULT_BACKGROUND_PREF);
        const opacityVal = settledValue(results[10], DEFAULT_CARD_OPACITY);
        const fontScaleVal = settledValue(results[11], DEFAULT_FONT_SCALE);
        const brightnessVal = settledValue(results[12], null);
        const prevLandingVal = settledValue(results[13], 'bottom' as PrevPageLanding);

        setHistory(h);
        pinnedBoardsRef.current = b;
        setPinnedBoards(b);
        setVisitedBoards(vb);
        boardOrderRef.current = bo;
        setBoardOrder(bo);
        setThemePrefState(t);
        autoCheckInRef.current = ac;
        setAutoCheckInState(ac);
        setBackgroundPrefState(bgPref);
        setCardOpacityState(opacityVal);
        setFontScaleState(fontScaleVal);
        setPrevPageLandingState(prevLandingVal);

        // Apply hydrated brightness only if user hasn't already changed brightness
        if (brightnessSeqRef.current === 0) {
          appBrightnessRef.current = brightnessVal;
          setAppBrightnessState(brightnessVal);
          const initSeq = brightnessSeqRef.current;
          nativeBrightnessChainRef.current = nativeBrightnessChainRef.current
            .then(async () => {
              if (initSeq !== brightnessSeqRef.current) return;
              if (brightnessVal !== null) {
                await setNativeAppBrightness(brightnessVal);
              } else {
                await restoreSystemBrightness();
              }
            })
            .catch(() => undefined);
        }

        // Only apply hydrated session if no login/logout happened while storage was loading
        if (hydrateEpoch === sessionEpochRef.current) {
          sessionRef.current = s;
          setSession(s);
          notiReadTsRef.current = n;
          setNotiReadTs(n);
          lastAutoCheckInKeyRef.current = lastAc;
          hydratedSession = s;
          hydratedNotiReadTs = n;
          hydratedAutoCheckIn = ac;
        }
      } catch {
        // Fallback safely to defaults; finally guarantees isHydrated becomes true
      } finally {
        if (active) {
          setIsHydrated(true);
        }
      }

      if (!active || !hydratedSession?.uid || hydrateEpoch !== sessionEpochRef.current) {
        return;
      }

      const bgEpoch = sessionEpochRef.current;
      try {
        const [p, favBoards] = await Promise.all([
          ngaApi.fetchUserProfile(hydratedSession.uid, hydratedSession).catch(() => null),
          ngaApi.fetchFavoriteBoards(hydratedSession).catch(() => null),
        ]);
        if (!active || bgEpoch !== sessionEpochRef.current) return;
        if (p) setProfile(p);
        if (favBoards) {
          accountBoardsRef.current = favBoards;
          setAccountBoards(favBoards);
        }
      } catch {
        // ignore transient network errors on cold start
      }

      if (!active || bgEpoch !== sessionEpochRef.current) return;

      if (hydratedAutoCheckIn) {
        runAutoCheckInIfNeeded(hydratedSession, true, bgEpoch).catch(() => undefined);
      } else {
        ngaApi
          .fetchCheckInStat(hydratedSession)
          .then((st) => {
            if (!active || bgEpoch !== sessionEpochRef.current) return;
            checkInStatRef.current = st;
            setCheckInStat(st);
          })
          .catch(() => undefined);
      }

      ngaApi
        .fetchNotifications(hydratedSession)
        .then((res) => {
          if (!active || bgEpoch !== sessionEpochRef.current) return;
          const all = [...res.replies, ...res.pms, ...res.approbations];
          const threshold = Math.max(hydratedNotiReadTs, notiReadTsRef.current);
          const count = all.filter((item) => item.timestamp > threshold).length;
          setUnreadNotiCount((prev) => (prev === count ? prev : count));
        })
        .catch(() => undefined);
    })();

    return () => {
      active = false;
    };
  }, [runAutoCheckInIfNeeded]);

  const refreshFavoriteBoards = useCallback(async () => {
    const activeSession = sessionRef.current;
    if (!activeSession) return;
    const epoch = sessionEpochRef.current;
    const favBoards = await ngaApi.fetchFavoriteBoards(activeSession);
    if (epoch !== sessionEpochRef.current) return;
    accountBoardsRef.current = favBoards;
    setAccountBoards(favBoards);
  }, []);

  const refreshProfile = useCallback(async () => {
    const activeSession = sessionRef.current;
    if (!activeSession?.uid) return;
    const epoch = sessionEpochRef.current;
    try {
      const p = await ngaApi.fetchUserProfile(activeSession.uid, activeSession);
      if (epoch !== sessionEpochRef.current || !p) return;
      setProfile(p);
      const latestSession = sessionRef.current;
      if (!latestSession || epoch !== sessionEpochRef.current) return;
      if (latestSession.username !== p.username || latestSession.avatar !== p.avatar) {
        const updatedSession: NgaSession = {
          ...latestSession,
          username: p.username,
          avatar: p.avatar,
        };
        sessionRef.current = updatedSession;
        setSession(updatedSession);
        await ngaStorage.saveSession(updatedSession);
      }
    } catch {
      // ignore transient network errors
    }
  }, []);

  const syncUnreadCountFromItems = useCallback((timestamps: number[]) => {
    const readTs = notiReadTsRef.current;
    const count = timestamps.filter((t) => t > readTs).length;
    setUnreadNotiCount((prev) => (prev === count ? prev : count));
  }, []);

  const refreshUnreadCount = useCallback(
    async (sessionOverride?: NgaSession | null, readTsOverride?: number): Promise<number> => {
      const activeSession = sessionOverride !== undefined ? sessionOverride : sessionRef.current;
      const epoch = sessionEpochRef.current;
      if (!activeSession?.uid) {
        setUnreadNotiCount((prev) => (prev === 0 ? prev : 0));
        return 0;
      }
      try {
        const res = await ngaApi.fetchNotifications(activeSession);
        if (epoch !== sessionEpochRef.current) return 0;
        const all = [...res.replies, ...res.pms, ...res.approbations];
        const threshold = readTsOverride !== undefined ? readTsOverride : notiReadTsRef.current;
        const count = all.filter((item) => item.timestamp > threshold).length;
        setUnreadNotiCount((prev) => (prev === count ? prev : count));
        return count;
      } catch {
        return 0;
      }
    },
    []
  );

  const loginWithCredentials = useCallback(
    async (uid: string, cid: string, extraCookie?: string) => {
      const attemptSeq = ++loginAttemptSeqRef.current;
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
      if (attemptSeq !== loginAttemptSeqRef.current) return null;

      const [fetchedProfile, favBoards] = await Promise.all([
        ngaApi.fetchUserProfile(cleanUid, nextSession).catch(() => null),
        ngaApi.fetchFavoriteBoards(nextSession).catch(() => null),
      ]);
      if (attemptSeq !== loginAttemptSeqRef.current) return null;

      const finalSession: NgaSession = {
        ...nextSession,
        username: fetchedProfile?.username,
        avatar: fetchedProfile?.avatar,
      };

      // Advance session epoch and synchronously wipe all previous account-scoped state
      const nextEpoch = ++sessionEpochRef.current;
      sessionRef.current = finalSession;
      setSession(finalSession);
      setProfile(fetchedProfile);

      const nextAccountBoards = favBoards ?? null;
      accountBoardsRef.current = nextAccountBoards;
      setAccountBoards(nextAccountBoards);

      checkInStatRef.current = null;
      setCheckInStat(null);
      setLastCheckInRewardText(null);
      notiReadTsRef.current = 0;
      setNotiReadTs(0);
      setUnreadNotiCount(0);
      lastAutoCheckInKeyRef.current = '';
      autoCheckInRunningEpochRef.current = null;
      lastForegroundSyncAtRef.current = 0;

      await Promise.allSettled([
        ngaStorage.saveSession(finalSession),
        ngaStorage.saveNotiReadTs(0),
      ]);

      if (nextEpoch !== sessionEpochRef.current) return fetchedProfile;

      if (autoCheckInRef.current) {
        runAutoCheckInIfNeeded(finalSession, true, nextEpoch).catch(() => undefined);
      } else {
        ngaApi
          .fetchCheckInStat(finalSession)
          .then((st) => {
            if (nextEpoch !== sessionEpochRef.current) return;
            checkInStatRef.current = st;
            setCheckInStat(st);
          })
          .catch(() => undefined);
      }
      refreshUnreadCount(finalSession, 0).catch(() => undefined);

      return fetchedProfile;
    },
    [refreshUnreadCount, runAutoCheckInIfNeeded]
  );

  const logout = useCallback(async () => {
    // Cancel any in-flight login and invalidate all in-flight account fetches
    ++loginAttemptSeqRef.current;
    ++sessionEpochRef.current;

    sessionRef.current = null;
    setSession(null);
    setProfile(null);
    accountBoardsRef.current = null;
    setAccountBoards(null);
    checkInStatRef.current = null;
    setCheckInStat(null);
    setLastCheckInRewardText(null);
    notiReadTsRef.current = 0;
    setNotiReadTs(0);
    setUnreadNotiCount(0);
    lastAutoCheckInKeyRef.current = '';
    autoCheckInRunningEpochRef.current = null;
    lastForegroundSyncAtRef.current = 0;

    await Promise.allSettled([
      ngaStorage.saveSession(null),
      ngaStorage.saveNotiReadTs(0),
      ngaStorage.saveLastAutoCheckIn(''),
      typeof clearWebViewCookiesNative === 'function'
        ? clearWebViewCookiesNative()
        : Promise.resolve(false),
    ]);
  }, []);

  const setAutoCheckIn = useCallback(
    async (enabled: boolean) => {
      autoCheckInRef.current = enabled;
      setAutoCheckInState(enabled);
      await ngaStorage.saveAutoCheckIn(enabled);
      const activeSession = sessionRef.current;
      if (enabled && activeSession) {
        runAutoCheckInIfNeeded(activeSession, true, sessionEpochRef.current).catch(() => undefined);
      }
    },
    [runAutoCheckInIfNeeded]
  );

  const refreshCheckInStat = useCallback(async (): Promise<NgaCheckInStat | null> => {
    const activeSession = sessionRef.current;
    const epoch = sessionEpochRef.current;
    if (!activeSession) {
      checkInStatRef.current = null;
      setCheckInStat(null);
      return null;
    }
    const stat = await ngaApi.fetchCheckInStat(activeSession);
    if (epoch !== sessionEpochRef.current) return null;
    checkInStatRef.current = stat;
    setCheckInStat(stat);
    return stat;
  }, []);

  const performCheckInNow = useCallback(async () => {
    const activeSession = sessionRef.current;
    const epoch = sessionEpochRef.current;
    if (!activeSession) return null;
    const res = await ngaApi.performCheckIn(activeSession);
    if (epoch !== sessionEpochRef.current) return null;
    if (res.stat) {
      checkInStatRef.current = res.stat;
      setCheckInStat(res.stat);
    } else {
      setCheckInStat((prev) => {
        const nextStat: NgaCheckInStat = prev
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
            };
        checkInStatRef.current = nextStat;
        return nextStat;
      });
    }
    if (res.rewards?.summaryText) {
      setLastCheckInRewardText(res.rewards.summaryText);
    }
    const todayKey = `v2:${activeSession.uid}:${getBjtDayKey()}`;
    lastAutoCheckInKeyRef.current = todayKey;
    await ngaStorage.saveLastAutoCheckIn(todayKey);
    return res;
  }, []);

  const claimCheckInRewardsNow = useCallback(async () => {
    const activeSession = sessionRef.current;
    const epoch = sessionEpochRef.current;
    if (!activeSession) return null;
    const res = await ngaApi.claimCheckInMissions(activeSession, checkInStatRef.current);
    if (epoch !== sessionEpochRef.current) return null;
    if (res.stat) {
      checkInStatRef.current = res.stat;
      setCheckInStat(res.stat);
    }
    if (res.rewards?.summaryText) {
      setLastCheckInRewardText(res.rewards.summaryText);
    }
    const todayKey = `v2:${activeSession.uid}:${getBjtDayKey()}`;
    lastAutoCheckInKeyRef.current = todayKey;
    await ngaStorage.saveLastAutoCheckIn(todayKey);
    return res;
  }, []);

  const hasSession = Boolean(session?.uid);

  // Foreground resume check (15s minimum throttle) + 90s periodic unread sync
  useEffect(() => {
    if (!isHydrated || !hasSession) return;
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState !== 'active') return;
      const now = Date.now();
      if (now - lastForegroundSyncAtRef.current < FOREGROUND_SYNC_THROTTLE_MS) return;
      lastForegroundSyncAtRef.current = now;

      const activeSession = sessionRef.current;
      if (!activeSession?.uid) return;
      const epoch = sessionEpochRef.current;
      if (autoCheckInRef.current) {
        runAutoCheckInIfNeeded(activeSession, true, epoch).catch(() => undefined);
      }
      refreshUnreadCount(activeSession).catch(() => undefined);
    });
    const timer = setInterval(() => {
      if (AppState.currentState !== 'active') return;
      const activeSession = sessionRef.current;
      if (!activeSession?.uid) return;
      refreshUnreadCount(activeSession).catch(() => undefined);
    }, 90_000);
    return () => {
      sub.remove();
      clearInterval(timer);
    };
  }, [isHydrated, hasSession, runAutoCheckInIfNeeded, refreshUnreadCount]);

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
  const isAccountBoardsSyncedRef = useRef<boolean>(false);
  isAccountBoardsSyncedRef.current = isAccountBoardsSynced;

  const favoriteBoards = useMemo(() => {
    const base = isAccountBoardsSynced && accountBoards ? accountBoards : pinnedBoards;
    return applyBoardOrder(base, boardOrder);
  }, [accountBoards, boardOrder, isAccountBoardsSynced, pinnedBoards]);
  const favoriteBoardsRef = useRef<BoardEntry[]>(favoriteBoards);
  favoriteBoardsRef.current = favoriteBoards;

  const isBoardPinned = useCallback(
    (fid: string, stid?: string) => {
      const target = { fid, stid };
      return favoriteBoards.some((b) => boardMatches(b, target));
    },
    [favoriteBoards]
  );

  const togglePinBoard = useCallback(async (board: BoardEntry): Promise<boolean> => {
    const targetKey = getBoardKey(board);
    const activeSession = sessionRef.current;
    const curAccountBoards = accountBoardsRef.current;
    const curBoardOrder = boardOrderRef.current;
    const epoch = sessionEpochRef.current;

    if (activeSession && curAccountBoards !== null) {
      const prevAccount = curAccountBoards;
      const prevOrder = curBoardOrder;
      const exists = prevAccount.some((b) => boardMatches(b, board));
      const nextAccount = exists
        ? prevAccount.filter((b) => !boardMatches(b, board))
        : [board, ...prevAccount];
      const nextOrder = exists
        ? prevOrder.filter((k) => k !== targetKey)
        : [targetKey, ...prevOrder.filter((k) => k !== targetKey)];

      accountBoardsRef.current = nextAccount;
      boardOrderRef.current = nextOrder;
      setAccountBoards(nextAccount);
      setBoardOrder(nextOrder);
      try {
        if (exists) {
          await ngaApi.removeFavoriteBoard(activeSession, board);
        } else {
          await ngaApi.addFavoriteBoard(activeSession, board);
        }
        if (epoch === sessionEpochRef.current) {
          await ngaStorage.saveBoardOrder(nextOrder);
        }
        return !exists;
      } catch (err) {
        // Guard rollback against account switch / logout during the in-flight request
        if (epoch === sessionEpochRef.current) {
          accountBoardsRef.current = prevAccount;
          boardOrderRef.current = prevOrder;
          setAccountBoards(prevAccount);
          setBoardOrder(prevOrder);
        }
        throw err;
      }
    }

    const curPinned = pinnedBoardsRef.current;
    const exists = curPinned.some((b) => boardMatches(b, board));
    const next = exists
      ? curPinned.filter((b) => !boardMatches(b, board))
      : [board, ...curPinned];
    const nextOrder = exists
      ? curBoardOrder.filter((k) => k !== targetKey)
      : [targetKey, ...curBoardOrder.filter((k) => k !== targetKey)];
    pinnedBoardsRef.current = next;
    boardOrderRef.current = nextOrder;
    setPinnedBoards(next);
    setBoardOrder(nextOrder);
    await Promise.all([
      ngaStorage.savePinnedBoards(next),
      ngaStorage.saveBoardOrder(nextOrder),
    ]);
    return !exists;
  }, []);

  const removeFavoriteBoard = useCallback(
    async (board: BoardEntry) => {
      const exists = favoriteBoardsRef.current.some((b) => boardMatches(b, board));
      if (!exists) return;
      await togglePinBoard(board);
    },
    [togglePinBoard]
  );

  const moveFavoriteBoard = useCallback(
    async (board: BoardEntry, direction: 'left' | 'right' | 'top') => {
      const current = [...favoriteBoardsRef.current];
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
      boardOrderRef.current = nextOrder;
      setBoardOrder(nextOrder);
      if (isAccountBoardsSyncedRef.current) {
        accountBoardsRef.current = current;
        setAccountBoards(current);
        await ngaStorage.saveBoardOrder(nextOrder);
      } else {
        pinnedBoardsRef.current = current;
        setPinnedBoards(current);
        await Promise.all([
          ngaStorage.savePinnedBoards(current),
          ngaStorage.saveBoardOrder(nextOrder),
        ]);
      }
    },
    []
  );

  const setThemePref = useCallback(async (pref: ThemePreference) => {
    setThemePrefState(pref);
    await ngaStorage.saveThemePref(pref);
  }, []);

  const setBackgroundPref = useCallback(async (pref: BackgroundPreference) => {
    setBackgroundPrefState(pref);
    await ngaStorage.saveBackgroundPref(pref);
  }, []);

  const setCardOpacity = useCallback((opacity: number): Promise<void> => {
    const safe = clampCardOpacity(opacity);
    setCardOpacityState(safe);
    pendingCardOpacityRef.current = safe;

    return new Promise<void>((resolve) => {
      cardOpacityResolversRef.current.push(resolve);
      if (cardOpacityTimerRef.current) {
        clearTimeout(cardOpacityTimerRef.current);
      }
      cardOpacityTimerRef.current = setTimeout(() => {
        cardOpacityTimerRef.current = null;
        const target = pendingCardOpacityRef.current;
        pendingCardOpacityRef.current = null;
        const resolvers = cardOpacityResolversRef.current.splice(0);
        if (target === null) {
          resolvers.forEach((r) => r());
          return;
        }
        cardOpacityPersistChainRef.current = cardOpacityPersistChainRef.current
          .then(() => ngaStorage.saveCardOpacity(target))
          .catch(() => undefined)
          .finally(() => {
            resolvers.forEach((r) => r());
          });
      }, SLIDER_PERSIST_DEBOUNCE_MS);
    });
  }, []);

  const setFontScale = useCallback(async (scale: number) => {
    const safe = clampFontScale(scale);
    setFontScaleState(safe);
    await ngaStorage.saveFontScale(safe);
  }, []);

  const setAppBrightness = useCallback((brightness: number | null): Promise<void> => {
    const seq = ++brightnessSeqRef.current;

    if (brightness === null) {
      appBrightnessRef.current = null;
      setAppBrightnessState(null);

      // Cancel any pending debounced brightness disk write so "follow system" is never overwritten
      if (brightnessTimerRef.current) {
        clearTimeout(brightnessTimerRef.current);
        brightnessTimerRef.current = null;
      }
      pendingBrightnessRef.current = null;
      const staleResolvers = brightnessResolversRef.current.splice(0);

      nativeBrightnessChainRef.current = nativeBrightnessChainRef.current
        .then(async () => {
          if (seq !== brightnessSeqRef.current) return;
          await restoreSystemBrightness();
        })
        .catch(() => undefined);

      const persistPromise = (brightnessPersistChainRef.current = brightnessPersistChainRef.current
        .then(async () => {
          if (seq !== brightnessSeqRef.current) return;
          await ngaStorage.saveAppBrightness(null);
        })
        .catch(() => undefined)
        .finally(() => {
          staleResolvers.forEach((r) => r());
        }));

      return Promise.all([nativeBrightnessChainRef.current, persistPromise]).then(() => undefined);
    }

    const safe = clampAppBrightness(brightness);
    appBrightnessRef.current = safe;
    setAppBrightnessState(safe);

    // Apply live preview immediately on a serialized native chain guarded by brightnessSeqRef
    nativeBrightnessChainRef.current = nativeBrightnessChainRef.current
      .then(async () => {
        if (seq !== brightnessSeqRef.current) return;
        await setNativeAppBrightness(safe);
      })
      .catch(() => undefined);

    // Debounce disk write by 200ms on a serialized persistence chain guarded by brightnessSeqRef
    pendingBrightnessRef.current = { seq, value: safe };
    return new Promise<void>((resolve) => {
      brightnessResolversRef.current.push(resolve);
      if (brightnessTimerRef.current) {
        clearTimeout(brightnessTimerRef.current);
      }
      brightnessTimerRef.current = setTimeout(() => {
        brightnessTimerRef.current = null;
        const pending = pendingBrightnessRef.current;
        pendingBrightnessRef.current = null;
        const resolvers = brightnessResolversRef.current.splice(0);
        if (!pending || pending.seq !== brightnessSeqRef.current) {
          resolvers.forEach((r) => r());
          return;
        }
        brightnessPersistChainRef.current = brightnessPersistChainRef.current
          .then(async () => {
            if (pending.seq !== brightnessSeqRef.current) return;
            await ngaStorage.saveAppBrightness(pending.value);
          })
          .catch(() => undefined)
          .finally(() => {
            resolvers.forEach((r) => r());
          });
      }, SLIDER_PERSIST_DEBOUNCE_MS);
    });
  }, []);

  const setPrevPageLanding = useCallback(async (pref: PrevPageLanding) => {
    const safe: PrevPageLanding = pref === 'top' ? 'top' : 'bottom';
    setPrevPageLandingState(safe);
    await ngaStorage.savePrevPageLanding(safe);
  }, []);

  // Re-apply per-app brightness whenever user returns to the app from background
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      const seq = brightnessSeqRef.current;
      const current = appBrightnessRef.current;
      nativeBrightnessChainRef.current = nativeBrightnessChainRef.current
        .then(async () => {
          if (seq !== brightnessSeqRef.current) return;
          if (current !== null) {
            await setNativeAppBrightness(current);
          } else {
            await restoreSystemBrightness();
          }
        })
        .catch(() => undefined);
    });
    return () => sub.remove();
  }, []);

  const markNotificationsRead = useCallback(async (ts?: number) => {
    const val = ts ?? Math.floor(Date.now() / 1000);
    notiReadTsRef.current = val;
    setNotiReadTs(val);
    setUnreadNotiCount((prev) => (prev === 0 ? prev : 0));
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
