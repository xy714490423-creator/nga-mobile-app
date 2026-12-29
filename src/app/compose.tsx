import { Ionicons } from '@expo/vector-icons';
import { Image as ExpoImage } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { Stack, useLocalSearchParams, usePreventRemove, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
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
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AiPolishBar } from '@/components/AiPolishBar';
import { CatgirlBackdrop } from '@/components/CatgirlBackdrop';
import { getTextOutlineStyle } from '@/constants/ngaTheme';
import { ANDROID_SAFE_TEXT_PROPS } from '@/constants/textSafety';
import { QUICK_SMILE_KEYS } from '@/constants/smiles';
import { useApp } from '@/context/AppContext';
import { bbCodeToPlainPreview } from '@/services/bbcodeParser';
import { ngaApi, type NgaUploadedAttachment } from '@/services/ngaApi';
import { ngaAlert } from '@/services/ngaDialog';

const MAX_ATTACHMENTS = 10;

const QUICK_TAGS = [
  { label: '加粗', snippet: '[b][/b]' },
  { label: '删除线', snippet: '[del][/del]' },
  { label: '折叠', snippet: '[collapse=点击展开][/collapse]' },
  { label: '引用', snippet: '[quote][/quote]' },
  { label: '链接', snippet: '[url=https://][/url]' },
  { label: '图片URL', snippet: '[img][/img]' },
];

