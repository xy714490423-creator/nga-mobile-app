export interface NgaPalette {
  isDark: boolean;
  background: string;
  surface: string;
  surfaceAlt: string;
  card: string;
  quoteBg: string;
  border: string;
  text: string;
  textSecondary: string;
  textMuted: string;
  accent: string;
  accentSoft: string;
  accentText: string;
  badgeTop: string;
  badgeDigest: string;
  badgeOp: string;
  danger: string;
  success: string;
  link: string;
  tabBg: string;
}

export const NGA_LIGHT: NgaPalette = {
  isDark: false,
  background: '#F5EBD4',
  surface: '#FFF8E7',
  surfaceAlt: '#EFE1C2',
  card: '#FFFDF7',
  quoteBg: '#F4E8CC',
  border: '#DFCFAF',
  text: '#2B2116',
  textSecondary: '#65543E',
  textMuted: '#8D7B63',
  accent: '#A93226',
  accentSoft: '#F8DFDA',
  accentText: '#FFFFFF',
  badgeTop: '#C0392B',
  badgeDigest: '#1F7A53',
  badgeOp: '#7A4B1E',
  danger: '#B83227',
  success: '#1F7A53',
  link: '#1D5B9B',
  tabBg: '#FCF5E5',
};

export const NGA_DARK: NgaPalette = {
  isDark: true,
  background: '#13110F',
  surface: '#1C1916',
  surfaceAlt: '#26211C',
  card: '#201C18',
  quoteBg: '#29231D',
  border: '#383028',
  text: '#EFE6D8',
  textSecondary: '#BDB09C',
  textMuted: '#8B7F6E',
  accent: '#D95B48',
  accentSoft: '#3D221D',
  accentText: '#FFFFFF',
  badgeTop: '#E05A47',
  badgeDigest: '#38A169',
  badgeOp: '#C78A47',
  danger: '#E05A47',
  success: '#38A169',
  link: '#6CA8E8',
  tabBg: '#181512',
};

export function getNgaPalette(isDark: boolean): NgaPalette {
  return isDark ? NGA_DARK : NGA_LIGHT;
}
