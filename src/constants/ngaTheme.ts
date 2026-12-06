export type WallpaperPresetId =
  | 'catgirl-street'
  | 'catgirl-cyber'
  | 'catgirl-campus'
  | 'catgirl-cozy'
  | 'solid-parchment'
  | 'solid-cream'
  | 'solid-slate'
  | 'solid-mono';

export type BackgroundPreference =
  | { kind: 'preset'; id: WallpaperPresetId }
  | { kind: 'custom'; uri: string };

export const DEFAULT_BACKGROUND_PREF: BackgroundPreference = {
  kind: 'preset',
  id: 'catgirl-street',
};

export const DEFAULT_CARD_OPACITY = 0.72;
export const MIN_CARD_OPACITY = 0.25;
export const MAX_CARD_OPACITY = 1.0;

export function clampCardOpacity(raw: number): number {
  if (!Number.isFinite(raw)) return DEFAULT_CARD_OPACITY;
  return Math.round(Math.max(MIN_CARD_OPACITY, Math.min(MAX_CARD_OPACITY, raw)) * 100) / 100;
}

export interface FontScalePreset {
  value: number;
  label: string;
}

export const FONT_SCALE_PRESETS: FontScalePreset[] = [
  { value: 0.88, label: '小' },
  { value: 1.0, label: '标准' },
  { value: 1.12, label: '偏大' },
  { value: 1.24, label: '大' },
  { value: 1.36, label: '特大' },
];

export const DEFAULT_FONT_SCALE = 1.0;
export const MIN_FONT_SCALE = 0.85;
export const MAX_FONT_SCALE = 1.4;

export function clampFontScale(raw: number): number {
  if (!Number.isFinite(raw)) return DEFAULT_FONT_SCALE;
  return Math.round(Math.max(MIN_FONT_SCALE, Math.min(MAX_FONT_SCALE, raw)) * 100) / 100;
}

export function getFontScaleLabel(scale: number): string {
  const safe = clampFontScale(scale);
  let best = FONT_SCALE_PRESETS[1];
  let bestDiff = Infinity;
  for (const preset of FONT_SCALE_PRESETS) {
    const diff = Math.abs(preset.value - safe);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = preset;
    }
  }
  return best.label;
}

export const MIN_APP_BRIGHTNESS = 0.02;
export const MAX_APP_BRIGHTNESS = 1.0;

export function clampAppBrightness(raw: number): number {
  if (!Number.isFinite(raw)) return 0.5;
  return Math.round(Math.max(MIN_APP_BRIGHTNESS, Math.min(MAX_APP_BRIGHTNESS, raw)) * 100) / 100;
}

export interface SolidWallpaperPreset {
  id: WallpaperPresetId;
  label: string;
  lightColor: string;
  darkColor: string;
}

export const SOLID_WALLPAPER_PRESETS: SolidWallpaperPreset[] = [
  { id: 'solid-parchment', label: '经典羊皮纸', lightColor: '#EFE5D1', darkColor: '#131110' },
  { id: 'solid-cream', label: '护眼柔米', lightColor: '#E8E2D6', darkColor: '#191716' },
  { id: 'solid-slate', label: '暮光蓝灰', lightColor: '#DCE3ED', darkColor: '#101520' },
  { id: 'solid-mono', label: '极简纯色', lightColor: '#EFF1F4', darkColor: '#090A0D' },
];

