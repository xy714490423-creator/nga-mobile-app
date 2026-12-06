import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useMemo, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { useApp } from '@/context/AppContext';
import { computeDialedPage } from '@/services/ngaJson';
import { GlassSurface } from './GlassSurface';

interface PageDialModalProps {
  visible: boolean;
  currentPage: number;
  totalPages: number;
  onJump: (target: number | 'e') => void;
  onClose: () => void;
}

const DIAL_ROWS: Array<Array<string>> = [
  ['1', '2', '3'],
  ['4', '5', '6'],
  ['7', '8', '9'],
  ['HOME', '0', 'BACK'],
];

export function PageDialModal({
  visible,
  currentPage,
  totalPages,
  onJump,
  onClose,
}: PageDialModalProps) {
  const { palette } = useApp();
  const [digits, setDigits] = useState('');

  useEffect(() => {
    if (visible) {
      setDigits('');
    }
  }, [visible]);

  const parsedNum = digits ? Number(digits) : currentPage;
  const exceedsMax = Boolean(digits) && parsedNum > totalPages;
  const resolvedTarget = computeDialedPage(digits, currentPage, totalPages);

  const quickPages = useMemo(() => {
    if (totalPages <= 10) {
      return Array.from({ length: totalPages }, (_, i) => ({
        label: String(i + 1),
        page: i + 1,
      }));
    }
    const raw = [
      { label: '1', page: 1 },
      { label: String(Math.max(2, Math.round(totalPages * 0.25))), page: Math.max(2, Math.round(totalPages * 0.25)) },
      { label: String(Math.max(3, Math.round(totalPages * 0.5))), page: Math.max(3, Math.round(totalPages * 0.5)) },
      { label: String(Math.max(4, Math.round(totalPages * 0.75))), page: Math.max(4, Math.round(totalPages * 0.75)) },
      { label: `${totalPages}`, page: totalPages },
    ];
    const seen = new Set<number>();
    return raw.filter((item) => {
      if (seen.has(item.page)) return false;
      seen.add(item.page);
      return true;
    });
  }, [totalPages]);

  const handleKeyPress = (key: string) => {
    if (key === 'HOME') {
      onClose();
      onJump(1);
      return;
    }
    if (key === 'BACK') {
      setDigits((prev) => prev.slice(0, -1));
      return;
    }
    setDigits((prev) => {
      if (prev.length >= 5) return prev;
      if (prev === '' && key === '0') return '';
      return prev + key;
    });
  };

  const handleConfirm = () => {
    onClose();
    onJump(resolvedTarget);
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable onPress={() => undefined} style={styles.cardHost}>
          <GlassSurface
            variant="floating"
            borderRadius={30}
            style={styles.glassCard}
            contentStyle={styles.cardInner}
          >
            {/* Header */}
            <View style={styles.header}>
              <View>
                <Text style={[styles.title, { color: palette.text }]}>快速拨号跳页</Text>
                <Text style={[styles.subtitle, { color: palette.textMuted }]}>
                  当前第 {currentPage} 页 · 共 {totalPages} 页
                </Text>
              </View>
              <Pressable
                onPress={onClose}
                hitSlop={8}
                style={({ pressed }) => [
                  styles.closeBtn,
                  {
                    backgroundColor: pressed ? palette.glassKeyPressed : palette.glassKeyBg,
                    borderColor: palette.glassBorder,
                  },
                ]}
              >
                <Ionicons name="close" size={18} color={palette.textSecondary} />
              </Pressable>
            </View>

            {/* Big Dial Readout */}
            <View
              style={[
                styles.displayBox,
                {
                  backgroundColor: palette.isDark
                    ? 'rgba(15, 13, 11, 0.52)'
                    : 'rgba(235, 224, 200, 0.45)',
                  borderColor: exceedsMax ? palette.danger : palette.border,
                },
              ]}
            >
              <Text style={[styles.displayPrefix, { color: palette.textMuted }]}>第</Text>
              <Text
                style={[
                  styles.displayNumber,
                  {
                    color: digits
                      ? exceedsMax
                        ? palette.danger
                        : palette.text
                      : palette.textMuted,
                  },
                ]}
                numberOfLines={1}
              >
                {digits || String(currentPage)}
              </Text>
              <Text style={[styles.displayPrefix, { color: palette.textMuted }]}>
                / {totalPages} 页
              </Text>
              {digits ? (
                <Pressable
                  onPress={() => setDigits('')}
                  hitSlop={8}
                  style={[styles.clearChip, { backgroundColor: palette.surfaceAlt }]}
                >
                  <Ionicons name="close" size={13} color={palette.textSecondary} />
                </Pressable>
              ) : null}
            </View>

            {exceedsMax ? (
              <Text style={[styles.warnText, { color: palette.danger }]}>
                超过最大页数，确认后将自动跳转至末页（第 {totalPages} 页）
              </Text>
            ) : null}

            {/* Quick One-Tap Page Bubbles */}
            {quickPages.length > 1 ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.quickRow}
              >
                {quickPages.map((qp) => {
                  const isCurrent = qp.page === currentPage;
                  return (
                    <Pressable
                      key={`qp_${qp.page}`}
                      onPress={() => {
                        onClose();
                        onJump(qp.page);
                      }}
                      style={({ pressed }) => [
                        styles.quickBubble,
                        {
                          backgroundColor: isCurrent
                            ? palette.accent
                            : pressed
                              ? palette.glassKeyPressed
                              : palette.glassKeyBg,
                          borderColor: isCurrent ? palette.accent : palette.glassBorder,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.quickBubbleText,
                          { color: isCurrent ? palette.accentText : palette.text },
                        ]}
                      >
                        {qp.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            ) : null}

            {/* iOS Phone-Style 3x4 Circular Liquid Glass Dial Pad */}
            <View style={styles.keypad}>
              {DIAL_ROWS.map((row, ri) => (
                <View key={`row_${ri}`} style={styles.keypadRow}>
                  {row.map((key) => {
                    const isHome = key === 'HOME';
                    const isBack = key === 'BACK';
                    return (
                      <Pressable
                        key={key}
                        onPress={() => handleKeyPress(key)}
                        onLongPress={isBack ? () => setDigits('') : undefined}
                        style={({ pressed }) => [
                          styles.dialKey,
                          {
                            backgroundColor: pressed
                              ? palette.glassKeyPressed
                              : isHome || isBack
                                ? palette.surfaceAlt
                                : palette.glassKeyBg,
                            borderColor: palette.glassBorder,
                            transform: [{ scale: pressed ? 0.92 : 1 }],
                          },
                        ]}
                      >
                        <View
                          pointerEvents="none"
                          style={[styles.keySheen, { backgroundColor: palette.glassSheen }]}
                        />
                        {isBack ? (
                          <Ionicons
                            name="backspace-outline"
                            size={22}
                            color={digits ? palette.text : palette.textMuted}
                          />
                        ) : isHome ? (
                          <Text style={[styles.dialKeySub, { color: palette.textSecondary }]}>
                            首页
                          </Text>
                        ) : (
                          <Text style={[styles.dialKeyDigit, { color: palette.text }]}>
                            {key}
                          </Text>
                        )}
                      </Pressable>
                    );
                  })}
                </View>
              ))}
            </View>

            {/* Bottom Actions */}
            <View style={styles.footerRow}>
              <Pressable
                onPress={() => {
                  onClose();
                  onJump('e');
                }}
                style={({ pressed }) => [
                  styles.secondaryAction,
                  {
                    backgroundColor: pressed ? palette.glassKeyPressed : palette.glassKeyBg,
                    borderColor: palette.glassBorder,
                  },
                ]}
              >
                <Text style={[styles.secondaryActionText, { color: palette.textSecondary }]}>
                  末页 ({totalPages})
                </Text>
              </Pressable>

              <Pressable
                onPress={handleConfirm}
                style={({ pressed }) => [
                  styles.primaryAction,
                  {
                    backgroundColor: palette.accent,
                    opacity: pressed ? 0.88 : 1,
                    transform: [{ scale: pressed ? 0.97 : 1 }],
                  },
                ]}
              >
                <View
                  pointerEvents="none"
                  style={[styles.primarySheen, { backgroundColor: 'rgba(255,255,255,0.22)' }]}
                />
                <Ionicons name="paper-plane-outline" size={16} color={palette.accentText} />
                <Text style={[styles.primaryActionText, { color: palette.accentText }]}>
                  跳转第 {resolvedTarget} 页
                </Text>
              </Pressable>
            </View>
          </GlassSurface>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(10, 8, 6, 0.56)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 22,
  },
  cardHost: {
    width: '100%',
    maxWidth: 344,
  },
  glassCard: {
    width: '100%',
  },
  cardInner: {
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 20,
    gap: 14,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: {
    fontSize: 16.5,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  subtitle: {
    fontSize: 12,
    marginTop: 2,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  displayBox: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'center',
    borderRadius: 18,
    borderWidth: 1,
    paddingVertical: 11,
    paddingHorizontal: 16,
    gap: 6,
    position: 'relative',
  },
  displayPrefix: {
    fontSize: 13.5,
    fontWeight: '600',
  },
  displayNumber: {
    fontSize: 32,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
    letterSpacing: 1,
    minWidth: 36,
    textAlign: 'center',
  },
  clearChip: {
    position: 'absolute',
    right: 12,
    top: '50%',
    marginTop: -11,
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  warnText: {
    fontSize: 11.5,
    textAlign: 'center',
    marginTop: -8,
  },
  quickRow: {
    gap: 8,
    paddingVertical: 2,
    paddingHorizontal: 2,
  },
  quickBubble: {
    minWidth: 38,
    height: 32,
    paddingHorizontal: 11,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickBubbleText: {
    fontSize: 13,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  keypad: {
    gap: 11,
    alignItems: 'center',
    paddingVertical: 2,
  },
  keypadRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 18,
  },
  dialKey: {
    width: 64,
    height: 64,
    borderRadius: 32,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    position: 'relative',
  },
  keySheen: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: '46%',
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
  },
  dialKeyDigit: {
    fontSize: 25,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  dialKeySub: {
    fontSize: 13.5,
    fontWeight: '700',
  },
  footerRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 2,
  },
  secondaryAction: {
    height: 44,
    paddingHorizontal: 16,
    borderRadius: 22,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryActionText: {
    fontSize: 13,
    fontWeight: '700',
  },
  primaryAction: {
    flex: 1,
    height: 44,
    borderRadius: 22,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    overflow: 'hidden',
    position: 'relative',
  },
  primarySheen: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: '46%',
  },
  primaryActionText: {
    fontSize: 14,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
});
