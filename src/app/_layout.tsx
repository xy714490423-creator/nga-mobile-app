import { Ionicons } from '@expo/vector-icons';
import { Stack, useRouter } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Pressable, StyleSheet, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';

import { CatgirlBackdrop } from '@/components/CatgirlBackdrop';
import { NgaDialogHost } from '@/components/NgaDialogHost';
import { getTextOutlineStyle } from '@/constants/ngaTheme';
import { ANDROID_SAFE_TEXT_PROPS } from '@/constants/textSafety';
import { AppProvider, useApp } from '@/context/AppContext';
import {
  markAndCheckDuplicateNgaRoute,
  resolveIncomingNgaTarget,
} from '@/services/deepLinkState';
import type { NgaShareTarget } from '@/services/ngaJson';
import {
  clearPendingIncomingShareNative,
  consumeIncomingShareNative,
  getClipboardTextNative,
  getLastSelfCopiedText,
  subscribeIncomingShare,
} from '../../modules/nga-native-tools';

SplashScreen.preventAutoHideAsync().catch(() => undefined);

interface ClipboardBannerPrompt {
  rawKey: string;
  label: string;
  route: string;
}

function formatNgaBannerLabel(target: NgaShareTarget): string {
  if (target.kind === 'thread') return `检测到分享的 NGA 帖子 (#${target.tid})`;
  return `检测到分享的 NGA 版面 (fid=${target.fid})`;
}

