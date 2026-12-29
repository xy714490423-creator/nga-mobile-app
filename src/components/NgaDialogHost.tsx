import { Ionicons } from '@expo/vector-icons';
import React, { useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  Animated,
  BackHandler,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';

import { getCardShadow } from '@/constants/ngaTheme';
import { ANDROID_SAFE_TEXT_PROPS } from '@/constants/textSafety';
import { useApp } from '@/context/AppContext';
import {
  dismissNgaDialog,
  inferDialogTone,
  isNgaDialogOpen,
  resolveBackdropDismissButton,
  settleNgaDialogDismiss,
  subscribeNgaDialog,
  type NgaDialogItem,
  type NormalizedNgaDialogButton,
} from '@/services/ngaDialog';

export function useIsNgaDialogOpen(): boolean {
  const [open, setOpen] = useState<boolean>(() => isNgaDialogOpen());

  useEffect(() => {
    return subscribeNgaDialog((next) => {
      setOpen(Boolean(next));
    });
  }, []);

  return open;
}

export function NgaDialogHost() {
  const { palette } = useApp();
  const safeInsets = useContext(SafeAreaInsetsContext) ?? {
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
  };
  const [current, setCurrent] = useState<NgaDialogItem | null>(null);
  const currentRef = useRef<NgaDialogItem | null>(null);
  currentRef.current = current;

  const handledDialogIdRef = useRef<number | null>(null);
  const mountedRef = useRef(true);
  const pendingTimersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());

  const scaleAnim = useRef(new Animated.Value(0.92)).current;
  const opacityAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      for (const timer of pendingTimersRef.current) {
        clearTimeout(timer);
      }
      pendingTimersRef.current.clear();
    };
  }, []);

  useEffect(() => {
    return subscribeNgaDialog((next) => {
      if (mountedRef.current) {
        setCurrent(next);
      }
    });
  }, []);

  const currentId = current?.id ?? null;

  useEffect(() => {
    if (currentId === null) return;
    // Dismiss active soft keyboard immediately so action buttons are never obscured
    Keyboard.dismiss();
    scaleAnim.setValue(0.92);
    opacityAnim.setValue(0);
    const anim = Animated.parallel([
      Animated.spring(scaleAnim, {
        toValue: 1,
        stiffness: 340,
        damping: 24,
        mass: 0.72,
        useNativeDriver: true,
      }),
      Animated.timing(opacityAnim, {
        toValue: 1,
        duration: 160,
        useNativeDriver: true,
      }),
    ]);
    anim.start();
    return () => {
      anim.stop();
    };
  }, [currentId, opacityAnim, scaleAnim]);

  const handleSelectButton = useCallback(
    (dialogId: number, btn?: NormalizedNgaDialogButton) => {
      const active = currentRef.current;
      if (!active || active.id !== dialogId) return;
      // Synchronous idempotent lock per dialogId: rapid multi-tap cannot re-run onPress or swallow next dialog
      if (handledDialogIdRef.current === dialogId) return;
      handledDialogIdRef.current = dialogId;

      const popped = dismissNgaDialog(dialogId, { silent: true });
      if (!popped) return;

      const timer = setTimeout(() => {
        pendingTimersRef.current.delete(timer);
        if (!mountedRef.current) return;
        try {
          btn?.onPress?.();
        } catch {
          // Isolate button callback errors
        }
        settleNgaDialogDismiss(popped);
      }, 24);
      pendingTimersRef.current.add(timer);
    },
    []
  );

  const handleBackdropOrBack = useCallback(() => {
    const active = currentRef.current;
    if (!active || !active.cancelable) return;
    // Only invoke an explicit `style === 'cancel'` button on backdrop/back dismiss;
    // never forcibly run a non-cancel primary button's onPress (e.g. single ['去登录'] button)
    const cancelBtn = resolveBackdropDismissButton(active);
    handleSelectButton(active.id, cancelBtn);
  }, [handleSelectButton]);

  useEffect(() => {
    if (currentId === null) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      handleBackdropOrBack();
      return true;
    });
    return () => sub.remove();
  }, [currentId, handleBackdropOrBack]);

  if (!current) return null;

  const tone = inferDialogTone(current.title);
  const iconName: keyof typeof Ionicons.glyphMap =
    tone === 'success'
      ? 'checkmark-circle'
      : tone === 'danger'
        ? 'alert-circle'
        : tone === 'warning'
          ? 'sparkles'
          : 'compass';
  const iconColor =
    tone === 'success'
      ? palette.success
      : tone === 'danger'
        ? palette.danger
        : tone === 'warning'
          ? palette.gold
          : palette.accent;
  const iconBg =
    tone === 'success'
      ? palette.successSoft
      : tone === 'danger'
        ? palette.dangerSoft
        : tone === 'warning'
          ? palette.goldSoft
          : palette.accentSoft;

  const cardBg = palette.isDark ? 'rgba(28, 24, 34, 0.96)' : 'rgba(244, 238, 229, 0.97)';
  const cardBorder = palette.isDark ? palette.glassBorder : palette.glassRim;

  // Order 2-button dialogs with cancel on the left and primary/destructive on the right
  const isTwoHorizontal =
    current.buttons.length === 2 && current.buttons.every((b) => b.text.length <= 7);
  const orderedButtons = isTwoHorizontal
    ? [...current.buttons].sort((a, b) =>
        a.style === 'cancel' ? -1 : b.style === 'cancel' ? 1 : 0
      )
    : current.buttons;

  return (
    <View
      style={styles.overlayRoot}
      pointerEvents="auto"
      collapsable={false}
      accessibilityViewIsModal
    >
      <Animated.View style={[styles.backdrop, { opacity: opacityAnim }]}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={handleBackdropOrBack}
          accessible={false}
        />

        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          pointerEvents="box-none"
          style={[
            styles.keyboardWrap,
            {
              paddingTop: Math.max(20, safeInsets.top + 12),
              paddingBottom: Math.max(20, safeInsets.bottom + 12),
              paddingLeft: Math.max(28, safeInsets.left + 20),
              paddingRight: Math.max(28, safeInsets.right + 20),
            },
          ]}
        >
          {/* Independent touch-swallow wrapper so taps on card title/whitespace never fall through to backdrop on Android */}
          <Pressable
            onPress={() => undefined}
            accessible={false}
            style={styles.cardTouchGuard}
          >
            <Animated.View
              style={[
                styles.dialogCard,
                getCardShadow(palette, 'glass'),
                {
                  backgroundColor: cardBg,
                  borderColor: cardBorder,
                  transform: [{ scale: scaleAnim }],
                },
              ]}
            >
              {/* Liquid Glass Sheen & Specular Rim */}
              <View
                pointerEvents="none"
                style={[styles.sheen, { backgroundColor: palette.glassSheen }]}
              />
              <View
                pointerEvents="none"
                style={[styles.topSpecular, { backgroundColor: palette.glassTopHighlight }]}
              />

              <View style={styles.headerRow}>
                <View style={[styles.iconBadge, { backgroundColor: iconBg }]}>
                  <Ionicons name={iconName} size={20} color={iconColor} />
                </View>
                <Text
                  {...ANDROID_SAFE_TEXT_PROPS}
                  style={[styles.titleText, { color: palette.text }]}
                  numberOfLines={2}
                >
                  {current.title}
                </Text>
              </View>

              {current.message ? (
                <ScrollView
                  style={styles.msgScroll}
                  showsVerticalScrollIndicator={false}
                  bounces={false}
                >
                  <Text
                    {...ANDROID_SAFE_TEXT_PROPS}
                    style={[styles.messageText, { color: palette.textSecondary }]}
                  >
                    {current.message}
                  </Text>
                </ScrollView>
              ) : null}

              <View style={[styles.btnContainer, isTwoHorizontal ? styles.btnRow : styles.btnCol]}>
                {orderedButtons.map((btn, idx) => {
                  const isCancel = btn.style === 'cancel';
                  const isDestructive = btn.style === 'destructive';
                  const bg = isCancel
                    ? palette.surfaceAlt
                    : isDestructive
                      ? palette.danger
                      : palette.accent;
                  const borderCol = isCancel
                    ? palette.border
                    : isDestructive
                      ? palette.danger
                      : palette.accent;
                  const fg = isCancel ? palette.textSecondary : '#FFFFFF';

                  return (
                    <Pressable
                      key={`dlg_btn_${current.id}_${idx}`}
                      onPress={() => handleSelectButton(current.id, btn)}
                      style={({ pressed }) => [
                        styles.actionBtn,
                        isTwoHorizontal && styles.actionBtnFlex,
                        {
                          backgroundColor: bg,
                          borderColor: borderCol,
                          opacity: pressed ? 0.8 : 1,
                        },
                      ]}
                    >
                      <Text
                        {...ANDROID_SAFE_TEXT_PROPS}
                        style={[
                          styles.actionBtnText,
                          { color: fg, fontWeight: isCancel ? '600' : '700' },
                        ]}
                        numberOfLines={1}
                      >
                        {btn.text}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </Animated.View>
          </Pressable>
        </KeyboardAvoidingView>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlayRoot: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 99999,
    elevation: 99999,
  },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(10, 8, 13, 0.52)',
  },
  keyboardWrap: {
    flex: 1,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTouchGuard: {
    width: '100%',
    maxWidth: 348,
  },
  dialogCard: {
    width: '100%',
    borderRadius: 24,
    borderWidth: 1,
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 18,
    overflow: 'hidden',
    position: 'relative',
    gap: 13,
  },
  sheen: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: '38%',
  },
  topSpecular: {
    position: 'absolute',
    top: 0,
    left: 18,
    right: 18,
    height: 1,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  iconBadge: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleText: {
    flex: 1,
    fontSize: 16.5,
    fontWeight: '800',
    lineHeight: 22,
  },
  msgScroll: {
    maxHeight: 220,
  },
  messageText: {
    fontSize: 14,
    lineHeight: 21,
  },
  btnContainer: {
    marginTop: 3,
    gap: 10,
  },
  btnRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  btnCol: {
    flexDirection: 'column',
  },
  actionBtn: {
    minHeight: 41,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionBtnFlex: {
    flex: 1,
  },
  actionBtnText: {
    fontSize: 14,
  },
});