type UploadedAttachmentItem = NgaUploadedAttachment & { localUri: string; id: string };

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeRelAttachUrl(url: string): string {
  const cleaned = url.trim().replace(/^(?:\.\/|\/)+/, '');
  return `./${cleaned}`;
}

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
  const insets = useSafeAreaInsets();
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
  const [submitted, setSubmitted] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadedAttachments, setUploadedAttachments] = useState<UploadedAttachmentItem[]>([]);

  const attachAuthRef = useRef<{ auth: string; attachUrl: string; fid: string } | null>(null);
  const mountedRef = useRef(true);
  const submittingRef = useRef(false);
  const uploadingRef = useRef(false);
  const submittedSuccessRef = useRef(false);
  const discardDialogOpenRef = useRef(false);
  const selectionRef = useRef<{ start: number; end: number } | null>(null);
  const uploadedAttachmentsRef = useRef<UploadedAttachmentItem[]>(uploadedAttachments);
  uploadedAttachmentsRef.current = uploadedAttachments;

  const hasUnsavedDraft =
    !submitted &&
    (content.trim().length > 0 ||
      (isNewThread && subject.trim().length > 0) ||
      uploadedAttachments.length > 0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Warn user before leaving with an unsaved draft (header back / gesture / hardware back)
  const disablePrevention = usePreventRemove(
    !submitted && (submitting || uploading || hasUnsavedDraft),
    ({ repeat }) => {
      if (submittedSuccessRef.current || submittingRef.current || uploadingRef.current) return;
      if (discardDialogOpenRef.current) return;
      discardDialogOpenRef.current = true;
      ngaAlert(
        '放弃当前草稿？',
        '你输入的内容或已上传图片尚未发布，离开页面将丢失当前编辑内容。',
        [
          {
            text: '继续编辑',
            style: 'cancel',
            onPress: () => {
              discardDialogOpenRef.current = false;
            },
          },
          {
            text: '放弃并返回',
            style: 'destructive',
            onPress: () => {
              discardDialogOpenRef.current = false;
              submittedSuccessRef.current = true;
              setSubmitted(true);
              disablePrevention();
              repeat();
            },
          },
        ],
        {
          onDismiss: () => {
            discardDialogOpenRef.current = false;
          },
        }
      );
    }
  );

  const insertAtCursor = useCallback((snippet: string) => {
    setContent((prev) => {
      const sel = selectionRef.current;
      if (!sel) {
        const next = prev ? `${prev}${snippet}` : snippet;
        const pos = next.length;
        selectionRef.current = { start: pos, end: pos };
        return next;
      }
      const start = Math.max(0, Math.min(prev.length, sel.start));
      const end = Math.max(start, Math.min(prev.length, sel.end));
      const closeIdx = snippet.indexOf('][/');
      if (end > start && closeIdx > 0) {
        const selectedText = prev.slice(start, end);
        const wrapped =
          snippet.slice(0, closeIdx + 1) + selectedText + snippet.slice(closeIdx + 1);
        const next = prev.slice(0, start) + wrapped + prev.slice(end);
        const nextCursor = start + wrapped.length;
        selectionRef.current = { start: nextCursor, end: nextCursor };
        return next;
      }
      const next = prev.slice(0, start) + snippet + prev.slice(end);
      const nextCursor = start + snippet.length;
      selectionRef.current = { start: nextCursor, end: nextCursor };
      return next;
    });
  }, []);

  const handlePickAndUploadImages = async () => {
    if (uploadingRef.current || submittingRef.current || submittedSuccessRef.current) return;
    if (!session) {
      ngaAlert('尚未登录', '上传图片需要先登录 NGA 账号。', [
        { text: '取消', style: 'cancel' },
        { text: '去登录', onPress: () => router.replace('/login') },
      ]);
      return;
    }

    const remainingBeforePick = MAX_ATTACHMENTS - uploadedAttachmentsRef.current.length;
    if (remainingBeforePick <= 0) {
      ngaAlert('已达图片上限', `单次最多上传 ${MAX_ATTACHMENTS} 张图片。`);
      return;
    }

    uploadingRef.current = true;
    let succeededInBatch = 0;

    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!mountedRef.current) return;
      if (!perm.granted) {
        ngaAlert('需要相册权限', '请在系统设置中允许访问相册以选择并上传图片。');
        return;
      }

      const remainingAfterPerm = MAX_ATTACHMENTS - uploadedAttachmentsRef.current.length;
      if (remainingAfterPerm <= 0) {
        ngaAlert('已达图片上限', `单次最多上传 ${MAX_ATTACHMENTS} 张图片。`);
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsMultipleSelection: true,
        selectionLimit: remainingAfterPerm,
        quality: 0.85,
        base64: true,
      });

      if (!mountedRef.current || result.canceled || !result.assets || result.assets.length === 0) {
        return;
      }

      const currentRemaining = MAX_ATTACHMENTS - uploadedAttachmentsRef.current.length;
      if (currentRemaining <= 0) {
        ngaAlert('已达图片上限', `单次最多上传 ${MAX_ATTACHMENTS} 张图片。`);
        return;
      }
      const assetsToUpload = result.assets.slice(0, currentRemaining);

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
      if (!mountedRef.current) return;

      const { auth, attachUrl, fid } = attachAuthRef.current;

      for (let i = 0; i < assetsToUpload.length; i++) {
        if (!mountedRef.current) return;
        if (uploadedAttachmentsRef.current.length >= MAX_ATTACHMENTS) break;

        const asset = assetsToUpload[i];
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

        if (!mountedRef.current) return;

        // Commit each image immediately so a later failure never discards already-uploaded attachments
        const item: UploadedAttachmentItem = {
          ...uploaded,
          localUri: asset.uri,
          id: `${Date.now()}_${i}_${uploaded.url}`,
        };
        const nextList = [...uploadedAttachmentsRef.current, item];
        uploadedAttachmentsRef.current = nextList;
        setUploadedAttachments(nextList);

        const relUrl = normalizeRelAttachUrl(uploaded.url);
        const tag = `[img]${relUrl}[/img]`;
        setContent((prev) => {
          const sel = selectionRef.current;
          if (sel) {
            const start = Math.max(0, Math.min(prev.length, sel.start));
            const end = Math.max(start, Math.min(prev.length, sel.end));
            const prefix = start > 0 && prev[start - 1] !== '\n' ? '\n' : '';
            const inserted = `${prefix}${tag}\n`;
            const next = prev.slice(0, start) + inserted + prev.slice(end);
            const nextCursor = start + inserted.length;
            selectionRef.current = { start: nextCursor, end: nextCursor };
            return next;
          }
          const next = prev.trim() ? `${prev}\n${tag}\n` : `${tag}\n`;
          const endPos = next.length;
          selectionRef.current = { start: endPos, end: endPos };
          return next;
        });

        succeededInBatch += 1;
      }
    } catch (err) {
      attachAuthRef.current = null;
      if (mountedRef.current) {
        const errMsg = err instanceof Error ? err.message : '上传图片时出现问题，请稍后重试';
        const detailMsg =
          succeededInBatch > 0
            ? `前 ${succeededInBatch} 张已成功添加，后续上传失败：${errMsg}`
            : errMsg;
        ngaAlert('图片上传失败', detailMsg);
      }
    } finally {
      uploadingRef.current = false;
      if (mountedRef.current) {
        setUploading(false);
      }
    }
  };

  const handleRemoveAttachment = (att: UploadedAttachmentItem) => {
    if (submittingRef.current || submittedSuccessRef.current) return;
    setUploadedAttachments((prev) => {
      const next = prev.filter((item) => item.id !== att.id);
      uploadedAttachmentsRef.current = next;
      return next;
    });
    const barePath = att.url.trim().replace(/^(?:\.\/|\/)+/, '');
    if (!barePath) return;
    const tagRe = new RegExp(
      `\\[img\\]\\s*(?:\\.\\/|\\/)?${escapeRegExp(barePath)}\\s*\\[\\/img\\]`,
      'gi'
    );
    setContent((prev) =>
      prev
        .replace(tagRe, '')
        .replace(/\n{3,}/g, '\n\n')
        .replace(/^\n+/, '')
    );
  };

  const handleSubmit = async () => {
    if (submittingRef.current || submittedSuccessRef.current) return;

    if (!session) {
      ngaAlert('尚未登录', '请先登录 NGA 账号再发帖或回帖。', [
        { text: '去登录', onPress: () => router.replace('/login') },
      ]);
      return;
    }

    if (uploadingRef.current || uploading) {
      ngaAlert('请稍候', '图片正在上传中，上传完成后再发布哦。');
      return;
    }

    if (isNewThread && !subject.trim()) {
      ngaAlert('缺少标题', '发表新主题需要填写标题。');
      return;
    }

    const currentAttachments = uploadedAttachmentsRef.current;
    if (!content.trim() && currentAttachments.length === 0) {
      ngaAlert('缺少内容', '请输入回复正文或添加图片。');
      return;
    }

    let finalContent = content.trim();
    if (!finalContent && currentAttachments.length > 0) {
      finalContent = currentAttachments
        .map((a) => `[img]${normalizeRelAttachUrl(a.url)}[/img]`)
        .join('\n');
    }

    if (!isNewThread && includeQuote && params.pid && params.quoteContent) {
      const quotePreview = bbCodeToPlainPreview(params.quoteContent, 140);
      const quoteHeader = `[quote][pid=${params.pid},${params.tid || ''}]Reply[/pid] [b]Post by ${params.quoteAuthor || '坛友'}:[/b]\n${quotePreview}[/quote]\n`;
      finalContent = `${quoteHeader}${finalContent}`;
    }

    const attachmentsStr =
      currentAttachments.length > 0
        ? `${currentAttachments.map((a) => a.attachments).join('\t')}\t`
        : undefined;
    const attachmentsCheckStr =
      currentAttachments.length > 0
        ? `${currentAttachments.map((a) => a.attachmentsCheck).join('\t')}\t`
        : undefined;

    submittingRef.current = true;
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

      submittedSuccessRef.current = true;
      disablePrevention();
      if (mountedRef.current) {
        setSubmitted(true);
        router.back();
      }
    } catch (err) {
      if (mountedRef.current) {
        ngaAlert('发送失败', err instanceof Error ? err.message : '发帖请求失败，请稍后重试');
      }
    } finally {
      if (!submittedSuccessRef.current) {
        submittingRef.current = false;
        if (mountedRef.current) {
          setSubmitting(false);
        }
      }
    }
  };

  const atAttachmentLimit = uploadedAttachments.length >= MAX_ATTACHMENTS;

  return (
    <KeyboardAvoidingView
      style={[styles.container, { backgroundColor: 'transparent' }]}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 88 : 80}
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
              disabled={submitting || uploading || submitted}
              onPress={handleSubmit}
              style={[
                styles.sendBtn,
                {
                  backgroundColor: palette.accent,
                  opacity: submitting || uploading || submitted ? 0.6 : 1,
                },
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

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(24, insets.bottom + 16) },
        ]}
        keyboardShouldPersistTaps="handled"
      >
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
          onSelectionChange={(e) => {
            selectionRef.current = e.nativeEvent.selection;
          }}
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
          onApplyDraft={(next) => {
            setContent(next);
            const endPos = next.length;
            selectionRef.current = { start: endPos, end: endPos };
          }}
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
                {uploadedAttachments.length} / {MAX_ATTACHMENTS}
              </Text>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.attachRow}>
              {uploadedAttachments.map((att) => (
                <View key={att.id} style={styles.attachThumbWrap}>
                  <Pressable
                    disabled={submitting || submitted}
                    onPress={() =>
                      insertAtCursor(`\n[img]${normalizeRelAttachUrl(att.url)}[/img]\n`)
                    }
                  >
                    <ExpoImage
                      source={{ uri: att.localUri }}
                      style={[styles.attachThumb, { borderColor: palette.glassBorder }]}
                      contentFit="cover"
                    />
                  </Pressable>
                  <Pressable
                    disabled={submitting || submitted}
                    onPress={() => handleRemoveAttachment(att)}
                    hitSlop={6}
                    style={[
                      styles.attachRemoveBtn,
                      {
                        backgroundColor: palette.danger,
                        opacity: submitting || submitted ? 0.5 : 1,
                      },
                    ]}
                  >
                    <Ionicons name="close" size={12} color="#FFFFFF" />
                  </Pressable>
                </View>
              ))}
              {!atAttachmentLimit ? (
                <Pressable
                  disabled={uploading || submitting || submitted || atAttachmentLimit}
                  onPress={handlePickAndUploadImages}
                  style={[
                    styles.attachAddSlot,
                    {
                      borderColor: palette.accent,
                      backgroundColor: palette.surfaceAlt,
                      opacity: submitting || submitted ? 0.55 : 1,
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
            disabled={uploading || submitting || submitted || atAttachmentLimit}
            onPress={handlePickAndUploadImages}
            style={[
              styles.toolChip,
              {
                backgroundColor:
                  uploading || atAttachmentLimit ? palette.surfaceAlt : palette.accent,
                borderColor: atAttachmentLimit ? palette.glassBorder : palette.accent,
                opacity: atAttachmentLimit || submitting || submitted ? 0.55 : 1,
              },
            ]}
          >
            {uploading ? (
              <ActivityIndicator size="small" color={palette.accent} />
            ) : (
              <Ionicons
                name="image-outline"
                size={16}
                color={atAttachmentLimit ? palette.textMuted : palette.accentText}
              />
            )}
            <Text
              style={[
                styles.toolChipText,
                {
                  color: uploading
                    ? palette.accent
                    : atAttachmentLimit
                      ? palette.textMuted
                      : palette.accentText,
                },
              ]}
            >
              {uploading ? '上传中…' : atAttachmentLimit ? `已满${MAX_ATTACHMENTS}张` : '上传图片'}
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
                onPress={() => insertAtCursor(t.snippet)}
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
                onPress={() => insertAtCursor(s.tag)}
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
