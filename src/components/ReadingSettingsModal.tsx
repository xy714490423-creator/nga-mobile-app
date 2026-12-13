import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useRef, useState } from 'react';
import {
  Modal,
  PanResponder,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  clampAppBrightness,
  DEFAULT_FONT_SCALE,
  FONT_SCALE_PRESETS,
  getFontScaleLabel,
  getTextOutlineStyle,
  MAX_APP_BRIGHTNESS,
  MIN_APP_BRIGHTNESS,
} from '../constants/ngaTheme';
import { ANDROID_SAFE_TEXT_PROPS } from '../constants/textSafety';
import { useApp } from '../context/AppContext';
import { getSystemBrightness } from '../../modules/nga-native-tools';
import { GlassSurface } from './GlassSurface';

interface ReadingSettingsModalProps {
  visible: boolean;
  onClose: () => void;
}

export function ReadingSettingsModal({ visible, onClose }: ReadingSettingsModalProps) {
  const insets = useSafeAreaInsets();
  const {
    palette,
    fontScale,
    setFontScale,
    appBrightness,
    setAppBrightness,
    prevPageLanding,
    setPrevPageLanding,
  } = useApp();
  const textOutline = getTextOutlineStyle(palette, 'normal');
  const subtleOutline = getTextOutlineStyle(palette, 'subtle');

  const [systemBrightnessHint, setSystemBrightnessHint] = useState(0.5);
  const [liveBrightness, setLiveBrightness] = useState<number>(appBrightness ?? 0.5);

  useEffect(() => {
    if (!visible) return;
    if (appBrightness !== null) {
      setLiveBrightness(appBrightness);
    } else {
      getSystemBrightness()
        .then((val) => {
          setSystemBrightnessHint(val);
          setLiveBrightness(val);
        })
        .catch(() => undefined);
    }
  }, [visible, appBrightness]);

  const followSystem = appBrightness === null;
  const displayBrightness = followSystem ? liveBrightness : appBrightness;

  const handleBrightnessChange = (next: number) => {
    const safe = clampAppBrightness(next);
    setLiveBrightness(safe);
    setAppBrightness(safe).catch(() => undefined);
  };

  const handleToggleFollowSystem = (nextFollow: boolean) => {
    if (nextFollow) {
      setAppBrightness(null).catch(() => undefined);
    } else {
      const target = clampAppBrightness(liveBrightness || systemBrightnessHint || 0.5);
      setLiveBrightness(target);
      setAppBrightness(target).catch(() => undefined);
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable
          onPress={() => undefined}
          style={[styles.sheetHost, { paddingBottom: Math.max(16, insets.bottom + 10) }]}
        >
          <GlassSurface variant="floating" borderRadius={26} contentStyle={styles.sheetInner}>
            {/* Header */}
            <View style={styles.headerRow}>
              <View style={styles.headerLeft}>
                <View style={[styles.headerBadge, { backgroundColor: palette.accentSoft }]}>
                  <Ionicons name="options-outline" size={16} color={palette.accent} />
                </View>
                <View>
                  <Text {...ANDROID_SAFE_TEXT_PROPS} style={[styles.title, textOutline, { color: palette.text }]}>
                    阅读显示设置
                  </Text>
                  <Text {...ANDROID_SAFE_TEXT_PROPS} style={[styles.subtitle, subtleOutline, { color: palette.textMuted }]}>
                    调节字号、独立亮度与下拉翻页落点
                  </Text>
                </View>
              </View>
              <Pressable onPress={onClose} hitSlop={10} style={styles.closeBtn}>
                <Ionicons name="close" size={20} color={palette.textSecondary} />
              </Pressable>
            </View>

            {/* Font Size Selector */}
            <View style={[styles.section, { borderTopColor: palette.divider }]}>
              <View style={styles.sectionHeader}>
                <View style={styles.sectionTitleRow}>
                  <Ionicons name="text-outline" size={16} color={palette.accent} />
                  <Text {...ANDROID_SAFE_TEXT_PROPS} style={[styles.sectionLabel, subtleOutline, { color: palette.text }]}>
                    字体大小
                  </Text>
                </View>
                <View style={styles.valueRow}>
                  <Text {...ANDROID_SAFE_TEXT_PROPS} style={[styles.valueBadge, textOutline, { color: palette.accent }]}>
                    {getFontScaleLabel(fontScale)} ({Math.round(fontScale * 100)}%)
                  </Text>
                  {Math.abs(fontScale - DEFAULT_FONT_SCALE) > 0.01 ? (
                    <Pressable onPress={() => setFontScale(DEFAULT_FONT_SCALE).catch(() => undefined)} hitSlop={6}>
                      <Text {...ANDROID_SAFE_TEXT_PROPS} style={[styles.resetText, { color: palette.textMuted }]}>
                        重置
                      </Text>
                    </Pressable>
                  ) : null}
                </View>
              </View>

              <View style={styles.presetRow}>
                {FONT_SCALE_PRESETS.map((preset) => {
                  const active = Math.abs(fontScale - preset.value) < 0.03;
                  return (
                    <Pressable
                      key={preset.label}
                      onPress={() => setFontScale(preset.value).catch(() => undefined)}
                      style={[
                        styles.presetChip,
                        {
                          backgroundColor: active ? palette.accent : palette.surfaceAlt,
                          borderColor: active ? palette.accent : palette.glassBorder,
                        },
                      ]}
                    >
                      <Text
                        {...ANDROID_SAFE_TEXT_PROPS}
                        style={[
                          styles.presetText,
                          {
                            color: active ? palette.accentText : palette.textSecondary,
                            fontSize: Math.round(12.5 * Math.min(1.15, Math.max(0.92, preset.value))),
                          },
                        ]}
                      >
                        {preset.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            {/* Per-App Brightness Control */}
            <View style={[styles.section, { borderTopColor: palette.divider }]}>
              <View style={styles.sectionHeader}>
                <View style={styles.sectionTitleRow}>
                  <Ionicons name="sunny-outline" size={16} color={palette.gold} />
                  <Text {...ANDROID_SAFE_TEXT_PROPS} style={[styles.sectionLabel, subtleOutline, { color: palette.text }]}>
                    APP 独立亮度
                  </Text>
                </View>
                <View style={styles.followRow}>
                  <Text {...ANDROID_SAFE_TEXT_PROPS} style={[styles.followLabel, { color: palette.textSecondary }]}>
                    跟随系统
                  </Text>
                  <Switch
                    value={followSystem}
                    onValueChange={handleToggleFollowSystem}
                    trackColor={{ false: palette.surfaceAlt, true: palette.accentSoft }}
                    thumbColor={followSystem ? palette.accent : palette.textMuted}
                  />
                </View>
              </View>

              <BrightnessSlider
                value={displayBrightness}
                dimmed={followSystem}
                onChange={handleBrightnessChange}
              />

              <View style={styles.hintRow}>
                <Text {...ANDROID_SAFE_TEXT_PROPS} style={[styles.hintText, subtleOutline, { color: palette.textMuted }]}>
                  {followSystem
                    ? '当前跟随系统亮度，拖动滑块即可切换独立控制'
                    : `当前独立亮度 ${Math.round(displayBrightness * 100)}% · 切出 App 自动恢复系统亮度`}
                </Text>
              </View>
            </View>

            {/* Previous-Page Landing Position when Pulling Down at Top */}
            <View style={[styles.section, { borderTopColor: palette.divider }]}>
              <View style={styles.sectionHeader}>
                <View style={styles.sectionTitleRow}>
                  <Ionicons name="swap-vertical-outline" size={16} color={palette.accent} />
                  <Text {...ANDROID_SAFE_TEXT_PROPS} style={[styles.sectionLabel, subtleOutline, { color: palette.text }]}>
                    下拉回上一页落点
                  </Text>
                </View>
                <Text {...ANDROID_SAFE_TEXT_PROPS} style={[styles.valueBadge, textOutline, { color: palette.accent }]}>
                  {prevPageLanding === 'bottom' ? '上一页底部' : '上一页顶部'}
                </Text>
              </View>

              <View style={styles.presetRow}>
                {(
                  [
                    { key: 'bottom', label: '上一页底部（连贯阅读）' },
                    { key: 'top', label: '上一页顶部（从头浏览）' },
                  ] as const
                ).map((opt) => {
                  const active = prevPageLanding === opt.key;
                  return (
                    <Pressable
                      key={opt.key}
                      onPress={() => setPrevPageLanding(opt.key).catch(() => undefined)}
                      style={[
                        styles.presetChip,
                        {
                          backgroundColor: active ? palette.accent : palette.surfaceAlt,
                          borderColor: active ? palette.accent : palette.glassBorder,
                        },
                      ]}
                    >
                      <Text
                        {...ANDROID_SAFE_TEXT_PROPS}
                        style={[
                          styles.presetText,
                          {
                            color: active ? palette.accentText : palette.textSecondary,
                            fontSize: 12.5,
                          },
                        ]}
                      >
                        {opt.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <View style={styles.hintRow}>
                <Text {...ANDROID_SAFE_TEXT_PROPS} style={[styles.hintText, subtleOutline, { color: palette.textMuted }]}>
                  在第 2 页及以上触顶下拉返回上一页时的默认定位；最末页触底上拉可刷新最新回复
                </Text>
              </View>
            </View>
          </GlassSurface>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function BrightnessSlider({
  value,
  dimmed,
  onChange,
}: {
  value: number;
  dimmed: boolean;
  onChange: (next: number) => void;
}) {
  const { palette } = useApp();
  const trackRef = useRef<React.ComponentRef<typeof View> | null>(null);
  const trackMetricsRef = useRef<{ pageX: number; width: number }>({ pageX: 0, width: 220 });
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const measureTrack = (cb?: () => void) => {
    trackRef.current?.measureInWindow((x, _y, width) => {
      if (width > 10) {
        trackMetricsRef.current = { pageX: x, width };
      }
      cb?.();
    });
  };

  const updateFromPageX = (pageX: number) => {
    const { pageX: startX, width } = trackMetricsRef.current;
    if (width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (pageX - startX) / width));
    const next = MIN_APP_BRIGHTNESS + ratio * (MAX_APP_BRIGHTNESS - MIN_APP_BRIGHTNESS);
    onChangeRef.current(clampAppBrightness(next));
  };

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        const px = e.nativeEvent.pageX;
        measureTrack(() => updateFromPageX(px));
      },
      onPanResponderMove: (e) => {
        updateFromPageX(e.nativeEvent.pageX);
      },
    })
  ).current;

  const progress = Math.max(
    0,
    Math.min(1, (value - MIN_APP_BRIGHTNESS) / (MAX_APP_BRIGHTNESS - MIN_APP_BRIGHTNESS))
  );

  return (
    <View style={[styles.sliderRow, dimmed ? { opacity: 0.72 } : null]}>
      <Pressable
        onPress={() => onChange(clampAppBrightness(value - 0.08))}
        hitSlop={8}
        style={[
          styles.stepBtn,
          { backgroundColor: palette.surfaceAlt, borderColor: palette.glassBorder },
        ]}
      >
        <Ionicons name="sunny-outline" size={14} color={palette.textSecondary} />
      </Pressable>

      <View
        ref={trackRef}
        collapsable={false}
        style={styles.trackTouchArea}
        onLayout={() => measureTrack()}
        {...panResponder.panHandlers}
      >
        <View pointerEvents="none" style={[styles.track, { backgroundColor: palette.surfaceAlt }]}>
          <View
            pointerEvents="none"
            style={[
              styles.trackFill,
              {
                width: `${Math.round(progress * 100)}%`,
                backgroundColor: dimmed ? palette.textMuted : palette.gold,
              },
            ]}
          />
        </View>
        <View
          pointerEvents="none"
          style={[
            styles.thumb,
            {
              left: `${Math.round(progress * 100)}%`,
              backgroundColor: dimmed ? palette.textSecondary : palette.gold,
              borderColor: '#FFFFFF',
            },
          ]}
        />
      </View>

      <Pressable
        onPress={() => onChange(clampAppBrightness(value + 0.08))}
        hitSlop={8}
        style={[
          styles.stepBtn,
          { backgroundColor: palette.surfaceAlt, borderColor: palette.glassBorder },
        ]}
      >
        <Ionicons name="sunny" size={16} color={palette.gold} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.16)',
    justifyContent: 'flex-end',
  },
  sheetHost: {
    paddingHorizontal: 14,
  },
  sheetInner: {
    paddingHorizontal: 16,
    paddingTop: 15,
    paddingBottom: 14,
    gap: 12,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  headerBadge: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 15.5,
    fontWeight: '800',
  },
  subtitle: {
    fontSize: 11.5,
    marginTop: 1,
  },
  closeBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  section: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 12,
    gap: 10,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  sectionLabel: {
    fontSize: 13.5,
    fontWeight: '700',
  },
  valueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  valueBadge: {
    fontSize: 12.5,
    fontWeight: '800',
  },
  resetText: {
    fontSize: 12,
    fontWeight: '600',
  },
  presetRow: {
    flexDirection: 'row',
    gap: 7,
  },
  presetChip: {
    flex: 1,
    height: 36,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  presetText: {
    fontWeight: '700',
  },
  followRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  followLabel: {
    fontSize: 12,
    fontWeight: '600',
  },
  sliderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  stepBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  trackTouchArea: {
    flex: 1,
    height: 32,
    justifyContent: 'center',
  },
  track: {
    height: 6,
    borderRadius: 3,
    overflow: 'hidden',
  },
  trackFill: {
    height: '100%',
    borderRadius: 3,
  },
  thumb: {
    position: 'absolute',
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2.5,
    marginLeft: -10,
    elevation: 2,
  },
  hintRow: {
    marginTop: -2,
  },
  hintText: {
    fontSize: 11.5,
  },
});
