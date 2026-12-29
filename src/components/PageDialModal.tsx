import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { getCardShadow, getTextOutlineStyle } from '@/constants/ngaTheme';
import { useApp } from '@/context/AppContext';
import { GlassSurface } from './GlassSurface';

interface PageDialModalProps {
  visible: boolean;
  currentPage: number;
  totalPages: number;
  onJump: (target: number | 'e') => void;
  onClose: () => void;
}

const COLS = 5;
const ROW_HEIGHT = 68;
const MAX_TOTAL_PAGES = 1_000_000;
const MAX_GRID_PAGES = 2000;

export function PageDialModal({
  visible,
  currentPage,
  totalPages,
  onJump,
  onClose,
}: PageDialModalProps) {
  const { palette } = useApp();
  const insets = useSafeAreaInsets();
  const listRef = useRef<FlatList<number[]>>(null);
  const [pageInput, setPageInput] = useState('');

  const safeTotal =
    Number.isFinite(totalPages) && totalPages >= 1
      ? Math.min(MAX_TOTAL_PAGES, Math.floor(totalPages))
      : 1;
  const safeCurrent =
    Number.isFinite(currentPage) && currentPage >= 1
      ? Math.min(safeTotal, Math.floor(currentPage))
      : 1;
  const textOutlineStrong = getTextOutlineStyle(palette, 'strong');

  const isWindowedGrid = safeTotal > MAX_GRID_PAGES;

  // Build rows only when visible to avoid unnecessary large allocations while hidden,
  // and window around safeCurrent for ultra-long threads (>2000 pages).
  const { pageRows, gridStartPage } = useMemo(() => {
    if (!visible) {
      return { pageRows: [] as number[][], gridStartPage: 1 };
    }
    let startPage = 1;
    let endPage = safeTotal;
    if (safeTotal > MAX_GRID_PAGES) {
      const halfWindow = Math.floor(MAX_GRID_PAGES / 2);
      const rawStart = Math.max(1, safeCurrent - halfWindow);
      startPage = Math.floor((rawStart - 1) / COLS) * COLS + 1;
      endPage = Math.min(safeTotal, startPage + MAX_GRID_PAGES - 1);
      if (endPage - startPage + 1 < MAX_GRID_PAGES) {
        const adjusted = Math.max(1, endPage - MAX_GRID_PAGES + 1);
        startPage = Math.floor((adjusted - 1) / COLS) * COLS + 1;
      }
    }

    const rows: number[][] = [];
    for (let p = startPage; p <= endPage; p += COLS) {
      const row: number[] = [];
      for (let k = 0; k < COLS && p + k <= endPage; k++) {
        row.push(p + k);
      }
      rows.push(row);
    }
    return { pageRows: rows, gridStartPage: startPage };
  }, [visible, safeTotal, safeCurrent]);

  useEffect(() => {
    if (!visible) {
      setPageInput('');
      return;
    }
    if (pageRows.length <= 5) return;
    const relativeOffset = Math.max(0, safeCurrent - gridStartPage);
    const targetRow = Math.max(
      0,
      Math.min(pageRows.length - 1, Math.floor(relativeOffset / COLS))
    );
    const timer = setTimeout(() => {
      try {
        listRef.current?.scrollToIndex({
          index: targetRow,
          animated: false,
          viewPosition: 0.4,
        });
      } catch {
        // Ignore out-of-range scroll failures
      }
    }, 60);
    return () => clearTimeout(timer);
  }, [visible, safeCurrent, gridStartPage, pageRows.length]);

  const handleSelectPage = (pageNum: number) => {
    const target = Number.isFinite(pageNum)
      ? Math.max(1, Math.min(safeTotal, Math.floor(pageNum)))
      : safeCurrent;
    onClose();
    if (target === safeCurrent) return;
    onJump(target);
  };

  const handleDirectJumpSubmit = () => {
    const cleaned = pageInput.replace(/\D/g, '');
    if (!cleaned) return;
    const parsed = Number(cleaned);
    if (!Number.isFinite(parsed) || parsed < 1) return;
    setPageInput('');
    handleSelectPage(parsed);
  };

  const parsedInputNum = pageInput ? Number(pageInput.replace(/\D/g, '')) : 0;
  const canSubmitInput = Number.isFinite(parsedInputNum) && parsedInputNum >= 1;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        style={styles.modalRoot}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        {/* Separate dim backdrop so FlatList is never nested inside Pressable */}
        <Pressable style={[StyleSheet.absoluteFill, styles.backdropDim]} onPress={onClose} />

        <View
          style={[
            styles.contentHost,
            {
              paddingTop: Math.max(24, insets.top + 16),
              paddingBottom: Math.max(24, insets.bottom + 16),
            },
          ]}
          pointerEvents="box-none"
        >
          {/* Floating Liquid Glass Header Bar */}
          <View style={styles.topFloatingBar}>
            <GlassSurface
              variant="floating"
              borderRadius={24}
              contentStyle={styles.headerPillInner}
            >
              <Ionicons name="sparkles-outline" size={15} color={palette.accent} />
              <Text style={[styles.headerPillText, { color: palette.text }, textOutlineStrong]}>
                选择页码 · {safeCurrent} / {safeTotal}
              </Text>
            </GlassSurface>

            <Pressable
              onPress={onClose}
              hitSlop={8}
              style={({ pressed }) => [
                styles.floatingCloseOrb,
                getCardShadow(palette, 'glass'),
                {
                  backgroundColor: pressed ? palette.glassKeyPressed : palette.glassStrongBg,
                  borderColor: palette.glassBorder,
                  transform: [{ scale: pressed ? 0.92 : 1 }],
                },
              ]}
            >
              <View
                pointerEvents="none"
                style={[styles.orbSheen, { backgroundColor: palette.glassSheen }]}
              />
              <Ionicons name="close" size={19} color={palette.text} />
            </Pressable>
          </View>

          {/* Direct numeric page jump input for multi-page / ultra-long threads */}
          {safeTotal > 10 ? (
            <GlassSurface
              variant="floating"
              borderRadius={20}
              style={styles.directJumpWrap}
              contentStyle={styles.directJumpInner}
            >
              <Ionicons name="compass-outline" size={16} color={palette.accent} />
              <TextInput
                value={pageInput}
                onChangeText={(txt) => setPageInput(txt.replace(/\D/g, '').slice(0, 7))}
                placeholder={`输入页码 (1 - ${safeTotal})`}
                placeholderTextColor={palette.textMuted}
                keyboardType="number-pad"
                returnKeyType="go"
                onSubmitEditing={handleDirectJumpSubmit}
                style={[styles.directJumpInput, { color: palette.text }]}
              />
              <Pressable
                disabled={!canSubmitInput}
                onPress={handleDirectJumpSubmit}
                style={({ pressed }) => [
                  styles.directJumpBtn,
                  {
                    backgroundColor: canSubmitInput ? palette.accent : palette.surfaceAlt,
                    opacity: pressed ? 0.78 : 1,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.directJumpBtnText,
                    { color: canSubmitInput ? palette.accentText : palette.textMuted },
                  ]}
                >
                  直达
                </Text>
              </Pressable>
            </GlassSurface>
          ) : null}

          {isWindowedGrid ? (
            <Text style={[styles.windowHint, { color: '#FFFFFF' }]}>
              超长主题已定位当前页附近页码，可直接输入任意页码直达
            </Text>
          ) : null}

          {/* Pure Floating Circular Liquid Glass Page Bubbles */}
          <View style={styles.bubblesHost}>
            <FlatList
              ref={listRef}
              data={pageRows}
              keyExtractor={(row) => `prow_${row[0]}`}
              showsVerticalScrollIndicator={false}
              nestedScrollEnabled
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.bubblesListContent}
              getItemLayout={(_, index) => ({
                length: ROW_HEIGHT,
                offset: ROW_HEIGHT * index,
                index,
              })}
              onScrollToIndexFailed={() => undefined}
              renderItem={({ item: row }) => (
                <View style={styles.bubbleRow}>
                  {row.map((pageNum) => {
                    const isCurrent = pageNum === safeCurrent;
                    const digitsLen = String(pageNum).length;
                    const fontSize =
                      digitsLen >= 5 ? 11.5 : digitsLen === 4 ? 13 : digitsLen === 3 ? 15.5 : 18.5;

                    return (
                      <Pressable
                        key={`pg_${pageNum}`}
                        onPress={() => handleSelectPage(pageNum)}
                        style={({ pressed }) => [
                          styles.pageBubble,
                          getCardShadow(palette, 'glass'),
                          {
                            backgroundColor: isCurrent
                              ? palette.isDark
                                ? 'rgba(226, 101, 82, 0.84)'
                                : 'rgba(176, 52, 40, 0.84)'
                              : pressed
                                ? palette.glassKeyPressed
                                : palette.isDark
                                  ? 'rgba(34, 30, 42, 0.62)'
                                  : 'rgba(242, 238, 232, 0.64)',
                            borderColor: isCurrent
                              ? 'rgba(255, 255, 255, 0.86)'
                              : palette.glassBorder,
                            transform: [{ scale: pressed ? 0.9 : 1 }],
                          },
                        ]}
                      >
                        {/* Top liquid glass specular sheen */}
                        <View
                          pointerEvents="none"
                          style={[
                            styles.orbSheen,
                            {
                              backgroundColor: isCurrent
                                ? 'rgba(255, 255, 255, 0.28)'
                                : palette.glassSheen,
                            },
                          ]}
                        />
                        <View
                          pointerEvents="none"
                          style={[
                            styles.orbRimDot,
                            {
                              backgroundColor: isCurrent
                                ? 'rgba(255, 255, 255, 0.72)'
                                : palette.glassTopHighlight,
                            },
                          ]}
                        />
                        <Text
                          style={[
                            styles.bubbleNum,
                            {
                              fontSize,
                              color: isCurrent ? '#FFFFFF' : palette.text,
                            },
                            isCurrent
                              ? {
                                  textShadowColor: 'rgba(0, 0, 0, 0.45)',
                                  textShadowOffset: { width: 0, height: 1 },
                                  textShadowRadius: 3,
                                }
                              : textOutlineStrong,
                          ]}
                          numberOfLines={1}
                        >
                          {pageNum}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              )}
            />
          </View>

          {/* Bottom Floating Quick Jump Pills for long threads */}
          {safeTotal > 10 ? (
            <View style={styles.bottomFloatingBar}>
              <Pressable
                onPress={() => handleSelectPage(1)}
                style={({ pressed }) => [
                  styles.quickGlassPill,
                  getCardShadow(palette, 'glass'),
                  {
                    backgroundColor: pressed ? palette.glassKeyPressed : palette.glassStrongBg,
                    borderColor: palette.glassBorder,
                  },
                ]}
              >
                <Ionicons name="play-skip-back-outline" size={14} color={palette.text} />
                <Text style={[styles.quickGlassText, { color: palette.text }, textOutlineStrong]}>
                  首页 (1)
                </Text>
              </Pressable>

              <Pressable
                onPress={() => {
                  onClose();
                  if (safeCurrent === safeTotal) return;
                  onJump('e');
                }}
                style={({ pressed }) => [
                  styles.quickGlassPill,
                  getCardShadow(palette, 'glass'),
                  {
                    backgroundColor: pressed ? palette.glassKeyPressed : palette.glassStrongBg,
                    borderColor: palette.glassBorder,
                  },
                ]}
              >
                <Text style={[styles.quickGlassText, { color: palette.accent }, textOutlineStrong]}>
                  末页 ({safeTotal})
                </Text>
                <Ionicons name="play-skip-forward-outline" size={14} color={palette.accent} />
              </Pressable>
            </View>
          ) : null}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalRoot: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backdropDim: {
    backgroundColor: 'rgba(10, 8, 14, 0.34)',
  },
  contentHost: {
    width: '100%',
    maxHeight: '100%',
    flexShrink: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    gap: 14,
  },
  topFloatingBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  headerPillInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  headerPillText: {
    fontSize: 14,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
    letterSpacing: 0.2,
  },
  floatingCloseOrb: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1.2,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    position: 'relative',
  },
  directJumpWrap: {
    width: '100%',
    maxWidth: 324,
  },
  directJumpInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  directJumpInput: {
    flex: 1,
    fontSize: 14,
    fontWeight: '700',
    paddingVertical: 4,
    fontVariant: ['tabular-nums'],
  },
  directJumpBtn: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 14,
  },
  directJumpBtnText: {
    fontSize: 12.5,
    fontWeight: '800',
  },
  windowHint: {
    fontSize: 11.5,
    fontWeight: '600',
    textShadowColor: 'rgba(0, 0, 0, 0.5)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  bubblesHost: {
    width: '100%',
    maxWidth: 344,
    maxHeight: '62%',
    flexShrink: 1,
    minHeight: 0,
  },
  bubblesListContent: {
    paddingVertical: 8,
    paddingHorizontal: 4,
    alignItems: 'center',
  },
  bubbleRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    height: ROW_HEIGHT,
    gap: 12,
  },
  pageBubble: {
    width: 56,
    height: 56,
    borderRadius: 28,
    borderWidth: 1.25,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    position: 'relative',
  },
  orbSheen: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: '46%',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
  },
  orbRimDot: {
    position: 'absolute',
    top: 2,
    left: 14,
    right: 14,
    height: 1.5,
    borderRadius: 1,
    opacity: 0.85,
  },
  bubbleNum: {
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
    letterSpacing: -0.2,
  },
  bottomFloatingBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  quickGlassPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 22,
    borderWidth: 1.2,
  },
  quickGlassText: {
    fontSize: 13,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
});
