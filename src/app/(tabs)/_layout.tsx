import { Ionicons } from '@expo/vector-icons';
import { BlurTargetView, BlurView } from 'expo-blur';
import { Tabs } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Keyboard, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CatgirlBackdrop } from '@/components/CatgirlBackdrop';
import { getCardShadow, getTextOutlineStyle } from '@/constants/ngaTheme';
import { ANDROID_SAFE_TEXT_PROPS } from '@/constants/textSafety';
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
  navigateToTabRef,
  insets: tabInsets,
  blurTargetRef,
}: CustomTabBarProps & {
  blurTargetRef: React.RefObject<React.ComponentRef<typeof View> | null>;
  navigateToTabRef: React.RefObject<CustomTabBarProps['navigateToTab'] | null>;
}) {
  const { palette, isDark, unreadNotiCount } = useApp();
  const safeInsets = useSafeAreaInsets();
  const bottomOffset = Math.max(10, Math.max(tabInsets.bottom, safeInsets.bottom) + 6);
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
        damping: 24,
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

  const badgeLabel = unreadNotiCount > 99 ? '99+' : String(unreadNotiCount);

  return (
    <View pointerEvents="box-none" style={[styles.dockFloatingWrap, { bottom: bottomOffset }]}>
      <View
        style={[
          styles.dockGlassShell,
          getCardShadow(palette, 'glass'),
          {
            borderColor: palette.isDark ? palette.glassBorder : palette.glassRim,
          },
        ]}
      >
        {/* Real Hardware Gaussian Blur behind floating dock */}
        <BlurView
          blurTarget={blurTargetRef}
          blurMethod="dimezisBlurView"
          intensity={isDark ? 50 : 62}
          blurReductionFactor={4}
          tint={isDark ? 'dark' : 'light'}
          style={[styles.blurFill, { borderRadius: 30 }]}
        />

        {/* Subtle frosted tint + Liquid Glass top specular sheen */}
        <View
          pointerEvents="none"
          style={[
            styles.blurTint,
            {
              backgroundColor: isDark
                ? 'rgba(24, 21, 30, 0.42)'
                : 'rgba(244, 240, 234, 0.46)',
            },
          ]}
        />
        <View
          pointerEvents="none"
          style={[styles.dockSheen, { backgroundColor: palette.glassSheen }]}
        />
        <View
          pointerEvents="none"
          style={[styles.dockTopSpecular, { backgroundColor: palette.glassTopHighlight }]}
        />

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
                    ? 'rgba(255, 255, 255, 0.20)'
                    : 'rgba(255, 255, 255, 0.80)',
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
            const showUnreadBadge = route.name === 'messages' && unreadNotiCount > 0;

            const onPress = () => {
              if (!focused) {
                const navFn = navigateToTabRef.current ?? navigateToTab;
                navFn(route.key);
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
                  <View style={styles.iconWrap}>
                    <Ionicons
                      name={focused ? meta.active : meta.inactive}
                      size={21}
                      color={focused ? palette.accent : palette.textSecondary}
                    />
                    {showUnreadBadge ? (
                      <View style={styles.unreadBadge}>
                        <Text style={styles.unreadBadgeText} numberOfLines={1}>
                          {badgeLabel}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                  <Text
                    {...ANDROID_SAFE_TEXT_PROPS}
                    style={[
                      styles.dockLabel,
                      {
                        color: focused ? palette.accent : palette.textSecondary,
                        fontWeight: focused ? '700' : '500',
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
      </View>
    </View>
  );
}

function TabBarBridge({
  barProps,
  onSync,
  navigateToTabRef,
}: {
  barProps: CustomTabBarProps;
  onSync: (p: CustomTabBarProps, sig: string) => void;
  navigateToTabRef: React.RefObject<CustomTabBarProps['navigateToTab'] | null>;
}) {
  const latestPropsRef = useRef(barProps);
  latestPropsRef.current = barProps;

  const routeKeysSig = barProps.state.routes.map((r) => r.key).join('|');
  const routeNamesSig = barProps.state.routes.map((r) => r.name).join('|');
  const titlesSig = barProps.state.routes
    .map((r) => String(barProps.descriptors[r.key]?.options?.title ?? ''))
    .join('|');
  const syncSig = `${barProps.state.index}#${routeKeysSig}#${routeNamesSig}#${titlesSig}#${barProps.insets.bottom}`;

  useEffect(() => {
    navigateToTabRef.current = latestPropsRef.current.navigateToTab;
  });

  useEffect(() => {
    onSync(latestPropsRef.current, syncSig);
  }, [syncSig, onSync]);

  return null;
}

export default function TabsLayout() {
  const { palette } = useApp();
  const blurTargetRef = useRef<React.ComponentRef<typeof View> | null>(null);
  const navigateToTabRef = useRef<CustomTabBarProps['navigateToTab'] | null>(null);
  const lastBarSigRef = useRef<string>('');
  const [barProps, setBarProps] = useState<CustomTabBarProps | null>(null);
  const [keyboardVisible, setKeyboardVisible] = useState(false);

  const handleSyncBarProps = useCallback((nextProps: CustomTabBarProps, sig: string) => {
    if (lastBarSigRef.current === sig) return;
    lastBarSigRef.current = sig;
    setBarProps(nextProps);
  }, []);

  const renderTabBar = useCallback(
    (props: CustomTabBarProps) => (
      <TabBarBridge
        barProps={props}
        onSync={handleSyncBarProps}
        navigateToTabRef={navigateToTabRef}
      />
    ),
    [handleSyncBarProps]
  );

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const showSub = Keyboard.addListener('keyboardDidShow', () => {
      setKeyboardVisible(true);
    });
    const hideSub = Keyboard.addListener('keyboardDidHide', () => {
      setKeyboardVisible(false);
    });
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  return (
    <View style={{ flex: 1 }}>
      {/* BlurTargetView strictly wraps only the background + tab scenes (never BlurView itself) */}
      <BlurTargetView ref={blurTargetRef} style={{ flex: 1 }}>
        <CatgirlBackdrop />
        <Tabs
          tabBar={renderTabBar}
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
              headerTitle: '回复与私信',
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
      </BlurTargetView>

      {/* Sibling Floating Gaussian-Blur Liquid Glass Dock */}
      {barProps && !keyboardVisible ? (
        <LiquidGlassTabBar
          {...barProps}
          blurTargetRef={blurTargetRef}
          navigateToTabRef={navigateToTabRef}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  dockFloatingWrap: {
    position: 'absolute',
    left: 14,
    right: 14,
    zIndex: 30,
  },
  dockGlassShell: {
    width: '100%',
    borderRadius: 30,
    borderWidth: 1,
    overflow: 'hidden',
    position: 'relative',
  },
  blurFill: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  blurTint: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  dockSheen: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: '44%',
  },
  dockTopSpecular: {
    position: 'absolute',
    top: 0,
    left: 20,
    right: 20,
    height: 1,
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
    borderRadius: 24,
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
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  iconWrap: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
    width: 30,
    height: 24,
  },
  unreadBadge: {
    position: 'absolute',
    top: -5,
    right: -10,
    minWidth: 17,
    height: 17,
    paddingHorizontal: 4,
    borderRadius: 8.5,
    backgroundColor: '#F03E2F',
    borderWidth: 1.4,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  unreadBadgeText: {
    color: '#FFFFFF',
    fontSize: 9.5,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
    lineHeight: 11,
  },
  dockLabel: {
    width: '100%',
    textAlign: 'center',
    fontSize: 10.5,
    letterSpacing: 0.1,
  },
});