export interface NgaPalette {
  isDark: boolean;
  cardOpacity: number;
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

function clampAlpha(v: number): number {
  return Number(Math.max(0.2, Math.min(0.98, v)).toFixed(2));
}

export function buildNgaPalette(isDark: boolean, rawCardOpacity = DEFAULT_CARD_OPACITY): NgaPalette {
  const op = clampCardOpacity(rawCardOpacity);
  const surfaceAlpha = clampAlpha(op + 0.12);
  const strongAlpha = clampAlpha(op + 0.10);
  const dockAlpha = clampAlpha(op + 0.08);
  const softAlpha = clampAlpha(op - 0.06);
  const railAlpha = clampAlpha(op - 0.04);

  if (isDark) {
    return {
      isDark: true,
      cardOpacity: op,
      background: 'transparent',
      wallpaperOverlay: 'rgba(10, 9, 15, 0.56)',
      surface: `rgba(20, 18, 24, ${surfaceAlpha})`,
      surfaceAlt: `rgba(42, 38, 48, ${softAlpha})`,
      card: `rgba(24, 21, 28, ${op})`,
      glassBg: `rgba(28, 24, 34, ${softAlpha})`,
      glassStrongBg: `rgba(28, 24, 34, ${strongAlpha})`,
      glassDockBg: `rgba(22, 19, 28, ${dockAlpha})`,
      glassBorder: 'rgba(255, 255, 255, 0.22)',
      glassRim: 'rgba(255, 248, 240, 0.18)',
      glassSheen: 'rgba(255, 255, 255, 0.08)',
      glassTopHighlight: 'rgba(255, 255, 255, 0.30)',
      glassKeyBg: `rgba(42, 37, 50, ${softAlpha})`,
      glassKeyPressed: `rgba(72, 64, 84, ${strongAlpha})`,
      dockActivePill: 'rgba(226, 101, 82, 0.24)',
      railBg: `rgba(18, 16, 22, ${railAlpha})`,
      railActiveBg: 'transparent',
      iconTileBg: `rgba(34, 30, 40, ${op})`,
      quoteBg: `rgba(38, 34, 44, ${softAlpha})`,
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
      tabBg: `rgba(22, 19, 28, ${dockAlpha})`,
      shadowColor: '#000000',
    };
  }

  return {
    isDark: false,
    cardOpacity: op,
    background: 'transparent',
    wallpaperOverlay: 'rgba(26, 21, 30, 0.14)',
    surface: `rgba(234, 228, 220, ${surfaceAlpha})`,
    surfaceAlt: `rgba(212, 204, 194, ${softAlpha})`,
    card: `rgba(238, 233, 226, ${op})`,
    glassBg: `rgba(234, 228, 222, ${softAlpha})`,
    glassStrongBg: `rgba(238, 233, 226, ${strongAlpha})`,
    glassDockBg: `rgba(234, 229, 222, ${dockAlpha})`,
    glassBorder: 'rgba(255, 255, 255, 0.72)',
    glassRim: 'rgba(255, 255, 255, 0.66)',
    glassSheen: 'rgba(255, 255, 255, 0.22)',
    glassTopHighlight: 'rgba(255, 255, 255, 0.85)',
    glassKeyBg: `rgba(240, 235, 229, ${softAlpha})`,
    glassKeyPressed: `rgba(212, 204, 196, ${strongAlpha})`,
    dockActivePill: 'rgba(176, 52, 40, 0.17)',
    railBg: `rgba(224, 217, 210, ${railAlpha})`,
    railActiveBg: 'transparent',
    iconTileBg: `rgba(238, 233, 226, ${op})`,
    quoteBg: `rgba(216, 208, 198, ${softAlpha})`,
    border: 'rgba(255, 255, 255, 0.56)',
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
    tabBg: `rgba(234, 229, 222, ${dockAlpha})`,
    shadowColor: '#241B14',
  };
}

export const NGA_LIGHT: NgaPalette = buildNgaPalette(false, DEFAULT_CARD_OPACITY);
export const NGA_DARK: NgaPalette = buildNgaPalette(true, DEFAULT_CARD_OPACITY);

export function getNgaPalette(isDark: boolean, cardOpacity = DEFAULT_CARD_OPACITY): NgaPalette {
  return buildNgaPalette(isDark, cardOpacity);
}

export function getTextOutlineStyle(
  palette: NgaPalette,
  strength: 'subtle' | 'normal' | 'strong' = 'normal'
) {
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
  // On Android, elevation > 0 on semi-transparent cards draws a hardware shadow silhouette
  // directly behind the card that bleeds through frosted glass as an inner whitish/muddy box.
  // Keep elevation = 0 on translucent sm/md cards so glass surfaces stay crystal clean.
  const isTranslucent = palette.cardOpacity < 0.96;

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
      elevation: isTranslucent ? 0 : level === 'md' ? 4 : 1,
      shadowColor: '#000000',
      shadowOpacity: level === 'md' ? 0.35 : 0.2,
      shadowRadius: level === 'md' ? 10 : 4,
      shadowOffset: { width: 0, height: 2 },
    };
  }
  if (level === 'md') {
    return {
      elevation: isTranslucent ? 0 : 3,
      shadowColor: palette.shadowColor,
      shadowOpacity: 0.08,
      shadowRadius: 8,
      shadowOffset: { width: 0, height: 3 },
    };
  }
  return {
    elevation: isTranslucent ? 0 : 1,
    shadowColor: palette.shadowColor,
    shadowOpacity: 0.05,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 1 },
  };
}
