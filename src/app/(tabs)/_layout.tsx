import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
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

const DOCK_ROW_PAD = 6;

function LiquidGlassTabBar({
  state,
  descriptors,
  navigateToTab,
  insets: tabInsets,
}: CustomTabBarProps) {
  const { palette } = useApp();
  const safeInsets = useSafeAreaInsets();
  const bottomOffset = Math.max(8, Math.max(tabInsets.bottom, safeInsets.bottom) + 4);
  const [rowWidth, setRowWidth] = useState(0);

  const count = Math.max(1, state.routes.length);
  const innerWidth = Math.max(0, rowWidth - DOCK_ROW_PAD * 2);
  const itemWidth = innerWidth / count;

  // Smooth spring-animated Liquid Glass active pill indicator
  const pillX = useRef(new Animated.Value(0)).current;
  const pillReadyRef = useRef(false);
  const scaleAnimsRef = useRef<Animated.Value[]>(
    Array.from({ length: 6 }, (_, i) => new Animated.Value(i === state.index ? 1.08 : 1))
  );

  useEffect(() => {
    if (itemWidth <= 0) return;
    const targetX = state.index * itemWidth;
    if (!pillReadyRef.current) {
      pillReadyRef.current = true;
      pillX.setValue(targetX);
    } else {
      Animated.spring(pillX, {
        toValue: targetX,
        stiffness: 280,
        damping: 25,
        mass: 0.72,
        useNativeDriver: true,
      }).start();
    }

    scaleAnimsRef.current.forEach((anim, idx) => {
      Animated.spring(anim, {
        toValue: idx === state.index ? 1.08 : 1,
        stiffness: 320,
        damping: 20,
        useNativeDriver: true,
      }).start();
    });
  }, [state.index, itemWidth, pillX]);

  return (
    <View style={[styles.dockBarSlot, { paddingBottom: bottomOffset }]}>
      <GlassSurface
        variant="dock"
        borderRadius={28}
        style={styles.dockSurface}
        contentStyle={styles.dockRowHost}
      >
        <View
          style={styles.dockRow}
          onLayout={(e) => {
            const w = e.nativeEvent.layout.width;
            if (w > 0 && Math.abs(w - rowWidth) > 1) {
              setRowWidth(w);
            }
          }}
        >
          {/* Sliding Liquid Glass Active Pill */}
          {itemWidth > 0 ? (
            <Animated.View
              pointerEvents="none"
              style={[
                styles.slidingPill,
                {
                  width: itemWidth,
                  backgroundColor: palette.dockActivePill,
                  borderColor: palette.isDark
                    ? 'rgba(255, 255, 255, 0.18)'
                    : 'rgba(255, 255, 255, 0.78)',
                  transform: [{ translateX: pillX }],
                },
              ]}
            />
          ) : null}

          {state.routes.map((route, index) => {
            const focused = state.index === index;
            const { options } = descriptors[route.key];
            const meta = TAB_ICONS[route.name] || {
              active: 'ellipse',
              inactive: 'ellipse-outline',
              label: options.title || route.name,
            };
            const scaleAnim = scaleAnimsRef.current[index] || scaleAnimsRef.current[0];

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
                  { opacity: pressed ? 0.78 : 1 },
                ]}
              >
                <Animated.View
                  style={[styles.dockItemInner, { transform: [{ scale: scaleAnim }] }]}
                >
                  <Ionicons
                    name={focused ? meta.active : meta.inactive}
                    size={21}
                    color={focused ? palette.accent : palette.textSecondary}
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
                </Animated.View>
              </Pressable>
            );
          })}
        </View>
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
          animation: 'shift',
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
  // Dedicated non-overlapping bottom dock container below tab scenes
  dockBarSlot: {
    paddingHorizontal: 12,
    paddingTop: 6,
    backgroundColor: 'transparent',
  },
  dockSurface: {
    width: '100%',
  },
  dockRowHost: {
    width: '100%',
  },
  dockRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: DOCK_ROW_PAD,
    paddingVertical: 5,
    position: 'relative',
  },
  slidingPill: {
    position: 'absolute',
    top: 5,
    bottom: 5,
    left: DOCK_ROW_PAD,
    borderRadius: 23,
    borderWidth: StyleSheet.hairlineWidth,
  },
  dockItem: {
    flex: 1,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  },
  dockItemInner: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  dockLabel: {
    fontSize: 10.5,
    letterSpacing: 0.1,
  },
});
