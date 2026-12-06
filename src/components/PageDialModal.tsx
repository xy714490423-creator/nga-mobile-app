import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useMemo, useRef } from 'react';
import {
  FlatList,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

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

export function PageDialModal({
  visible,
  currentPage,
  totalPages,
  onJump,
  onClose,
}: PageDialModalProps) {
  const { palette } = useApp();
  const listRef = useRef<FlatList<number[]>>(null);
  const safeTotal = Math.max(1, totalPages || 1);
  const textOutlineStrong = getTextOutlineStyle(palette, 'strong');

  // Chunk exact pages 1..totalPages into rows of 5 floating circular glass bubbles
  const pageRows = useMemo(() => {
    const rows: number[][] = [];
    for (let p = 1; p <= safeTotal; p += COLS) {
      const row: number[] = [];
      for (let k = 0; k < COLS && p + k <= safeTotal; k++) {
        row.push(p + k);
      }
      rows.push(row);
    }
    return rows;
  }, [safeTotal]);

  useEffect(() => {
    if (!visible || pageRows.length <= 5) return;
    const targetRow = Math.max(
      0,
      Math.min(pageRows.length - 1, Math.floor((Math.max(1, currentPage) - 1) / COLS))
    );
    const timer = setTimeout(() => {
      listRef.current?.scrollToIndex({
        index: targetRow,
        animated: false,
        viewPosition: 0.4,
      });
    }, 60);
    return () => clearTimeout(timer);
  }, [visible, currentPage, pageRows.length]);

  const handleSelectPage = (pageNum: number) => {
    onClose();
    onJump(pageNum);
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <Pressable style={styles.backdrop} onPress={onClose}>
        {/* Floating Liquid Glass Header Bar */}
        <Pressable onPress={() => undefined} style={styles.topFloatingBar}>
          <GlassSurface
            variant="floating"
            borderRadius={24}
            contentStyle={styles.headerPillInner}
          >
            <Ionicons name="sparkles-outline" size={15} color={palette.accent} />
            <Text style={[styles.headerPillText, { color: palette.text }, textOutlineStrong]}>
              选择页码 · {currentPage} / {safeTotal}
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
        </Pressable>

        {/* Pure Floating Circular Liquid Glass Page Bubbles (1 .. totalPages) */}
        <Pressable onPress={() => undefined} style={styles.bubblesHost}>
          <FlatList
            ref={listRef}
            data={pageRows}
            keyExtractor={(_, idx) => `prow_${idx}`}
            showsVerticalScrollIndicator={false}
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
                  const isCurrent = pageNum === currentPage;
                  const digitsLen = String(pageNum).length;
                  const fontSize = digitsLen >= 4 ? 13 : digitsLen === 3 ? 15.5 : 18.5;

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
        </Pressable>

        {/* Bottom Floating Quick Jump Pills for long threads */}
        {safeTotal > 10 ? (
          <Pressable onPress={() => undefined} style={styles.bottomFloatingBar}>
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
          </Pressable>
        ) : null}
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(10, 8, 14, 0.34)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 56,
    gap: 16,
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
  bubblesHost: {
    width: '100%',
    maxWidth: 344,
    maxHeight: '66%',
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
