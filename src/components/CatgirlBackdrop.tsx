import { Image as ExpoImage } from 'expo-image';
import React from 'react';
import { StyleSheet, View } from 'react-native';

import { useApp } from '@/context/AppContext';

const CATGIRL_WALLPAPER = require('../../assets/images/catgirl-bg.jpg');

export function CatgirlBackdrop() {
  const { palette } = useApp();

  return (
    <View pointerEvents="none" style={styles.root}>
      <ExpoImage
        source={CATGIRL_WALLPAPER}
        style={styles.image}
        contentFit="cover"
        contentPosition="center"
        priority="high"
        cachePolicy="memory-disk"
      />
      <View style={[styles.veil, { backgroundColor: palette.wallpaperOverlay }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 0,
  },
  image: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  veil: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
});
