import { Image as ExpoImage } from 'expo-image';
import React from 'react';
import { StyleSheet, View } from 'react-native';

import { SOLID_WALLPAPER_PRESETS } from '@/constants/ngaTheme';
import { CATGIRL_WALLPAPER_MAP } from '@/constants/wallpapers';
import { useApp } from '@/context/AppContext';

export function CatgirlBackdrop() {
  const { palette, isDark, backgroundPref } = useApp();

  if (backgroundPref.kind === 'preset') {
    const solid = SOLID_WALLPAPER_PRESETS.find((s) => s.id === backgroundPref.id);
    if (solid) {
      return (
        <View
          pointerEvents="none"
          style={[
            styles.root,
            { backgroundColor: isDark ? solid.darkColor : solid.lightColor },
          ]}
        />
      );
    }

    const assetSource =
      CATGIRL_WALLPAPER_MAP[backgroundPref.id] || CATGIRL_WALLPAPER_MAP['catgirl-street'];
    return (
      <View pointerEvents="none" style={styles.root}>
        <ExpoImage
          source={assetSource}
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

  return (
    <View pointerEvents="none" style={styles.root}>
      <ExpoImage
        source={{ uri: backgroundPref.uri }}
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
