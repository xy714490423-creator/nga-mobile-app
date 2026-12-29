import { Ionicons } from '@expo/vector-icons';
import { Image as ExpoImage } from 'expo-image';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Dimensions,
  type LayoutChangeEvent,
  Linking,
  Modal,
  Pressable,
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
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { isSafeHttpUrl, resolveImageCandidates } from '@/services/ngaJson';

const MIN_SCALE = 1;
const MAX_SCALE = 5;
const DOUBLE_TAP_SCALE = 2.6;

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function getFittedImageSize(
  stageW: number,
  stageH: number,
  natural: { width: number; height: number } | null
): { width: number; height: number } {
  if (!natural || natural.width <= 0 || natural.height <= 0 || stageW <= 0 || stageH <= 0) {
    return { width: stageW, height: stageH };
  }
  const imgAspect = natural.width / natural.height;
  const stageAspect = stageW / stageH;
  if (imgAspect > stageAspect) {
    return { width: stageW, height: stageW / imgAspect };
  }
  return { width: stageH * imgAspect, height: stageH };
}

function clampPanAxis(
  offset: number,
  scale: number,
  contentSize: number,
  viewportSize: number
): number {
  if (scale <= 1.01 || viewportSize <= 0 || contentSize <= 0) return 0;
  const scaledSize = contentSize * scale;
  const maxOffset = Math.max(0, (scaledSize - viewportSize) / 2);
  return clamp(offset, -maxOffset, maxOffset);
}

