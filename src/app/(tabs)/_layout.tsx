import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CatgirlBackdrop } from '@/components/CatgirlBackdrop';
import { GlassSurface } from '@/components/GlassSurface';
import { getTextOutlineStyle } from '@/constants/ngaTheme';
import { useApp } from '@/context/AppContext';

type CustomTabBarProps = Parameters<NonNullable<React.ComponentProps<typeof Tabs>['tabBar']>>[0];

const TAB_ICONS: Record<
  string,
  { active: keyof typeof Ionicons.glyphMap; inactive: keyof typeof Ionicons.glyphMap; label: string }
> = {
  index: { active: 'compass', inactive: 'compass-outline', label: '论坛' },
  favorites: { active: 'star', inactive: 'star-outline', label: '收藏' },
  history: { active: 'time', inactive: 'time-outline', label: '历史' },
  messages: { active: 'chatbubbles', inactive: 'chatbubbles-outline', label: '消息' },
  profile: { active: 'person-circle', inactive: 'person-circle-outline', label: '我的' },
};

function LiquidGlassTabBar({ state, descriptors, navigateToTab, insets: tabInsets }: CustomTabBarProps) {
  const { palette } = useApp();
  const safeInsets = useSafeAreaInsets();
  const bottomOffset = Math.max(10, Math.max(tabInsets.bottom, safeInsets.bottom) + 6);

  return (
    <View
      pointerEvents="box-none"
      style={[styles.dockWrap, { bottom: bottomOffset }]}
    >
      <GlassSurface
        variant="dock"
        borderRadius={30}
        style={styles.dockSurface}
        contentStyle={styles.dockRow}
      >
        {state.routes.map((route, index) => {
          const focused = state.index === index;
          const { options } = descriptors[route.key];
          const meta = TAB_ICONS[route.name] || {
            active: 'ellipse',
            inactive: 'ellipse-outline',
            label: options.title || route.name,
          };

          const onPress = () => {
            if (!focused) {
              navigateToTab(route.key);
            }
          };

          return (
            <Pressable
              key={route.key}
              accessibilityRole="button"
              accessibilityState={focused ? { selected: true } : {}}
              onPress={onPress}
              style={({ pressed }) => [
                styles.dockItem,
                focused && [
                  styles.dockItemActive,
                  {
                    backgroundColor: palette.dockActivePill,
                    borderColor: palette.isDark
                      ? 'rgba(255, 255, 255, 0.14)'
                      : 'rgba(255, 255, 255, 0.72)',
                  },
                ],
                { opacity: pressed ? 0.78 : 1 },
              ]}
            >
              <Ionicons
                name={focused ? meta.active : meta.inactive}
                size={21}
                color={focused ? palette.accent : palette.textMuted}
              />
              <Text
                style={[
                  styles.dockLabel,
                  getTextOutlineStyle(palette, 'subtle'),
                  {
                    color: focused ? palette.accent : palette.textSecondary,
                    fontWeight: focused ? '800' : '700',
                  },
                ]}
                numberOfLines={1}
              >
                {meta.label}
              </Text>
            </Pressable>
          );
        })}
      </GlassSurface>
    </View>
  );
}

export default function TabsLayout() {
  const { palette } = useApp();

  return (
    <View style={{ flex: 1 }}>
      <CatgirlBackdrop />
      <Tabs
        tabBar={(props) => <LiquidGlassTabBar {...props} />}
        screenOptions={{
          sceneStyle: { backgroundColor: 'transparent' },
          headerStyle: {
            backgroundColor: palette.surface,
          },
          headerTintColor: palette.text,
          headerTitleStyle: {
            fontWeight: '800',
            fontSize: 18,
            letterSpacing: 0.1,
            ...getTextOutlineStyle(palette, 'subtle'),
          },
          headerShadowVisible: false,
        }}
      >
      <Tabs.Screen
        name="index"
        options={{
          title: '论坛',
          headerShown: false,
        }}
      />
      <Tabs.Screen
        name="favorites"
        options={{
          title: '收藏',
          headerTitle: '我的收藏夹',
        }}
      />
      <Tabs.Screen
        name="history"
        options={{
          title: '历史',
          headerTitle: '历史浏览',
        }}
      />
      <Tabs.Screen
        name="messages"
        options={{
          title: '消息',
          headerTitle: '回复与互动',
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: '我的',
          headerTitle: '账号与设置',
        }}
      />
      </Tabs>
    </View>
  );
}

const styles = StyleSheet.create({
  dockWrap: {
    position: 'absolute',
    left: 14,
    right: 14,
    zIndex: 30,
  },
  dockSurface: {
    width: '100%',
  },
  dockRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 6,
    paddingVertical: 5,
    gap: 2,
  },
  dockItem: {
    flex: 1,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'transparent',
  },
  dockItemActive: {
    borderWidth: StyleSheet.hairlineWidth,
  },
  dockLabel: {
    fontSize: 10.5,
    letterSpacing: 0.1,
  },
});
