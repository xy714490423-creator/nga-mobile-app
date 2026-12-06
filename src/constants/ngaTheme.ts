import type { TextStyle } from 'react-native';

export interface NgaPalette {
  isDark: boolean;
  background: string;
  wallpaperOverlay: string;
  surface: string;
  surfaceAlt: string;
  card: string;
  glassBg: string;
  glassStrongBg: string;
  glassDockBg: string;
  glassBorder: string;
  glassRim: string;
  glassSheen: string;
  glassTopHighlight: string;
  glassKeyBg: string;
  glassKeyPressed: string;
  dockActivePill: string;
  railBg: string;
  railActiveBg: string;
  iconTileBg: string;
  quoteBg: string;
  border: string;
  divider: string;
  text: string;
  textSecondary: string;
  textMuted: string;
  textOutline: string;
  accent: string;
  accentSoft: string;
  accentText: string;
  gold: string;
  goldSoft: string;
  badgeTop: string;
  badgeTopSoft: string;
  badgeDigest: string;
  badgeDigestSoft: string;
  badgeOp: string;
  danger: string;
  dangerSoft: string;
  success: string;
  successSoft: string;
  link: string;
  tabBg: string;
  shadowColor: string;
}

export const NGA_LIGHT: NgaPalette = {
  isDark: false,
  background: 'transparent',
  // Gentle low-glare dimming veil over full-screen catgirl wallpaper (keeps catgirl crisp while softening brightness)
  wallpaperOverlay: 'rgba(26, 21, 30, 0.14)',
  surface: 'rgba(232, 226, 218, 0.72)',
  surfaceAlt: 'rgba(208, 200, 190, 0.56)',
  // Higher translucency + slightly dimmer luminance than bright white/cream
  card: 'rgba(235, 229, 222, 0.58)',
  glassBg: 'rgba(232, 226, 220, 0.52)',
  glassStrongBg: 'rgba(236, 231, 225, 0.70)',
  glassDockBg: 'rgba(232, 226, 220, 0.66)',
  glassBorder: 'rgba(255, 255, 255, 0.68)',
  glassRim: 'rgba(255, 255, 255, 0.62)',
  glassSheen: 'rgba(255, 255, 255, 0.22)',
  glassTopHighlight: 'rgba(255, 255, 255, 0.82)',
  glassKeyBg: 'rgba(238, 233, 228, 0.56)',
  glassKeyPressed: 'rgba(210, 202, 194, 0.78)',
  dockActivePill: 'rgba(176, 52, 40, 0.16)',
  railBg: 'rgba(220, 213, 206, 0.56)',
  railActiveBg: 'transparent',
  iconTileBg: 'rgba(236, 231, 224, 0.64)',
  quoteBg: 'rgba(212, 204, 194, 0.52)',
  border: 'rgba(255, 255, 255, 0.54)',
  divider: 'rgba(130, 114, 98, 0.28)',
  text: '#16110E',
  textSecondary: '#3E3228',
  textMuted: '#5C4D40',
  textOutline: 'rgba(252, 248, 242, 0.92)',
  accent: '#AC3326',
  accentSoft: 'rgba(172, 51, 38, 0.14)',
  accentText: '#FFFFFF',
  gold: '#9E6614',
  goldSoft: 'rgba(158, 102, 20, 0.16)',
  badgeTop: '#B33225',
  badgeTopSoft: 'rgba(179, 50, 37, 0.15)',
  badgeDigest: '#176B46',
  badgeDigestSoft: 'rgba(23, 107, 70, 0.15)',
  badgeOp: '#734419',
  danger: '#B33225',
  dangerSoft: 'rgba(179, 50, 37, 0.15)',
  success: '#176B46',
  successSoft: 'rgba(23, 107, 70, 0.15)',
  link: '#164E8A',
  tabBg: 'rgba(232, 226, 220, 0.68)',
  shadowColor: '#241B14',
};

