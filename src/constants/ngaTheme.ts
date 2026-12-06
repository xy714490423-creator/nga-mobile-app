export interface NgaPalette {
  isDark: boolean;
  background: string;
  surface: string;
  surfaceAlt: string;
  card: string;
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
  background: '#F6EEDB',
  surface: '#FFFBF0',
  surfaceAlt: '#EFE3C8',
  card: '#FFFDF8',
  railBg: '#F1E6CE',
  railActiveBg: '#FFFBF2',
  iconTileBg: '#F4E9D3',
  quoteBg: '#F5EAD0',
  border: '#E5D7BA',
  divider: '#ECE0C6',
  text: '#241B12',
  textSecondary: '#63513B',
  textMuted: '#917F67',
  accent: '#B23426',
  accentSoft: '#FBE4E0',
  accentText: '#FFFFFF',
  gold: '#B87A1E',
  goldSoft: '#FAEDC9',
  badgeTop: '#C0392B',
  badgeTopSoft: '#FCE5E2',
  badgeDigest: '#1C7B52',
  badgeDigestSoft: '#DCF2E7',
  badgeOp: '#7A4B1E',
  danger: '#C0392B',
  dangerSoft: '#FCE5E2',
  success: '#1C7B52',
  successSoft: '#DCF2E7',
  link: '#1D5B9B',
  tabBg: '#FFFBF0',
  shadowColor: '#3B2B16',
};

export const NGA_DARK: NgaPalette = {
  isDark: true,
  background: '#141210',
  surface: '#1D1916',
  surfaceAlt: '#28221D',
  card: '#221E1A',
  railBg: '#171411',
  railActiveBg: '#1F1B18',
  iconTileBg: '#2C2620',
  quoteBg: '#2A231D',
  border: '#3A322A',
  divider: '#2E2721',
  text: '#F2E9DB',
  textSecondary: '#C2B49F',
  textMuted: '#8D806E',
  accent: '#E0624F',
  accentSoft: '#3D221E',
  accentText: '#FFFFFF',
  gold: '#E2A84B',
  goldSoft: '#3A2E1A',
  badgeTop: '#E56754',
  badgeTopSoft: '#3E211D',
  badgeDigest: '#42B883',
  badgeDigestSoft: '#1B3629',
  badgeOp: '#D4954E',
  danger: '#E56754',
  dangerSoft: '#3E211D',
  success: '#42B883',
  successSoft: '#1B3629',
  link: '#72AEED',
  tabBg: '#191613',
  shadowColor: '#000000',
};

export function getNgaPalette(isDark: boolean): NgaPalette {
  return isDark ? NGA_DARK : NGA_LIGHT;
}

export function getCardShadow(palette: NgaPalette, level: 'sm' | 'md' = 'sm') {
  if (palette.isDark) {
    return {
      elevation: 0,
      shadowColor: 'transparent',
      shadowOpacity: 0,
      shadowRadius: 0,
      shadowOffset: { width: 0, height: 0 },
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
