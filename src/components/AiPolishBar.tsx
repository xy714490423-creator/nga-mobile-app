import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { ANDROID_SAFE_TEXT_PROPS } from '@/constants/textSafety';
import { useApp } from '@/context/AppContext';
import { polishReplyWithAi, type AiPolishStyle } from '@/services/aiAssistant';
import { useAiConfig } from '@/services/aiStorage';
import { ngaAlert } from '@/services/ngaDialog';

const POLISH_ITEMS: Array<{ key: AiPolishStyle; label: string }> = [
  { key: 'concise', label: '更精简' },
  { key: 'polite', label: '更礼貌' },
  { key: 'veteran', label: '阴阳怪气' },
  { key: 'structured', label: '条理清晰' },
];

export function AiPolishBar({
  draft,
  onApplyDraft,
  threadTitle,
  quotePreview,
}: {
  draft: string;
  onApplyDraft: (nextText: string) => void;
  threadTitle?: string;
  quotePreview?: string;
}) {
  const router = useRouter();
  const { palette } = useApp();
  const { config, runtime } = useAiConfig();

  const [busyStyle, setBusyStyle] = useState<AiPolishStyle | null>(null);
  const [originalDraft, setOriginalDraft] = useState<string | null>(null);
  const [hintText, setHintText] = useState<string>(
    '点上方风格胶囊一键润色草稿（发送前仍可自由修改）'
  );

  if (!config.enabled) return null;

  const handlePolish = async (style: AiPolishStyle) => {
    if (busyStyle) return;
    const clean = draft.trim();
    if (!clean) {
      ngaAlert('还没有草稿', '请先在正文框里写几句话，再点 AI 润色。');
      return;
    }
    if (!runtime.isConfigured) {
      ngaAlert('尚未配置 AI 接口', '请先在「AI 助手设置」中填写对应服务商的 API Key。', [
        { text: '取消', style: 'cancel' },
        { text: '去设置', onPress: () => router.push('/ai-settings' as any) },
      ]);
      return;
    }

    const baseDraft = originalDraft ?? draft;
    if (originalDraft === null) {
      setOriginalDraft(draft);
    }

    setBusyStyle(style);
    try {
      const res = await polishReplyWithAi({
        endpoint: runtime,
        community: 'nga',
        style,
        draft: baseDraft,
        threadTitle,
        quotePreview,
      });
      onApplyDraft(res.text);
      const label = POLISH_ITEMS.find((p) => p.key === style)?.label || '润色';
      setHintText(`已按「${label}」改写（${runtime.provider.shortName} · ${(res.latencyMs / 1000).toFixed(1)}s）`);
    } catch (err) {
      ngaAlert('AI 润色失败', err instanceof Error ? err.message : '请稍后重试');
    } finally {
      setBusyStyle(null);
    }
  };

  const handleRestore = () => {
    if (originalDraft !== null) {
      onApplyDraft(originalDraft);
      setOriginalDraft(null);
      setHintText('已还原为原始草稿。');
    }
  };

  return (
    <View
      style={[
        styles.wrap,
        {
          backgroundColor: palette.card,
          borderColor: palette.glassBorder,
        },
      ]}
    >
      <View style={styles.topRow}>
        <View style={styles.titleLeft}>
          <Ionicons name="sparkles" size={14} color={palette.accent} />
          <Text {...ANDROID_SAFE_TEXT_PROPS} style={[styles.title, { color: palette.text }]}>
            AI 一键润色
          </Text>
          <Text
            {...ANDROID_SAFE_TEXT_PROPS}
            numberOfLines={1}
            style={[styles.modelMini, { color: palette.textMuted }]}
          >
            {runtime.provider.shortName}
          </Text>
        </View>
        {originalDraft !== null ? (
          <Pressable onPress={handleRestore} hitSlop={8}>
            <Text style={[styles.restoreText, { color: palette.accent }]}>还原原文</Text>
          </Pressable>
        ) : null}
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        style={styles.chipScroll}
        contentContainerStyle={styles.chipRow}
      >
        {POLISH_ITEMS.map((item) => {
          const isBusy = busyStyle === item.key;
          return (
            <Pressable
              key={item.key}
              disabled={Boolean(busyStyle)}
              onPress={() => handlePolish(item.key)}
              style={[
                styles.chip,
                {
                  backgroundColor: isBusy ? palette.accentSoft : palette.surfaceAlt,
                  borderColor: isBusy ? palette.accent : palette.glassBorder,
                  opacity: busyStyle && !isBusy ? 0.55 : 1,
                },
              ]}
            >
              {isBusy ? (
                <ActivityIndicator size="small" color={palette.accent} />
              ) : null}
              <Text
                {...ANDROID_SAFE_TEXT_PROPS}
                style={[styles.chipText, { color: isBusy ? palette.accent : palette.textSecondary }]}
              >
                {item.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      <Text {...ANDROID_SAFE_TEXT_PROPS} style={[styles.hint, { color: palette.textMuted }]}>
        {hintText}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 11,
    paddingVertical: 9,
    gap: 8,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  titleLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
  },
  title: {
    fontSize: 12.5,
    fontWeight: '800',
  },
  modelMini: {
    fontSize: 11,
    flex: 1,
  },
  restoreText: {
    fontSize: 12,
    fontWeight: '700',
  },
  chipScroll: {
    flexGrow: 0,
    flexShrink: 0,
  },
  chipRow: {
    gap: 7,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  chipText: {
    fontSize: 12,
    fontWeight: '700',
  },
  hint: {
    fontSize: 11.5,
  },
});
