import { Ionicons } from '@expo/vector-icons';
import { Image as ExpoImage } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { AiPolishBar } from '@/components/AiPolishBar';
import { CatgirlBackdrop } from '@/components/CatgirlBackdrop';
import { getTextOutlineStyle } from '@/constants/ngaTheme';
import { ANDROID_SAFE_TEXT_PROPS } from '@/constants/textSafety';
import { QUICK_SMILE_KEYS } from '@/constants/smiles';
import { useApp } from '@/context/AppContext';
import { bbCodeToPlainPreview } from '@/services/bbcodeParser';
import { ngaApi, type NgaUploadedAttachment } from '@/services/ngaApi';
import { ngaAlert } from '@/services/ngaDialog';

const QUICK_TAGS = [
  { label: '加粗', snippet: '[b][/b]' },
  { label: '删除线', snippet: '[del][/del]' },
  { label: '折叠', snippet: '[collapse=点击展开][/collapse]' },
  { label: '引用', snippet: '[quote][/quote]' },
  { label: '链接', snippet: '[url=https://][/url]' },
  { label: '图片URL', snippet: '[img][/img]' },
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
  const { session, palette, notifyPostCreated } = useApp();
  const subtleOutline = getTextOutlineStyle(palette, 'subtle');

  const action = params.action || 'reply';
  const isNewThread = action === 'new';

  const [subject, setSubject] = useState(
    isNewThread ? '' : params.subject ? `Re: ${params.subject}` : ''
  );
  const [content, setContent] = useState('');
  const [includeQuote, setIncludeQuote] = useState(Boolean(params.quoteContent && params.pid));
  const [showSmiles, setShowSmiles] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadedAttachments, setUploadedAttachments] = useState<
    Array<NgaUploadedAttachment & { localUri: string; id: string }>
  >([]);
  const attachAuthRef = useRef<{ auth: string; attachUrl: string; fid: string } | null>(null);

  const appendText = (snippet: string) => {
    setContent((prev) => (prev ? `${prev}${snippet}` : snippet));
  };

  const handlePickAndUploadImages = async () => {
    if (!session) {
      ngaAlert('尚未登录', '上传图片需要先登录 NGA 账号。', [
        { text: '取消', style: 'cancel' },
        { text: '去登录', onPress: () => router.replace('/login') },
      ]);
      return;
    }

    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        ngaAlert('需要相册权限', '请在系统设置中允许访问相册以选择并上传图片。');
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsMultipleSelection: true,
        selectionLimit: Math.max(1, 10 - uploadedAttachments.length),
        quality: 0.85,
        base64: true,
      });

      if (result.canceled || !result.assets || result.assets.length === 0) {
        return;
      }

      setUploading(true);

      // Prepare upload auth token from NGA post.php (cached for this compose session)
      if (!attachAuthRef.current) {
        attachAuthRef.current = await ngaApi.preparePostAttach({
          session,
          action: isNewThread ? 'new' : params.pid ? 'quote' : 'reply',
          fid: params.fid,
          tid: params.tid ? Number(params.tid) : undefined,
          pid: params.pid ? Number(params.pid) : undefined,
        });
      }

      const { auth, attachUrl, fid } = attachAuthRef.current;
      const insertedTags: string[] = [];
      const newlyUploaded: Array<NgaUploadedAttachment & { localUri: string; id: string }> = [];

      for (let i = 0; i < result.assets.length; i++) {
        const asset = result.assets[i];
        const fallbackExt = asset.mimeType?.includes('png')
          ? 'png'
          : asset.mimeType?.includes('webp')
            ? 'webp'
            : asset.mimeType?.includes('gif')
              ? 'gif'
              : 'jpg';
        const fileName = asset.fileName || `nga_upload_${Date.now()}_${i}.${fallbackExt}`;
        const uploaded = await ngaApi.uploadAttachment({
          session,
          auth,
          attachUrl,
          fid,
          fileUri: asset.uri,
          fileName,
          mimeType: asset.mimeType || 'image/jpeg',
          base64Data: asset.base64,
          autoSize: true,
        });

        newlyUploaded.push({
          ...uploaded,
          localUri: asset.uri,
          id: `${Date.now()}_${i}_${uploaded.url}`,
        });
        const relUrl = uploaded.url.startsWith('./')
          ? uploaded.url
          : `./${uploaded.url.replace(/^\/+/, '')}`;
        insertedTags.push(`[img]${relUrl}[/img]`);
      }

      if (newlyUploaded.length > 0) {
        setUploadedAttachments((prev) => [...prev, ...newlyUploaded]);
        const block = insertedTags.join('\n');
        setContent((prev) => (prev.trim() ? `${prev}\n${block}\n` : `${block}\n`));
      }
    } catch (err) {
      attachAuthRef.current = null;
      ngaAlert(
        '图片上传失败',
        err instanceof Error ? err.message : '上传图片时出现问题，请稍后重试'
      );
    } finally {
      setUploading(false);
    }
  };

  const handleRemoveAttachment = (att: NgaUploadedAttachment & { localUri: string; id: string }) => {
    setUploadedAttachments((prev) => prev.filter((item) => item.id !== att.id));
    const relUrl = att.url.startsWith('./') ? att.url : `./${att.url.replace(/^\/+/, '')}`;
    const tag = `[img]${relUrl}[/img]`;
    setContent((prev) => prev.replace(tag, '').replace(/\n{3,}/g, '\n\n'));
  };

  const handleSubmit = async () => {
    if (!session) {
      ngaAlert('尚未登录', '请先登录 NGA 账号再发帖或回帖。', [
        { text: '去登录', onPress: () => router.replace('/login') },
      ]);
      return;
    }

    if (uploading) {
      ngaAlert('请稍候', '图片正在上传中，上传完成后再发布哦。');
      return;
    }

    if (isNewThread && !subject.trim()) {
      ngaAlert('缺少标题', '发表新主题需要填写标题。');
      return;
    }

    if (!content.trim() && uploadedAttachments.length === 0) {
      ngaAlert('缺少内容', '请输入回复正文或添加图片。');
      return;
    }

    let finalContent = content.trim();
    if (!finalContent && uploadedAttachments.length > 0) {
      finalContent = uploadedAttachments
        .map((a) => `[img]./${a.url.replace(/^\.\//, '')}[/img]`)
        .join('\n');
    }

    if (!isNewThread && includeQuote && params.pid && params.quoteContent) {
      const quotePreview = bbCodeToPlainPreview(params.quoteContent, 140);
      const quoteHeader = `[quote][pid=${params.pid},${params.tid || ''}]Reply[/pid] [b]Post by ${params.quoteAuthor || '坛友'}:[/b]\n${quotePreview}[/quote]\n`;
      finalContent = `${quoteHeader}${finalContent}`;
    }

    const attachmentsStr =
      uploadedAttachments.length > 0
        ? `${uploadedAttachments.map((a) => a.attachments).join('\t')}\t`
        : undefined;
    const attachmentsCheckStr =
      uploadedAttachments.length > 0
        ? `${uploadedAttachments.map((a) => a.attachmentsCheck).join('\t')}\t`
        : undefined;

    setSubmitting(true);
    try {
      await ngaApi.submitPost({
        session,
        action: isNewThread ? 'new' : params.pid ? 'quote' : 'reply',
        fid: params.fid,
        tid: params.tid ? Number(params.tid) : undefined,
        pid: params.pid ? Number(params.pid) : undefined,
        subject: isNewThread ? subject.trim() : undefined,
        content: finalContent,
        attachments: attachmentsStr,
        attachmentsCheck: attachmentsCheckStr,
      });

      // Signal thread/board screen to refresh immediately upon returning!
      notifyPostCreated({
        kind: isNewThread ? 'new' : 'reply',
        tid: params.tid ? Number(params.tid) : undefined,
        fid: params.fid,
      });

      router.back();
    } catch (err) {
      ngaAlert('发送失败', err instanceof Error ? err.message : '发帖请求失败，请稍后重试');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={[styles.container, { backgroundColor: 'transparent' }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <CatgirlBackdrop />
      <Stack.Screen
        options={{
          title: isNewThread
            ? `发新帖 · ${params.boardName || `FID ${params.fid}`}`
            : params.pid
              ? `引用回复 #${params.pid}`
              : '回复主题',
          headerRight: () => (
            <Pressable
              disabled={submitting || uploading}
              onPress={handleSubmit}
              style={[
                styles.sendBtn,
                { backgroundColor: palette.accent, opacity: submitting || uploading ? 0.6 : 1 },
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
              subtleOutline,
              {
                backgroundColor: palette.card,
                borderColor: palette.glassBorder,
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
                borderColor: includeQuote ? palette.accent : palette.glassBorder,
              },
            ]}
          >
            <View style={styles.quoteTop}>
              <Text style={[styles.quoteAuthor, subtleOutline, { color: palette.accent }]}>
                {includeQuote ? '✓ 将附带引用:' : '○ 不引用原楼层:'} {params.quoteAuthor || '坛友'}
              </Text>
              <Text style={[{ fontSize: 11, color: palette.textMuted }, subtleOutline]}>点击切换</Text>
            </View>
            <Text style={[styles.quoteSnippet, subtleOutline, { color: palette.textSecondary }]} numberOfLines={2}>
              {bbCodeToPlainPreview(params.quoteContent, 120)}
            </Text>
          </Pressable>
        ) : null}

        <TextInput
          value={content}
          onChangeText={setContent}
          placeholder="输入正文内容（支持 NGA BBCode、AC娘表情与上传图片）…"
          placeholderTextColor={palette.textMuted}
          multiline
          textAlignVertical="top"
          style={[
            styles.bodyInput,
            subtleOutline,
            {
              backgroundColor: palette.card,
              borderColor: palette.glassBorder,
              color: palette.text,
            },
          ]}
        />

        <AiPolishBar
          draft={content}
          onApplyDraft={setContent}
          threadTitle={params.subject}
          quotePreview={params.quoteContent ? bbCodeToPlainPreview(params.quoteContent, 160) : undefined}
        />

        {/* Uploaded Images Preview Strip (with official-style + add slot & 1/10 counter) */}
        {uploadedAttachments.length > 0 ? (
          <View
            style={[
              styles.attachStrip,
              { backgroundColor: palette.card, borderColor: palette.glassBorder },
            ]}
          >
            <View style={styles.attachStripHeader}>
              <Text style={[styles.attachStripTitle, subtleOutline, { color: palette.textSecondary }]}>
                已添加图片（点击缩略图可再插标签）
              </Text>
              <Text style={[styles.attachStripCount, subtleOutline, { color: palette.accent }]}>
                {uploadedAttachments.length} / 10
              </Text>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.attachRow}>
              {uploadedAttachments.map((att) => (
                <View key={att.id} style={styles.attachThumbWrap}>
                  <Pressable
                    onPress={() =>
                      appendText(`\n[img]./${att.url.replace(/^\.\//, '')}[/img]\n`)
                    }
                  >
                    <ExpoImage
                      source={{ uri: att.localUri }}
                      style={[styles.attachThumb, { borderColor: palette.glassBorder }]}
                      contentFit="cover"
                    />
                  </Pressable>
                  <Pressable
                    onPress={() => handleRemoveAttachment(att)}
                    hitSlop={6}
                    style={[styles.attachRemoveBtn, { backgroundColor: palette.danger }]}
                  >
                    <Ionicons name="close" size={12} color="#FFFFFF" />
                  </Pressable>
                </View>
              ))}
              {uploadedAttachments.length < 10 ? (
                <Pressable
                  disabled={uploading}
                  onPress={handlePickAndUploadImages}
                  style={[
                    styles.attachAddSlot,
                    {
                      borderColor: palette.accent,
                      backgroundColor: palette.surfaceAlt,
                    },
                  ]}
                >
                  {uploading ? (
                    <ActivityIndicator size="small" color={palette.accent} />
                  ) : (
                    <Ionicons name="add" size={24} color={palette.accent} />
                  )}
                </Pressable>
              ) : null}
            </ScrollView>
          </View>
        ) : null}

        {/* Formatting, Image Upload & Smile Toggle Toolbar */}
        <View style={styles.toolbar}>
          <Pressable
            disabled={uploading}
            onPress={handlePickAndUploadImages}
            style={[
              styles.toolChip,
              {
                backgroundColor: uploading ? palette.surfaceAlt : palette.accent,
                borderColor: palette.accent,
              },
            ]}
          >
            {uploading ? (
              <ActivityIndicator size="small" color={palette.accent} />
            ) : (
              <Ionicons name="image-outline" size={16} color={palette.accentText} />
            )}
            <Text
              style={[
                styles.toolChipText,
                { color: uploading ? palette.accent : palette.accentText },
              ]}
            >
              {uploading ? '上传中…' : '上传图片'}
            </Text>
          </Pressable>

          <Pressable
            onPress={() => setShowSmiles((v) => !v)}
            style={[
              styles.toolChip,
              {
                backgroundColor: showSmiles ? palette.accent : palette.glassStrongBg,
                borderColor: showSmiles ? palette.accent : palette.glassBorder,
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
                !showSmiles && subtleOutline,
                { color: showSmiles ? palette.accentText : palette.accent },
              ]}
            >
              AC娘
            </Text>
          </Pressable>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tagScroll}>
            {QUICK_TAGS.map((t) => (
              <Pressable
                key={t.label}
                onPress={() => appendText(t.snippet)}
                style={[
                  styles.toolChip,
                  { backgroundColor: palette.glassStrongBg, borderColor: palette.glassBorder },
                ]}
              >
                <Text style={[styles.toolChipText, subtleOutline, { color: palette.textSecondary }]}>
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
              { backgroundColor: palette.card, borderColor: palette.glassBorder },
            ]}
          >
            {QUICK_SMILE_KEYS.map((s) => (
              <Pressable
                key={s.tag}
                onPress={() => appendText(s.tag)}
                style={[styles.smileCell, { backgroundColor: palette.surfaceAlt }]}
              >
                <ExpoImage source={{ uri: s.url }} style={styles.smileIcon} contentFit="contain" />
                <Text
                  {...ANDROID_SAFE_TEXT_PROPS}
                  style={[styles.smileLabel, { color: palette.textMuted }]}
                  numberOfLines={1}
                >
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
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 15,
    fontWeight: '600',
  },
  quotePreviewBox: {
    borderWidth: 1,
    borderRadius: 14,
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
    borderRadius: 16,
    padding: 12,
    fontSize: 15,
    lineHeight: 22,
    minHeight: 190,
  },
  attachStrip: {
    borderWidth: 1,
    borderRadius: 14,
    padding: 10,
    gap: 8,
  },
  attachStripHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  attachStripTitle: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  attachStripCount: {
    fontSize: 11.5,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  attachRow: {
    gap: 10,
    paddingVertical: 2,
  },
  attachThumbWrap: {
    position: 'relative',
  },
  attachThumb: {
    width: 72,
    height: 86,
    borderRadius: 10,
    borderWidth: 1,
  },
  attachAddSlot: {
    width: 72,
    height: 86,
    borderRadius: 10,
    borderWidth: 1.2,
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
  },
  attachRemoveBtn: {
    position: 'absolute',
    top: -5,
    right: -5,
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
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
    fontWeight: '700',
  },
  smileGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    padding: 10,
    borderRadius: 14,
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
    width: '100%',
    textAlign: 'center',
    fontSize: 10,
  },
});
