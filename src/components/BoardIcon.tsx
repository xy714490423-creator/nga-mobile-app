import { Ionicons } from '@expo/vector-icons';
import { Image as ExpoImage } from 'expo-image';
import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { useApp } from '@/context/AppContext';
import { resolveBoardIconCandidates } from '@/services/ngaJson';

interface BoardIconProps {
  fid?: string | number;
  stid?: string | number;
  icon?: string;
  size?: number;
  borderRadius?: number;
  variant?: 'tile' | 'plain' | 'circle' | 'bare';
  tilePadding?: number;
}

export const BoardIcon = React.memo(function BoardIcon({
  fid,
  stid,
  icon,
  size = 44,
  borderRadius = 12,
  variant = 'plain',
  tilePadding = 5,
}: BoardIconProps) {
  const { palette } = useApp();
  const candidates = useMemo(
    () => resolveBoardIconCandidates(fid, stid, icon),
    [fid, stid, icon]
  );
  const candidatesKey = candidates.join('|');
  const [attemptState, setAttemptState] = useState<{ key: string; idx: number }>({
    key: candidatesKey,
    idx: 0,
  });

  useEffect(() => {
    setAttemptState((prev) =>
      prev.key === candidatesKey ? prev : { key: candidatesKey, idx: 0 }
    );
  }, [candidatesKey]);

  const attemptIdx = attemptState.key === candidatesKey ? attemptState.idx : 0;
  const activeUri = candidates[attemptIdx];
  const radius = variant === 'circle' ? size / 2 : borderRadius;
  const imgSize = variant === 'tile' ? Math.max(16, size - tilePadding * 2) : size;
  const imgRadius =
    variant === 'circle'
      ? imgSize / 2
      : variant === 'tile'
        ? Math.max(6, radius - 3)
        : variant === 'bare'
          ? radius
          : Math.max(3, radius - 1);

  return (
    <View
      style={[
        styles.wrap,
        {
          width: size,
          height: size,
          borderRadius: radius,
          backgroundColor:
            variant === 'bare'
              ? 'transparent'
              : variant === 'tile'
                ? palette.iconTileBg
                : palette.surfaceAlt,
          borderColor:
            variant === 'bare'
              ? 'transparent'
              : variant === 'tile'
                ? palette.glassBorder
                : palette.border,
          borderWidth: variant === 'bare' ? 0 : 1,
        },
      ]}
    >
      {variant === 'tile' ? (
        <View
          pointerEvents="none"
          style={[
            styles.tileSheen,
            {
              backgroundColor: palette.glassSheen,
              borderTopLeftRadius: radius,
              borderTopRightRadius: radius,
            },
          ]}
        />
      ) : null}
      {activeUri ? (
        <ExpoImage
          source={{
            uri: activeUri,
            headers: { Referer: 'https://bbs.nga.cn/' },
          }}
          style={{ width: imgSize, height: imgSize, borderRadius: imgRadius }}
          contentFit="contain"
          cachePolicy="memory-disk"
          transition={120}
          onError={() => {
            setAttemptState((prev) => {
              const current = prev.key === candidatesKey ? prev.idx : 0;
              const nextIdx = current + 1 < candidates.length ? current + 1 : candidates.length;
              return { key: candidatesKey, idx: nextIdx };
            });
          }}
        />
      ) : (
        <Ionicons
          name="paw"
          size={Math.round(imgSize * 0.54)}
          color={palette.gold}
        />
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  wrap: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    position: 'relative',
  },
  tileSheen: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: '44%',
  },
});
