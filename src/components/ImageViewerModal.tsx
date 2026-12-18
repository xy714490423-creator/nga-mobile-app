import { Ionicons } from '@expo/vector-icons';
import { Image as ExpoImage } from 'expo-image';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Dimensions,
  type LayoutChangeEvent,
  Linking,
  Modal,
  Pressable,
  SafeAreaView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  GestureDetector,
  GestureHandlerRootView,
  useExclusiveGestures,
  usePanGesture,
  usePinchGesture,
  useSimultaneousGestures,
  useTapGesture,
} from 'react-native-gesture-handler';

import { resolveImageCandidates } from '@/services/ngaJson';

const MIN_SCALE = 1;
const MAX_SCALE = 5;
const DOUBLE_TAP_SCALE = 2.6;

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function clampPan(offset: number, scale: number, viewportSize: number): number {
  if (scale <= 1.01 || viewportSize <= 0) return 0;
  const maxOffset = ((scale - 1) * viewportSize) / 2;
  return clamp(offset, -maxOffset, maxOffset);
}

interface ImageViewerModalProps {
  visible: boolean;
  images: string[];
  currentIndex: number;
  onChangeIndex: (index: number) => void;
  onClose: () => void;
}

export function ImageViewerModal({
  visible,
  images,
  currentIndex,
  onChangeIndex,
  onClose,
}: ImageViewerModalProps) {
  const safeIndex = Math.max(0, Math.min(images.length - 1, currentIndex));
  const currentUrl = images[safeIndex] || '';
  const candidates = useMemo(() => resolveImageCandidates(currentUrl), [currentUrl]);
  const [candIdx, setCandIdx] = useState(0);
  const [isZoomed, setIsZoomed] = useState(false);

  const win = Dimensions.get('window');
  const stageSizeRef = useRef({ width: win.width, height: win.height });
  const navStateRef = useRef({ safeIndex, count: images.length, onChangeIndex });
  navStateRef.current = { safeIndex, count: images.length, onChangeIndex };

  const scaleAnim = useRef(new Animated.Value(1)).current;
  const txAnim = useRef(new Animated.Value(0)).current;
  const tyAnim = useRef(new Animated.Value(0)).current;

  const zoomRef = useRef({
    scale: 1,
    tx: 0,
    ty: 0,
    pinchStartScale: 1,
    pinchStartTx: 0,
    pinchStartTy: 0,
    pinchStartFx: 0,
    pinchStartFy: 0,
    pinchInitialized: false,
    panStartTx: 0,
    panStartTy: 0,
    isPinching: false,
  });

  const syncZoomIndicator = useCallback((nextScale: number) => {
    const zoomed = nextScale > 1.05;
    setIsZoomed((prev) => (prev === zoomed ? prev : zoomed));
  }, []);

  const applyTransformImmediate = useCallback(
    (scale: number, tx: number, ty: number) => {
      zoomRef.current.scale = scale;
      zoomRef.current.tx = tx;
      zoomRef.current.ty = ty;
      scaleAnim.setValue(scale);
      txAnim.setValue(tx);
      tyAnim.setValue(ty);
      syncZoomIndicator(scale);
    },
    [scaleAnim, syncZoomIndicator, txAnim, tyAnim]
  );

  const animateToTransform = useCallback(
    (scale: number, tx: number, ty: number) => {
      zoomRef.current.scale = scale;
      zoomRef.current.tx = tx;
      zoomRef.current.ty = ty;
      syncZoomIndicator(scale);
      Animated.parallel([
        Animated.spring(scaleAnim, {
          toValue: scale,
          useNativeDriver: true,
          friction: 8,
          tension: 75,
        }),
        Animated.spring(txAnim, {
          toValue: tx,
          useNativeDriver: true,
          friction: 8,
          tension: 75,
        }),
        Animated.spring(tyAnim, {
          toValue: ty,
          useNativeDriver: true,
          friction: 8,
          tension: 75,
        }),
      ]).start();
    },
    [scaleAnim, syncZoomIndicator, txAnim, tyAnim]
  );

  const resetZoom = useCallback(
    (animated = true) => {
      if (animated) {
        animateToTransform(1, 0, 0);
      } else {
        applyTransformImmediate(1, 0, 0);
      }
    },
    [animateToTransform, applyTransformImmediate]
  );

  useEffect(() => {
    setCandIdx(0);
    resetZoom(false);
  }, [currentUrl, visible, safeIndex, resetZoom]);

  const onStageLayout = useCallback((e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    if (width > 0 && height > 0) {
      stageSizeRef.current = { width, height };
    }
  }, []);

  const pinchConfig = useMemo(
    () => ({
      disableReanimated: true as const,
      runOnJS: true,
      onBegin: () => {
        const z = zoomRef.current;
        z.isPinching = true;
        z.pinchInitialized = false;
        z.pinchStartScale = z.scale;
        z.pinchStartTx = z.tx;
        z.pinchStartTy = z.ty;
      },
      onUpdate: (e: { scale: number; focalX: number; focalY: number }) => {
        const z = zoomRef.current;
        const { width, height } = stageSizeRef.current;
        const cx = width / 2;
        const cy = height / 2;
        const fx = e.focalX - cx;
        const fy = e.focalY - cy;

        if (!z.pinchInitialized) {
          z.pinchInitialized = true;
          z.pinchStartFx = fx;
          z.pinchStartFy = fy;
        }

        const nextScale = clamp(z.pinchStartScale * e.scale, 0.72, MAX_SCALE * 1.12);
        const ratio = nextScale / Math.max(0.1, z.pinchStartScale);
        const nextTx = fx - ratio * (z.pinchStartFx - z.pinchStartTx);
        const nextTy = fy - ratio * (z.pinchStartFy - z.pinchStartTy);
        applyTransformImmediate(nextScale, nextTx, nextTy);
      },
      onFinalize: () => {
        const z = zoomRef.current;
        z.isPinching = false;
        z.pinchInitialized = false;
        const { width, height } = stageSizeRef.current;
        if (z.scale <= 1.03) {
          animateToTransform(1, 0, 0);
        } else {
          const clampedScale = clamp(z.scale, MIN_SCALE, MAX_SCALE);
          const clampedTx = clampPan(z.tx, clampedScale, width);
          const clampedTy = clampPan(z.ty, clampedScale, height);
          animateToTransform(clampedScale, clampedTx, clampedTy);
        }
      },
    }),
    [animateToTransform, applyTransformImmediate]
  );

  const panConfig = useMemo(
    () => ({
      disableReanimated: true as const,
      runOnJS: true,
      minDistance: 8,
      onBegin: () => {
        const z = zoomRef.current;
        z.panStartTx = z.tx;
        z.panStartTy = z.ty;
      },
      onUpdate: (e: { translationX: number; translationY: number }) => {
        const z = zoomRef.current;
        if (z.isPinching) return;
        if (z.scale > 1.02) {
          const { width, height } = stageSizeRef.current;
          const nextTx = clampPan(z.panStartTx + e.translationX, z.scale, width);
          const nextTy = clampPan(z.panStartTy + e.translationY, z.scale, height);
          applyTransformImmediate(z.scale, nextTx, nextTy);
        } else if (navStateRef.current.count > 1 && Math.abs(e.translationX) > Math.abs(e.translationY)) {
          // Subtle horizontal follow feedback when swiping between multi-image gallery items at 1x
          txAnim.setValue(e.translationX * 0.35);
        }
      },
      onDeactivate: (e: { canceled: boolean; translationX: number; velocityX: number }) => {
        const z = zoomRef.current;
        if (e.canceled || z.isPinching || z.scale > 1.02) return;
        const { safeIndex: idx, count, onChangeIndex: change } = navStateRef.current;
        if (count > 1) {
          const isNext = e.translationX <= -56 || (e.translationX <= -28 && e.velocityX <= -350);
          const isPrev = e.translationX >= 56 || (e.translationX >= 28 && e.velocityX >= 350);
          if (isNext && idx < count - 1) {
            txAnim.setValue(0);
            change(idx + 1);
            return;
          }
          if (isPrev && idx > 0) {
            txAnim.setValue(0);
            change(idx - 1);
            return;
          }
        }
      },
      onFinalize: () => {
        const z = zoomRef.current;
        if (z.isPinching) return;
        if (z.scale <= 1.02) {
          animateToTransform(1, 0, 0);
          return;
        }
        const { width, height } = stageSizeRef.current;
        const clampedTx = clampPan(z.tx, z.scale, width);
        const clampedTy = clampPan(z.ty, z.scale, height);
        if (clampedTx !== z.tx || clampedTy !== z.ty) {
          animateToTransform(z.scale, clampedTx, clampedTy);
        }
      },
    }),
    [animateToTransform, applyTransformImmediate, txAnim]
  );

  const doubleTapConfig = useMemo(
    () => ({
      disableReanimated: true as const,
      runOnJS: true,
      numberOfTaps: 2,
      maxDelay: 250,
      maxDistance: 28,
      onDeactivate: (e: { canceled: boolean; x: number; y: number }) => {
        if (e.canceled) return;
        const z = zoomRef.current;
        const { width, height } = stageSizeRef.current;
        if (z.scale > 1.08) {
          animateToTransform(1, 0, 0);
        } else {
          const fx = e.x - width / 2;
          const fy = e.y - height / 2;
          const targetTx = clampPan(-fx * (DOUBLE_TAP_SCALE - 1), DOUBLE_TAP_SCALE, width);
          const targetTy = clampPan(-fy * (DOUBLE_TAP_SCALE - 1), DOUBLE_TAP_SCALE, height);
          animateToTransform(DOUBLE_TAP_SCALE, targetTx, targetTy);
        }
      },
    }),
    [animateToTransform]
  );

  const singleTapConfig = useMemo(
    () => ({
      disableReanimated: true as const,
      runOnJS: true,
      numberOfTaps: 1,
      maxDuration: 260,
      maxDistance: 16,
      onDeactivate: (e: { canceled: boolean }) => {
        if (e.canceled) return;
        if (zoomRef.current.scale <= 1.05) {
          onClose();
        }
      },
    }),
    [onClose]
  );

  const pinchGesture = usePinchGesture(pinchConfig);
  const panGesture = usePanGesture(panConfig);
  const doubleTapGesture = useTapGesture(doubleTapConfig);
  const singleTapGesture = useTapGesture(singleTapConfig);
  const tapComposed = useExclusiveGestures(doubleTapGesture, singleTapGesture);
  const transformComposed = useSimultaneousGestures(pinchGesture, panGesture);
  const viewerGesture = useSimultaneousGestures(transformComposed, tapComposed);

  const activeSource = candidates[candIdx] || (currentUrl ? { uri: currentUrl } : null);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <GestureHandlerRootView style={styles.modalRoot}>
        <SafeAreaView style={styles.backdrop}>
          <View style={styles.topBar}>
            <View style={styles.topLeft}>
              <Text style={styles.counter}>
                {images.length > 0 ? `${safeIndex + 1} / ${images.length}` : ''}
              </Text>
              {isZoomed ? (
                <Pressable onPress={() => resetZoom(true)} style={styles.resetPill} hitSlop={8}>
                  <Ionicons name="contract-outline" size={14} color="#FFFFFF" />
                  <Text style={styles.resetText}>还原</Text>
                </Pressable>
              ) : null}
            </View>
            <View style={styles.topActions}>
              {currentUrl ? (
                <Pressable
                  onPress={() => Linking.openURL(currentUrl).catch(() => undefined)}
                  style={styles.iconBtn}
                >
                  <Ionicons name="open-outline" size={22} color="#FFFFFF" />
                </Pressable>
              ) : null}
              <Pressable onPress={onClose} style={styles.iconBtn}>
                <Ionicons name="close" size={24} color="#FFFFFF" />
              </Pressable>
            </View>
          </View>

          <GestureDetector gesture={viewerGesture}>
            <View style={styles.imageArea} onLayout={onStageLayout} collapsable={false}>
              <Animated.View
                style={[
                  styles.animatedStage,
                  {
                    transform: [
                      { translateX: txAnim },
                      { translateY: tyAnim },
                      { scale: scaleAnim },
                    ],
                  },
                ]}
              >
                {activeSource ? (
                  <ExpoImage
                    key={`${activeSource.uri}_${candIdx}`}
                    source={activeSource}
                    style={styles.fullImage}
                    contentFit="contain"
                    cachePolicy="memory-disk"
                    onError={() => {
                      if (candIdx + 1 < candidates.length) {
                        setCandIdx((prev) => prev + 1);
                      }
                    }}
                  />
                ) : null}
              </Animated.View>
            </View>
          </GestureDetector>

          {images.length > 1 ? (
            <View style={styles.bottomBar}>
              <Pressable
                disabled={safeIndex <= 0}
                onPress={() => onChangeIndex(safeIndex - 1)}
                style={[styles.navBtn, safeIndex <= 0 && styles.navBtnDisabled]}
              >
                <Ionicons name="chevron-back" size={20} color="#FFFFFF" />
                <Text style={styles.navText}>上一张</Text>
              </Pressable>
              <Pressable
                disabled={safeIndex >= images.length - 1}
                onPress={() => onChangeIndex(safeIndex + 1)}
                style={[
                  styles.navBtn,
                  safeIndex >= images.length - 1 && styles.navBtnDisabled,
                ]}
              >
                <Text style={styles.navText}>下一张</Text>
                <Ionicons name="chevron-forward" size={20} color="#FFFFFF" />
              </Pressable>
            </View>
          ) : null}
        </SafeAreaView>
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalRoot: {
    flex: 1,
  },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.95)',
    overflow: 'hidden',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    zIndex: 10,
  },
  topLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  counter: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '600',
  },
  resetPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.18)',
  },
  resetText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  topActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  iconBtn: {
    padding: 8,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  imageArea: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  animatedStage: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  fullImage: {
    width: '100%',
    height: '100%',
  },
  bottomBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 24,
    paddingVertical: 16,
    zIndex: 10,
  },
  navBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.16)',
  },
  navBtnDisabled: {
    opacity: 0.35,
  },
  navText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '600',
  },
});
