import React from 'react';
import { Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { getCardShadow } from '@/constants/ngaTheme';
import { useApp } from '@/context/AppContext';

interface GlassSurfaceProps {
  children: React.ReactNode;
  variant?: 'card' | 'floating' | 'dock' | 'pill';
  borderRadius?: number;
  style?: StyleProp<ViewStyle>;
  contentStyle?: StyleProp<ViewStyle>;
  showSheen?: boolean;
}

export function GlassSurface({
  children,
  variant = 'floating',
  borderRadius = 22,
  style,
  contentStyle,
  showSheen = true,
}: GlassSurfaceProps) {
  const { palette } = useApp();

  const bg =
    variant === 'dock'
      ? palette.glassDockBg
      : variant === 'floating'
        ? palette.glassStrongBg
        : variant === 'pill'
          ? palette.glassBg
          : palette.card;

  const borderColor =
    variant === 'card' ? palette.border : palette.isDark ? palette.glassBorder : palette.glassRim;

  const shadowLevel = variant === 'dock' || variant === 'floating' ? 'glass' : 'sm';
  const rawShadow = getCardShadow(palette, shadowLevel);
  const outerShadow =
    Platform.OS === 'android' && variant === 'floating'
      ? { ...rawShadow, elevation: 0 }
      : rawShadow;

  return (
    <View
      style={[
        styles.outer,
        outerShadow,
        {
          borderRadius,
          backgroundColor: bg,
          borderColor,
        },
        style,
      ]}
    >
      {showSheen ? (
        <>
          <View
            pointerEvents="none"
            style={[
              styles.sheen,
              {
                backgroundColor: palette.glassSheen,
                borderTopLeftRadius: borderRadius,
                borderTopRightRadius: borderRadius,
              },
            ]}
          />
          <View
            pointerEvents="none"
            style={[
              styles.topSpecular,
              {
                backgroundColor: palette.glassTopHighlight,
                left: Math.min(20, Math.round(borderRadius * 0.65)),
                right: Math.min(20, Math.round(borderRadius * 0.65)),
              },
            ]}
          />
        </>
      ) : null}
      <View style={[styles.content, contentStyle]}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  outer: {
    borderWidth: 1,
    overflow: 'hidden',
    position: 'relative',
  },
  sheen: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: '44%',
  },
  topSpecular: {
    position: 'absolute',
    top: 0,
    height: 1,
  },
  content: {
    position: 'relative',
  },
});
