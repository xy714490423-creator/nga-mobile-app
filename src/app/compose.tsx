import { Ionicons } from '@expo/vector-icons';
import { Image as ExpoImage } from 'expo-image';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { QUICK_SMILE_KEYS } from '@/constants/smiles';
import { useApp } from '@/context/AppContext';
import { bbCodeToPlainPreview } from '@/services/bbcodeParser';
import { ngaApi } from '@/services/ngaApi';

const QUICK_TAGS = [
  { label: '加粗', snippet: '[b][/b]' },
  { label: '删除线', snippet: '[del][/del]' },
  { label: '折叠', snippet: '[collapse=点击展开][/collapse]' },
  { label: '引用', snippet: '[quote][/quote]' },
  { label: '链接', snippet: '[url=https://][/url]' },
  { label: '图片', snippet: '[img][/img]' },
];

export default function ComposeScreen() {
  const params = useLocalSearchParams<{
    action?: 'new' | 'reply' | 'quote';
    fid?: string;
    tid?: string;
    pid?: string;
    boardName?: string;
    subject?: string;
    quoteAuthor?: string;
    quoteContent?: string;
  }>();
  const router = useRouter();
  const { session, palette } = useApp();

  const action = params.action || 'reply';
  const isNewThread = action === 'new';

  const [subject, setSubject] = useState(
    isNewThread ? '' : params.subject ? `Re: ${params.subject}` : ''
  );
  const [content, setContent] = useState('');
  const [includeQuote, setIncludeQuote] = useState(Boolean(params.quoteContent && params.pid));
  const [showSmiles, setShowSmiles] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const appendText = (snippet: string) => {
    setContent((prev) => (prev ? `${prev}${snippet}` : snippet));
  };

  const handleSubmit = async () => {
    if (!session) {
      Alert.alert('尚未登录', '请先登录 NGA 账号再发帖或回帖。', [
        { text: '去登录', onPress: () => router.replace('/login') },
      ]);
      return;
    }

    if (isNewThread && !subject.trim()) {
      Alert.alert('缺少标题', '发表新主题需要填写标题。');
      return;
    }

    if (!content.trim()) {
      Alert.alert('缺少内容', '请输入回复或主题正文。');
      return;
    }

    let finalContent = content.trim();
    if (!isNewThread && includeQuote && params.pid && params.quoteContent) {
      const quotePreview = bbCodeToPlainPreview(params.quoteContent, 140);
      const quoteHeader = `[quote][pid=${params.pid},${params.tid || ''}]Reply[/pid] [b]Post by ${params.quoteAuthor || '坛友'}:[/b]\n${quotePreview}[/quote]\n`;
      finalContent = `${quoteHeader}${finalContent}`;
    }

    setSubmitting(true);
    try {
      const res = await ngaApi.submitPost({
        session,
        action: isNewThread ? 'new' : params.pid ? 'quote' : 'reply',
        fid: params.fid,
        tid: params.tid ? Number(params.tid) : undefined,
        pid: params.pid ? Number(params.pid) : undefined,
        subject: isNewThread ? subject.trim() : undefined,
        content: finalContent,
      });

      Alert.alert('发送成功', res.message, [
        {
          text: '确定',
          onPress: () => router.back(),
        },
      ]);
    } catch (err) {
      Alert.alert('发送失败', err instanceof Error ? err.message : '发帖请求失败，请稍后重试');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={[styles.container, { backgroundColor: palette.background }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <Stack.Screen
        options={{
          title: isNewThread
            ? `发新帖 · ${params.boardName || `FID ${params.fid}`}`
            : params.pid
            ? `引用回复 #${params.pid}`
            : '回复主题',
          headerRight: () => (
            <Pressable
              disabled={submitting}
              onPress={handleSubmit}
              style={[
                styles.sendBtn,
                { backgroundColor: palette.accent, opacity: submitting ? 0.6 : 1 },
              ]}
            >
              {submitting ? (
                <ActivityIndicator size="small" color={palette.accentText} />
              ) : (
                <Text style={[styles.sendText, { color: palette.accentText }]}>发布</Text>
              )}
            </Pressable>
          ),
        }}
      />

      <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
        {isNewThread ? (
          <TextInput
            value={subject}
            onChangeText={setSubject}
            placeholder="请输入帖子标题…"
            placeholderTextColor={palette.textMuted}
            style={[
              styles.subjectInput,
              {
                backgroundColor: palette.card,
                borderColor: palette.border,
                color: palette.text,
              },
            ]}
          />
        ) : params.quoteContent ? (
          <Pressable
            onPress={() => setIncludeQuote((v) => !v)}
            style={[
              styles.quotePreviewBox,
              {
                backgroundColor: palette.quoteBg,
                borderColor: includeQuote ? palette.accent : palette.border,
              },
            ]}
          >
            <View style={styles.quoteTop}>
              <Text style={[styles.quoteAuthor, { color: palette.accent }]}>
                {includeQuote ? '✓ 将附带引用:' : '○ 不引用原楼层:'} {params.quoteAuthor || '坛友'}
              </Text>
              <Text style={{ fontSize: 11, color: palette.textMuted }}>点击切换</Text>
            </View>
            <Text style={[styles.quoteSnippet, { color: palette.textSecondary }]} numberOfLines={2}>
              {bbCodeToPlainPreview(params.quoteContent, 120)}
            </Text>
          </Pressable>
        ) : null}

        <TextInput
          value={content}
          onChangeText={setContent}
          placeholder="输入正文内容（支持 NGA BBCode 与 AC娘表情）…"
          placeholderTextColor={palette.textMuted}
          multiline
          textAlignVertical="top"
          style={[
            styles.bodyInput,
            {
              backgroundColor: palette.card,
              borderColor: palette.border,
              color: palette.text,
            },
          ]}
        />

        {/* Formatting & Smile Toggle Toolbar */}
        <View style={styles.toolbar}>
          <Pressable
            onPress={() => setShowSmiles((v) => !v)}
            style={[
              styles.toolChip,
              {
                backgroundColor: showSmiles ? palette.accent : palette.surface,
                borderColor: showSmiles ? palette.accent : palette.border,
              },
            ]}
          >
            <Ionicons
              name="happy-outline"
              size={16}
              color={showSmiles ? palette.accentText : palette.accent}
            />
            <Text
              style={[
                styles.toolChipText,
                { color: showSmiles ? palette.accentText : palette.accent },
              ]}
            >
              AC娘表情
            </Text>
          </Pressable>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tagScroll}>
            {QUICK_TAGS.map((t) => (
              <Pressable
                key={t.label}
                onPress={() => appendText(t.snippet)}
                style={[
                  styles.toolChip,
                  { backgroundColor: palette.surface, borderColor: palette.border },
                ]}
              >
                <Text style={[styles.toolChipText, { color: palette.textSecondary }]}>
                  {t.label}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>

        {/* AC Smile Grid */}
        {showSmiles ? (
          <View
            style={[
              styles.smileGrid,
              { backgroundColor: palette.card, borderColor: palette.border },
            ]}
          >
            {QUICK_SMILE_KEYS.map((s) => (
              <Pressable
                key={s.tag}
                onPress={() => appendText(s.tag)}
                style={[styles.smileCell, { backgroundColor: palette.surfaceAlt }]}
              >
                <ExpoImage source={{ uri: s.url }} style={styles.smileIcon} contentFit="contain" />
                <Text style={[styles.smileLabel, { color: palette.textMuted }]} numberOfLines={1}>
                  {s.label}
                </Text>
              </Pressable>
            ))}
          </View>
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  sendBtn: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 16,
  },
  sendText: {
    fontSize: 13,
    fontWeight: '700',
  },
  scrollContent: {
    padding: 12,
    gap: 10,
  },
  subjectInput: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 15,
    fontWeight: '600',
  },
  quotePreviewBox: {
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
    gap: 4,
  },
  quoteTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  quoteAuthor: {
    fontSize: 12,
    fontWeight: '700',
  },
  quoteSnippet: {
    fontSize: 12,
    lineHeight: 17,
  },
  bodyInput: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    fontSize: 15,
    lineHeight: 22,
    minHeight: 200,
  },
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  tagScroll: {
    gap: 6,
  },
  toolChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  toolChipText: {
    fontSize: 12,
    fontWeight: '600',
  },
  smileGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    padding: 10,
    borderRadius: 12,
    borderWidth: 1,
  },
  smileCell: {
    width: '18%',
    alignItems: 'center',
    paddingVertical: 6,
    borderRadius: 8,
    gap: 3,
  },
  smileIcon: {
    width: 30,
    height: 30,
  },
  smileLabel: {
    fontSize: 10,
  },
});
