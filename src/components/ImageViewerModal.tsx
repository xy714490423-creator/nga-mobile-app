import { Ionicons } from '@expo/vector-icons';
import { Image as ExpoImage } from 'expo-image';
import React, { useEffect, useMemo, useState } from 'react';
import {
  Linking,
  Modal,
  Pressable,
  SafeAreaView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { resolveImageCandidates } from '@/services/ngaJson';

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

  useEffect(() => {
    setCandIdx(0);
  }, [currentUrl, visible]);

  const activeSource = candidates[candIdx] || (currentUrl ? { uri: currentUrl } : null);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <SafeAreaView style={styles.backdrop}>
        <View style={styles.topBar}>
          <Text style={styles.counter}>
            {images.length > 0 ? `${safeIndex + 1} / ${images.length}` : ''}
          </Text>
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

        <Pressable style={styles.imageArea} onPress={onClose}>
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
        </Pressable>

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
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.95)',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  counter: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '600',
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
    paddingHorizontal: 8,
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