function RootNavigator() {
  const { palette, isDark, isHydrated } = useApp();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [clipPrompt, setClipPrompt] = useState<ClipboardBannerPrompt | null>(null);
  const dismissedClipboardSetRef = useRef<Set<string>>(new Set());
  const mountedRef = useRef(true);
  const prevAppStateRef = useRef(AppState.currentState);
  const clipCheckingRef = useRef(false);
  const lastClipboardCheckAtRef = useRef(0);
  const lastInspectedClipRef = useRef('');

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const rememberDismissedClip = useCallback((...keys: string[]) => {
    const set = dismissedClipboardSetRef.current;
    if (set.size > 100) {
      set.clear();
    }
    for (const k of keys) {
      if (k) set.add(k);
    }
  }, []);

  const openInternalRoute = useCallback(
    (route: string) => {
      if (markAndCheckDuplicateNgaRoute(route)) return;
      router.push(route as any);
    },
    [router]
  );

  const handleIncomingShareText = useCallback(
    (payload: string) => {
      const resolved = resolveIncomingNgaTarget(payload);
      if (resolved) {
        rememberDismissedClip(payload.trim(), resolved.route);
        setClipPrompt(null);
        openInternalRoute(resolved.route);
      }
    },
    [openInternalRoute, rememberDismissedClip]
  );

  const inspectClipboardForShareLink = useCallback(async (force = false) => {
    if (!mountedRef.current || clipCheckingRef.current) return;
    const now = Date.now();
    if (!force && now - lastClipboardCheckAtRef.current < 4000) return;

    clipCheckingRef.current = true;
    lastClipboardCheckAtRef.current = now;
    try {
      const clip = (await getClipboardTextNative()).trim();
      if (!mountedRef.current) return;
      if (!clip || clip.length < 10) return;
      if (clip === getLastSelfCopiedText()) return;
      if (clip === lastInspectedClipRef.current) return;
      lastInspectedClipRef.current = clip;

      if (dismissedClipboardSetRef.current.has(clip)) return;

      const resolved = resolveIncomingNgaTarget(clip);
      if (!resolved) return;
      if (dismissedClipboardSetRef.current.has(resolved.route)) return;

      setClipPrompt((prev) => {
        if (prev && (prev.rawKey === clip || prev.route === resolved.route)) {
          return prev;
        }
        return {
          rawKey: clip,
          label: formatNgaBannerLabel(resolved.target),
          route: resolved.route,
        };
      });
    } finally {
      clipCheckingRef.current = false;
    }
  }, []);

  useEffect(() => {
    if (isHydrated) {
      SplashScreen.hideAsync().catch(() => undefined);
    }
  }, [isHydrated]);

  useEffect(() => {
    if (!isHydrated) return;

    let mounted = true;
    consumeIncomingShareNative()
      .then((initial) => {
        if (!mounted) return;
        if (initial) {
          handleIncomingShareText(initial);
          return;
        }
        return inspectClipboardForShareLink(true);
      })
      .catch(() => undefined);

    const unsubShare = subscribeIncomingShare((payload) => {
      if (!mounted || !payload) return;
      handleIncomingShareText(payload);
      clearPendingIncomingShareNative().catch(() => undefined);
    });

    const appStateSub = AppState.addEventListener('change', (nextState) => {
      const prevState = prevAppStateRef.current;
      prevAppStateRef.current = nextState;
      if (nextState === 'active' && mounted) {
        const cameFromBackground = prevState === 'background';
        consumeIncomingShareNative()
          .then((pending) => {
            if (!mounted) return;
            if (pending) {
              handleIncomingShareText(pending);
              return;
            }
            // Only read clipboard when genuinely returning from another app in background,
            // avoiding repeated OS clipboard privacy toasts on inactive->active transitions.
            if (cameFromBackground) {
              return inspectClipboardForShareLink(false);
            }
          })
          .catch(() => undefined);
      }
    });

    return () => {
      mounted = false;
      unsubShare();
      appStateSub.remove();
    };
  }, [handleIncomingShareText, inspectClipboardForShareLink, isHydrated]);

  return (
    <View style={{ flex: 1 }}>
      <CatgirlBackdrop />
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          animation: 'slide_from_right',
          headerStyle: { backgroundColor: palette.surface },
          headerTintColor: palette.text,
          headerTitleStyle: { fontWeight: '800', ...getTextOutlineStyle(palette, 'subtle') },
          contentStyle: { backgroundColor: 'transparent' },
          headerShadowVisible: false,
        }}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="board/[fid]" options={{ title: '版面主题' }} />
        <Stack.Screen name="thread/[tid]" options={{ title: '帖子详情' }} />
        <Stack.Screen name="pm/[mid]" options={{ title: '私信对话' }} />
        <Stack.Screen name="user/[uid]" options={{ title: '用户详情' }} />
        <Stack.Screen name="login" options={{ title: '登录 NGA 账号' }} />
        <Stack.Screen name="compose" options={{ title: '发表内容' }} />
        <Stack.Screen name="ai-settings" options={{ title: 'AI 助手设置' }} />
      </Stack>

      {clipPrompt ? (
        <View style={[styles.clipBannerHost, { top: Math.max(12, insets.top + 8) }]}>
          <View
            style={[
              styles.clipBannerCard,
              {
                backgroundColor: palette.glassStrongBg,
                borderColor: palette.accent,
              },
            ]}
          >
            <Ionicons name="link-outline" size={18} color={palette.accent} />
            <Text
              {...ANDROID_SAFE_TEXT_PROPS}
              numberOfLines={1}
              style={[styles.clipBannerText, { color: palette.text }]}
            >
              {clipPrompt.label}
            </Text>
            <Pressable
              onPress={() => {
                rememberDismissedClip(clipPrompt.rawKey, clipPrompt.route);
                const targetRoute = clipPrompt.route;
                setClipPrompt(null);
                openInternalRoute(targetRoute);
              }}
              style={[styles.clipOpenBtn, { backgroundColor: palette.accent }]}
            >
              <Text {...ANDROID_SAFE_TEXT_PROPS} style={styles.clipOpenText}>
                立即打开
              </Text>
            </Pressable>
            <Pressable
              onPress={() => {
                rememberDismissedClip(clipPrompt.rawKey, clipPrompt.route);
                setClipPrompt(null);
              }}
              hitSlop={10}
              style={styles.clipDismissBtn}
            >
              <Ionicons name="close" size={18} color={palette.textMuted} />
            </Pressable>
          </View>
        </View>
      ) : null}

      <NgaDialogHost />
    </View>
  );
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <AppProvider>
          <RootNavigator />
        </AppProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  clipBannerHost: {
    position: 'absolute',
    left: 12,
    right: 12,
    zIndex: 95,
  },
  clipBannerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 13,
    paddingVertical: 10,
    borderRadius: 18,
    borderWidth: 1,
    elevation: 6,
  },
  clipBannerText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '700',
  },
  clipOpenBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 14,
  },
  clipOpenText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '700',
  },
  clipDismissBtn: {
    padding: 3,
  },
});
