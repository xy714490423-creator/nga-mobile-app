export interface NgaPalette {
  isDark: boolean;
  background: string;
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
  background: '#F3EBDC',
  surface: '#FCF8EE',
  surfaceAlt: '#ECE0C6',
  card: 'rgba(255, 253, 248, 0.88)',
  glassBg: 'rgba(255, 252, 245, 0.78)',
  glassStrongBg: 'rgba(255, 253, 248, 0.91)',
  glassDockBg: 'rgba(255, 252, 245, 0.88)',
  glassBorder: 'rgba(255, 255, 255, 0.78)',
  glassRim: 'rgba(216, 198, 166, 0.62)',
  glassSheen: 'rgba(255, 255, 255, 0.36)',
  glassTopHighlight: 'rgba(255, 255, 255, 0.94)',
  glassKeyBg: 'rgba(255, 253, 248, 0.86)',
  glassKeyPressed: 'rgba(234, 221, 194, 0.96)',
  dockActivePill: 'rgba(178, 52, 38, 0.13)',
  railBg: '#EDE1C9',
  railActiveBg: '#F9F3E6',
  iconTileBg: 'rgba(255, 253, 248, 0.82)',
  quoteBg: 'rgba(241, 229, 203, 0.72)',
  border: 'rgba(214, 196, 163, 0.72)',
  divider: 'rgba(216, 200, 170, 0.55)',
  text: '#231A11',
  textSecondary: '#614F3A',
  textMuted: '#8F7D65',
  accent: '#B53527',
  accentSoft: 'rgba(181, 53, 39, 0.12)',
  accentText: '#FFFFFF',
  gold: '#B87A1E',
  goldSoft: 'rgba(184, 122, 30, 0.15)',
  badgeTop: '#C0392B',
  badgeTopSoft: 'rgba(192, 57, 43, 0.13)',
  badgeDigest: '#1C7B52',
  badgeDigestSoft: 'rgba(28, 123, 82, 0.14)',
  badgeOp: '#7A4B1E',
  danger: '#C0392B',
  dangerSoft: 'rgba(192, 57, 43, 0.13)',
  success: '#1C7B52',
  successSoft: 'rgba(28, 123, 82, 0.14)',
  link: '#1D5B9B',
  tabBg: 'rgba(255, 252, 245, 0.90)',
  shadowColor: '#3B2B16',
};

export const NGA_DARK: NgaPalette = {
  isDark: true,
  background: '#0D0C0B',
  surface: '#171412',
  surfaceAlt: '#24201C',
  card: 'rgba(34, 30, 26, 0.86)',
  glassBg: 'rgba(42, 37, 32, 0.76)',
  glassStrongBg: 'rgba(40, 35, 31, 0.90)',
  glassDockBg: 'rgba(32, 28, 25, 0.88)',
  glassBorder: 'rgba(255, 255, 255, 0.15)',
  glassRim: 'rgba(255, 244, 230, 0.12)',
  glassSheen: 'rgba(255, 255, 255, 0.06)',
  glassTopHighlight: 'rgba(255, 255, 255, 0.24)',
  glassKeyBg: 'rgba(62, 55, 49, 0.74)',
  glassKeyPressed: 'rgba(92, 82, 72, 0.92)',
  dockActivePill: 'rgba(224, 98, 79, 0.22)',
  railBg: '#12100E',
  railActiveBg: '#191613',
  iconTileBg: 'rgba(46, 40, 35, 0.82)',
  quoteBg: 'rgba(46, 39, 33, 0.78)',
  border: 'rgba(255, 244, 230, 0.12)',
  divider: 'rgba(255, 244, 230, 0.08)',
  text: '#F3EAE0',
  textSecondary: '#C2B49F',
  textMuted: '#8E8170',
  accent: '#E26552',
  accentSoft: 'rgba(226, 101, 82, 0.18)',
  accentText: '#FFFFFF',
  gold: '#E4AC4F',
  goldSoft: 'rgba(228, 172, 79, 0.18)',
  badgeTop: '#E56754',
  badgeTopSoft: 'rgba(229, 103, 84, 0.18)',
  badgeDigest: '#42B883',
  badgeDigestSoft: 'rgba(66, 184, 131, 0.18)',
  badgeOp: '#D4954E',
  danger: '#E56754',
  dangerSoft: 'rgba(229, 103, 84, 0.18)',
  success: '#42B883',
  successSoft: 'rgba(66, 184, 131, 0.18)',
  link: '#72AEED',
  tabBg: 'rgba(28, 25, 22, 0.90)',
  shadowColor: '#000000',
};

export function getNgaPalette(isDark: boolean): NgaPalette {
  return isDark ? NGA_DARK : NGA_LIGHT;
}

export function getCardShadow(palette: NgaPalette, level: 'sm' | 'md' | 'glass' = 'sm') {
  if (level === 'glass') {
    return {
      elevation: palette.isDark ? 10 : 8,
      shadowColor: palette.shadowColor,
      shadowOpacity: palette.isDark ? 0.45 : 0.14,
      shadowRadius: 18,
      shadowOffset: { width: 0, height: 6 },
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
      elevation: 4,
      shadowColor: palette.shadowColor,
      shadowOpacity: 0.09,
      shadowRadius: 10,
      shadowOffset: { width: 0, height: 4 },
    };
  }
  return {
    elevation: 2,
    shadowColor: palette.shadowColor,
    shadowOpacity: 0.055,
    shadowRadius: 5,
    shadowOffset: { width: 0, height: 2 },
  };
}
