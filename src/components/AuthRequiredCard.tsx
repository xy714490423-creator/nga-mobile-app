import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { getCardShadow } from '../constants/ngaTheme';
import { ANDROID_SAFE_TEXT_PROPS } from '../constants/textSafety';
import { useApp } from '../context/AppContext';

interface AuthRequiredCardProps {
  title: string;
  description: string;
  iconName?: keyof typeof Ionicons.glyphMap;
}

export function AuthRequiredCard({
  title,
  description,
  iconName = 'lock-closed-outline',
}: AuthRequiredCardProps) {
  const { palette } = useApp();
  const router = useRouter();

  return (
    <View style={[styles.container, { backgroundColor: palette.background }]}>
      <View
        style={[
          styles.card,
          getCardShadow(palette, 'md'),
          { backgroundColor: palette.card, borderColor: palette.border },
        ]}
      >
        <View style={[styles.iconWrap, { backgroundColor: palette.accentSoft }]}>
          <Ionicons name={iconName} size={32} color={palette.accent} />
        </View>
        <Text {...ANDROID_SAFE_TEXT_PROPS} style={[styles.title, { color: palette.text }]}>
          {title}
        </Text>
        <Text {...ANDROID_SAFE_TEXT_PROPS} style={[styles.desc, { color: palette.textSecondary }]}>
          {description}
        </Text>
        <Pressable
          onPress={() => router.push('/login')}
          style={({ pressed }) => [
            styles.btn,
            { backgroundColor: palette.accent, opacity: pressed ? 0.85 : 1 },
          ]}
        >
          <Ionicons name="log-in-outline" size={18} color={palette.accentText} />
          <Text {...ANDROID_SAFE_TEXT_PROPS} style={[styles.btnText, { color: palette.accentText }]}>
            立即登录 NGA 账号
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  card: {
    width: '100%',
    maxWidth: 380,
    borderRadius: 16,
    borderWidth: 1,
    padding: 24,
    alignItems: 'center',
    gap: 12,
  },
  iconWrap: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
    textAlign: 'center',
  },
  desc: {
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
  btn: {
    marginTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 10,
  },
  btnText: {
    fontSize: 15,
    fontWeight: '600',
  },
});
