import { Image as ExpoImage } from 'expo-image';
import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { SOLID_WALLPAPER_PRESETS } from '@/constants/ngaTheme';
import { CATGIRL_WALLPAPER_MAP } from '@/constants/wallpapers';
import { useApp } from '@/context/AppContext';

const DEFAULT_LIGHT_BG = '#EFE5D1';
const DEFAULT_DARK_BG = '#131110';

export const CatgirlBackdrop = React.memo(function CatgirlBackdrop() {
  const { palette, isDark, backgroundPref } = useApp();
  const [failedCustomUri, setFailedCustomUri] = useState<string | null>(null);

  const customUri = backgroundPref.kind === 'custom' ? backgroundPref.uri : null;
  useEffect(() => {
    if (!customUri || failedCustomUri !== customUri) {
      setFailedCustomUri(null);
    }
  }, [customUri, failedCustomUri]);

  const fallbackSolidBg = isDark ? DEFAULT_DARK_BG : DEFAULT_LIGHT_BG;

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
      <View pointerEvents="none" style={[styles.root, { backgroundColor: fallbackSolidBg }]}>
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

  const usePresetFallback = !customUri || failedCustomUri === customUri;

  return (
    <View pointerEvents="none" style={[styles.root, { backgroundColor: fallbackSolidBg }]}>
      <ExpoImage
        source={
          usePresetFallback
            ? CATGIRL_WALLPAPER_MAP['catgirl-street']
            : { uri: customUri }
        }
        style={styles.image}
        contentFit="cover"
        contentPosition="center"
        priority="high"
        cachePolicy="memory-disk"
        onError={() => {
          if (!usePresetFallback && customUri) {
            setFailedCustomUri(customUri);
          }
        }}
      />
      <View style={[styles.veil, { backgroundColor: palette.wallpaperOverlay }]} />
    </View>
  );
});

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