function getSafeExternalHttpUrl(rawUrl?: string | null): string | null {
  const trimmed = (rawUrl || '').trim();
  if (!/^https?:\/\//i.test(trimmed)) return null;
  const normalized = trimmed.replace(
    /^(https?):\/\//i,
    (_, proto: string) => `${proto.toLowerCase()}://`
  );
  return isSafeHttpUrl(normalized) ? normalized : null;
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
  const insets = useSafeAreaInsets();
  const safeIndex = images.length > 0 ? Math.max(0, Math.min(images.length - 1, currentIndex)) : 0;
  const currentUrl = images[safeIndex] || '';
  const candidates = useMemo(() => resolveImageCandidates(currentUrl), [currentUrl]);
  const [candIdx, setCandIdx] = useState(0);
  const [imgLoading, setImgLoading] = useState(Boolean(currentUrl));
  const [imgFailed, setImgFailed] = useState(false);
  const [retryTick, setRetryTick] = useState(0);
  const [isZoomed, setIsZoomed] = useState(false);

  const win = Dimensions.get('window');
  const stageSizeRef = useRef({ width: win.width, height: win.height });
  const naturalSizeRef = useRef<{ width: number; height: number } | null>(null);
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
    didPinchUpdate: false,
    panStartTx: 0,
    panStartTy: 0,
    panOriginX: 0,
    panOriginY: 0,
    panNeedsReanchor: false,
    isPinching: false,
    isPanning: false,
    didSwitchPage: false,
    lastTransformEndAt: 0,
  });

  const clampPanCoords = useCallback((tx: number, ty: number, scale: number) => {
    const { width, height } = stageSizeRef.current;
    const fitted = getFittedImageSize(width, height, naturalSizeRef.current);
    return {
      tx: clampPanAxis(tx, scale, fitted.width, width),
      ty: clampPanAxis(ty, scale, fitted.height, height),
    };
  }, []);

  const syncZoomIndicator = useCallback((nextScale: number) => {
    const zoomed = nextScale > 1.05;
    setIsZoomed((prev) => (prev === zoomed ? prev : zoomed));
  }, []);

  const applyTransformImmediate = useCallback(
    (scale: number, tx: number, ty: number) => {
      scaleAnim.stopAnimation();
      txAnim.stopAnimation();
      tyAnim.stopAnimation();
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
    setImgFailed(!currentUrl);
    setImgLoading(Boolean(currentUrl));
    setRetryTick(0);
    naturalSizeRef.current = null;
    const z = zoomRef.current;
    z.isPinching = false;
    z.isPanning = false;
    z.didSwitchPage = false;
    z.didPinchUpdate = false;
    z.panNeedsReanchor = false;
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
        z.didPinchUpdate = false;
        z.pinchInitialized = false;
        z.pinchStartScale = z.scale;
        z.pinchStartTx = z.tx;
        z.pinchStartTy = z.ty;
      },
      onActivate: () => {
        const z = zoomRef.current;
        z.isPinching = true;
        z.panNeedsReanchor = true;
        z.pinchInitialized = false;
        z.pinchStartScale = z.scale;
        z.pinchStartTx = z.tx;
        z.pinchStartTy = z.ty;
      },
      onUpdate: (e: { scale: number; focalX: number; focalY: number }) => {
        const z = zoomRef.current;
        z.isPinching = true;
        z.didPinchUpdate = true;
        z.panNeedsReanchor = true;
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
        const didUpdate = z.didPinchUpdate;
        z.isPinching = false;
        z.pinchInitialized = false;
        z.didPinchUpdate = false;
        if (!didUpdate) return;
        z.panNeedsReanchor = true;
        z.lastTransformEndAt = Date.now();
        if (z.scale <= 1.03) {
          z.panStartTx = 0;
          z.panStartTy = 0;
          animateToTransform(1, 0, 0);
        } else {
          const clampedScale = clamp(z.scale, MIN_SCALE, MAX_SCALE);
          const { tx: clampedTx, ty: clampedTy } = clampPanCoords(z.tx, z.ty, clampedScale);
          z.panStartTx = clampedTx;
          z.panStartTy = clampedTy;
          if (
            Math.abs(clampedScale - z.scale) > 0.005 ||
            Math.abs(clampedTx - z.tx) > 0.5 ||
            Math.abs(clampedTy - z.ty) > 0.5
          ) {
            animateToTransform(clampedScale, clampedTx, clampedTy);
          } else {
            applyTransformImmediate(clampedScale, clampedTx, clampedTy);
          }
        }
      },
    }),
    [animateToTransform, applyTransformImmediate, clampPanCoords]
  );

  const panConfig = useMemo(
    () => ({
      disableReanimated: true as const,
      runOnJS: true,
      minDistance: 8,
      maxPointers: 1,
      onBegin: () => {
        const z = zoomRef.current;
        z.isPanning = false;
        z.didSwitchPage = false;
        z.panNeedsReanchor = false;
        z.panStartTx = z.tx;
        z.panStartTy = z.ty;
        z.panOriginX = 0;
        z.panOriginY = 0;
      },
      onUpdate: (e: { translationX: number; translationY: number }) => {
        const z = zoomRef.current;
        if (z.isPinching) {
          z.panNeedsReanchor = true;
          return;
        }
        z.isPanning = true;
        if (z.panNeedsReanchor) {
          z.panNeedsReanchor = false;
          z.panStartTx = z.tx;
          z.panStartTy = z.ty;
          z.panOriginX = e.translationX;
          z.panOriginY = e.translationY;
        }
        const dx = e.translationX - z.panOriginX;
        const dy = e.translationY - z.panOriginY;

        if (z.scale > 1.02) {
          const { tx: nextTx, ty: nextTy } = clampPanCoords(
            z.panStartTx + dx,
            z.panStartTy + dy,
            z.scale
          );
          applyTransformImmediate(z.scale, nextTx, nextTy);
        } else if (navStateRef.current.count > 1 && Math.abs(dx) > Math.abs(dy)) {
          // Subtle horizontal follow feedback when swiping between multi-image gallery items at 1x
          txAnim.setValue(dx * 0.35);
        }
      },
      onDeactivate: (e: { canceled: boolean; translationX: number; velocityX: number }) => {
        const z = zoomRef.current;
        if (e.canceled || z.isPinching || z.scale > 1.02) return;
        const { safeIndex: idx, count, onChangeIndex: change } = navStateRef.current;
        const dx = e.translationX - z.panOriginX;
        if (count > 1) {
          const isNext = dx <= -56 || (dx <= -28 && e.velocityX <= -350);
          const isPrev = dx >= 56 || (dx >= 28 && e.velocityX >= 350);
          if (isNext && idx < count - 1) {
            z.didSwitchPage = true;
            z.lastTransformEndAt = Date.now();
            applyTransformImmediate(1, 0, 0);
            change(idx + 1);
            return;
          }
          if (isPrev && idx > 0) {
            z.didSwitchPage = true;
            z.lastTransformEndAt = Date.now();
            applyTransformImmediate(1, 0, 0);
            change(idx - 1);
            return;
          }
        }
      },
      onFinalize: () => {
        const z = zoomRef.current;
        const wasPanning = z.isPanning;
        z.isPanning = false;
        if (z.didSwitchPage) {
          z.didSwitchPage = false;
          return;
        }
        if (!wasPanning) return;
        z.lastTransformEndAt = Date.now();
        if (z.isPinching) return;
        if (z.scale <= 1.02) {
          animateToTransform(1, 0, 0);
          return;
        }
        const { tx: clampedTx, ty: clampedTy } = clampPanCoords(z.tx, z.ty, z.scale);
        z.panStartTx = clampedTx;
        z.panStartTy = clampedTy;
        if (Math.abs(clampedTx - z.tx) > 0.5 || Math.abs(clampedTy - z.ty) > 0.5) {
          animateToTransform(z.scale, clampedTx, clampedTy);
        }
      },
    }),
    [animateToTransform, applyTransformImmediate, clampPanCoords, txAnim]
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
        if (z.isPinching || z.isPanning) return;
        const { width, height } = stageSizeRef.current;
        if (z.scale > 1.08) {
          animateToTransform(1, 0, 0);
        } else {
          const fx = e.x - width / 2;
          const fy = e.y - height / 2;
          const { tx: targetTx, ty: targetTy } = clampPanCoords(
            -fx * (DOUBLE_TAP_SCALE - 1),
            -fy * (DOUBLE_TAP_SCALE - 1),
            DOUBLE_TAP_SCALE
          );
          animateToTransform(DOUBLE_TAP_SCALE, targetTx, targetTy);
        }
      },
    }),
    [animateToTransform, clampPanCoords]
  );

  const singleTapConfig = useMemo(
    () => ({
      disableReanimated: true as const,
      runOnJS: true,
      numberOfTaps: 1,
      maxDuration: 260,
      maxDistance: 14,
      onDeactivate: (e: { canceled: boolean }) => {
        if (e.canceled) return;
        const z = zoomRef.current;
        if (z.isPinching || z.isPanning) return;
        if (Date.now() - z.lastTransformEndAt < 260) return;
        if (z.scale <= 1.05) {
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
  const viewerGesture = useExclusiveGestures(transformComposed, tapComposed);

  const activeSource = candidates[candIdx] || (currentUrl ? { uri: currentUrl } : null);
  const safeOpenUrl = useMemo(
    () => getSafeExternalHttpUrl(activeSource?.uri || currentUrl),
    [activeSource?.uri, currentUrl]
  );

  const handleRetryImage = useCallback(() => {
    if (!currentUrl) return;
    setCandIdx(0);
    setImgFailed(false);
    setImgLoading(true);
    setRetryTick((n) => n + 1);
  }, [currentUrl]);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <GestureHandlerRootView style={styles.modalRoot}>
        <View
          style={[
            styles.backdrop,
            {
              paddingTop: insets.top,
              paddingBottom: insets.bottom,
            },
          ]}
        >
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
              {safeOpenUrl ? (
                <Pressable
                  onPress={() => {
                    const target = getSafeExternalHttpUrl(safeOpenUrl);
                    if (target) Linking.openURL(target).catch(() => undefined);
                  }}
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

          <View style={styles.stageContainer}>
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
                  {activeSource && !imgFailed ? (
                    <ExpoImage
                      key={`${activeSource.uri}_${candIdx}_${retryTick}`}
                      source={activeSource}
                      style={styles.fullImage}
                      contentFit="contain"
                      cachePolicy="memory-disk"
                      onLoad={(e) => {
                        setImgLoading(false);
                        setImgFailed(false);
                        const w = e.source?.width;
                        const h = e.source?.height;
                        if (w && h) {
                          naturalSizeRef.current = { width: w, height: h };
                        }
                      }}
                      onError={() => {
                        if (candIdx + 1 < candidates.length) {
                          setCandIdx((prev) => prev + 1);
                        } else {
                          setImgLoading(false);
                          setImgFailed(true);
                        }
                      }}
                    />
                  ) : null}
                </Animated.View>
              </View>
            </GestureDetector>

            {imgLoading && !imgFailed ? (
              <View pointerEvents="none" style={styles.statusOverlay}>
                <ActivityIndicator size="large" color="#FFFFFF" />
                <Text style={styles.statusText}>正在加载原图…</Text>
              </View>
            ) : null}

            {imgFailed || !activeSource ? (
              <View pointerEvents="box-none" style={styles.statusOverlay}>
                <View style={styles.errorCard}>
                  <Ionicons name="image-outline" size={34} color="rgba(255,255,255,0.75)" />
                  <Text style={styles.statusText}>
                    {currentUrl ? '图片加载失败' : '暂无可预览的图片'}
                  </Text>
                  {currentUrl ? (
                    <Pressable onPress={handleRetryImage} style={styles.retryBtn}>
                      <Ionicons name="refresh-outline" size={16} color="#FFFFFF" />
                      <Text style={styles.retryBtnText}>重试加载</Text>
                    </Pressable>
                  ) : null}
                </View>
              </View>
            ) : null}
          </View>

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
        </View>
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
  stageContainer: {
    flex: 1,
    position: 'relative',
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
  statusOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  errorCard: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    paddingHorizontal: 24,
    paddingVertical: 20,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.10)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
  },
  statusText: {
    color: 'rgba(255,255,255,0.86)',
    fontSize: 13.5,
    fontWeight: '600',
  },
  retryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.20)',
  },
  retryBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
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
