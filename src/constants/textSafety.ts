/**
 * Android custom system font (MIUI/HyperOS/ColorOS/OriginOS Songti/KaiTi/etc.)
 * anti-clipping defaults for React Native Fabric <Text>.
 *
 * Prevents Android StaticLayout high-quality/balanced line-breaking from wrapping
 * the final CJK glyph onto a clipped hidden line when glyph advance widths slightly
 * exceed measured width.
 */
export const ANDROID_SAFE_TEXT_PROPS = {
  textBreakStrategy: 'simple' as const,
  android_hyphenationFrequency: 'none' as const,
};
