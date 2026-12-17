import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect } from 'react';
import { View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { CatgirlBackdrop } from '@/components/CatgirlBackdrop';
import { NgaDialogHost } from '@/components/NgaDialogHost';
import { getTextOutlineStyle } from '@/constants/ngaTheme';
import { AppProvider, useApp } from '@/context/AppContext';

SplashScreen.preventAutoHideAsync().catch(() => undefined);

function RootNavigator() {
  const { palette, isDark, isHydrated } = useApp();

  useEffect(() => {
    if (isHydrated) {
      SplashScreen.hideAsync().catch(() => undefined);
    }
  }, [isHydrated]);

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
      </Stack>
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