export const NGA_DARK: NgaPalette = {
  isDark: true,
  background: 'transparent',
  wallpaperOverlay: 'rgba(10, 9, 15, 0.56)',
  surface: 'rgba(20, 18, 24, 0.72)',
  surfaceAlt: 'rgba(42, 38, 48, 0.54)',
  card: 'rgba(24, 21, 28, 0.56)',
  glassBg: 'rgba(28, 24, 34, 0.50)',
  glassStrongBg: 'rgba(28, 24, 34, 0.72)',
  glassDockBg: 'rgba(22, 19, 28, 0.68)',
  glassBorder: 'rgba(255, 255, 255, 0.22)',
  glassRim: 'rgba(255, 248, 240, 0.18)',
  glassSheen: 'rgba(255, 255, 255, 0.08)',
  glassTopHighlight: 'rgba(255, 255, 255, 0.30)',
  glassKeyBg: 'rgba(42, 37, 50, 0.56)',
  glassKeyPressed: 'rgba(72, 64, 84, 0.80)',
  dockActivePill: 'rgba(226, 101, 82, 0.24)',
  railBg: 'rgba(18, 16, 22, 0.56)',
  railActiveBg: 'transparent',
  iconTileBg: 'rgba(34, 30, 40, 0.62)',
  quoteBg: 'rgba(38, 34, 44, 0.56)',
  border: 'rgba(255, 255, 255, 0.16)',
  divider: 'rgba(255, 248, 240, 0.12)',
  text: '#FAF4EC',
  textSecondary: '#D8CCBE',
  textMuted: '#AFA296',
  textOutline: 'rgba(6, 5, 10, 0.96)',
  accent: '#E26552',
  accentSoft: 'rgba(226, 101, 82, 0.20)',
  accentText: '#FFFFFF',
  gold: '#E4AC4F',
  goldSoft: 'rgba(228, 172, 79, 0.20)',
  badgeTop: '#E56754',
  badgeTopSoft: 'rgba(229, 103, 84, 0.20)',
  badgeDigest: '#42B883',
  badgeDigestSoft: 'rgba(66, 184, 131, 0.20)',
  badgeOp: '#D4954E',
  danger: '#E56754',
  dangerSoft: 'rgba(229, 103, 84, 0.20)',
  success: '#42B883',
  successSoft: 'rgba(66, 184, 131, 0.20)',
  link: '#7BB6F4',
  tabBg: 'rgba(22, 19, 28, 0.72)',
  shadowColor: '#000000',
};

export function getNgaPalette(isDark: boolean): NgaPalette {
  return isDark ? NGA_DARK : NGA_LIGHT;
}

export function getTextOutlineStyle(
  palette: NgaPalette,
  strength: 'subtle' | 'normal' | 'strong' = 'normal'
): TextStyle {
  const radius =
    strength === 'strong'
      ? palette.isDark
        ? 4.5
        : 3.6
      : strength === 'subtle'
        ? palette.isDark
          ? 2.2
          : 1.8
        : palette.isDark
          ? 3.2
          : 2.6;
  return {
    textShadowColor: palette.textOutline,
    textShadowOffset: { width: 0, height: 0.5 },
    textShadowRadius: radius,
  };
}

export function getCardShadow(palette: NgaPalette, level: 'sm' | 'md' | 'glass' = 'sm') {
  if (level === 'glass') {
    return {
      elevation: palette.isDark ? 10 : 6,
      shadowColor: palette.shadowColor,
      shadowOpacity: palette.isDark ? 0.45 : 0.14,
      shadowRadius: 16,
      shadowOffset: { width: 0, height: 5 },
    };
  }
  if (palette.isDark) {
    return {
      elevation: level === 'md' ? 4 : 1,
      shadowColor: '#000000',
      shadowOpacity: level === 'md' ? 0.35 : 0.2,
      shadowRadius: level === 'md' ? 10 : 4,
      shadowOffset: { width: 0, height: 2 },
    };
  }
  if (level === 'md') {
    return {
      elevation: 3,
      shadowColor: palette.shadowColor,
      shadowOpacity: 0.08,
      shadowRadius: 8,
      shadowOffset: { width: 0, height: 3 },
    };
  }
  return {
    elevation: 1,
    shadowColor: palette.shadowColor,
    shadowOpacity: 0.05,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 1 },
  };
}
