import { Ionicons } from '@expo/vector-icons';
import { Stack, useRouter } from 'expo-router';
import React, { useCallback, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import type { AndroidWebViewProps } from 'react-native-webview/lib/WebViewTypes';

interface WebViewHandle {
  injectJavaScript: (script: string) => void;
}

const NativeWebView = WebView as unknown as React.ComponentType<
  AndroidWebViewProps & { ref?: React.Ref<WebViewHandle | null> }
>;

import { useApp } from '@/context/AppContext';
import { parseCookieString } from '@/services/ngaJson';

const NGA_LOGIN_URL = 'https://bbs.nga.cn/nuke.php?__lib=login&__act=account';

const INJECTED_LOGIN_HOOK = `
(function() {
  if (window.__ngaHookInstalled) return true;
  window.__ngaHookInstalled = true;

  function emit(uid, cid, cookieStr) {
    try {
      window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify({
        type: 'NGA_LOGIN_SUCCESS',
        uid: String(uid || ''),
        cid: String(cid || ''),
        cookie: String(cookieStr || '')
      }));
    } catch (e) {}
  }

  function checkCookie() {
    try {
      var c = document.cookie || '';
      var uidM = c.match(/(?:^|;\\s*)ngaPassportUid=([^;]+)/);
      var cidM = c.match(/(?:^|;\\s*)ngaPassportCid=([^;]+)/);
      if (uidM && cidM && uidM[1] && cidM[1]) {
        emit(decodeURIComponent(uidM[1]), decodeURIComponent(cidM[1]), c);
        return true;
      }
    } catch (e) {}
    return false;
  }

  function hookApi() {
    try {
      if (window.__API && window.__API.get && !window.__API.__rnHooked) {
        var origGet = window.__API.get;
        window.__API.__rnHooked = true;
        window.__API.get = function(name, arg) {
          if (name === 'loginSuccess' && arg) {
            try {
              var parsed = typeof arg === 'string' ? JSON.parse(arg) : arg;
              if (parsed && parsed.uid && parsed.token) {
                emit(parsed.uid, parsed.token, document.cookie || '');
              }
            } catch (err) {}
          }
          return origGet.apply(this, arguments);
        };
      }
    } catch (e) {}
  }

  try {
    var origSubmit = HTMLFormElement.prototype.submit;
    HTMLFormElement.prototype.submit = function() {
      try {
        if (this.action && this.action.indexOf('login_set_cookie_quick') !== -1) {
          var u = this.querySelector('input[name="uid"]');
          var c = this.querySelector('input[name="cid"]');
          if (u && c && u.value && c.value) {
            emit(u.value, c.value, document.cookie || '');
          }
        }
      } catch (e) {}
      return origSubmit.apply(this, arguments);
    };
  } catch (e) {}

  hookApi();
  var timer = setInterval(function() {
    hookApi();
    if (checkCookie()) {
      clearInterval(timer);
    }
  }, 800);
})();
true;
`;

export default function LoginScreen() {
  const router = useRouter();
  const { palette, loginWithCredentials } = useApp();
  const webViewRef = useRef<WebViewHandle | null>(null);

  const [mode, setMode] = useState<'webview' | 'cookie'>(
    Platform.OS === 'web' ? 'cookie' : 'webview'
  );
  const [cookieInput, setCookieInput] = useState('');
  const [uidInput, setUidInput] = useState('');
  const [cidInput, setCidInput] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [webLoading, setWebLoading] = useState(true);
  const handledRef = useRef(false);

  const completeLogin = useCallback(
    async (uid: string, cid: string, extraCookie?: string) => {
      if (verifying) return;
      setVerifying(true);
      try {
        const profile = await loginWithCredentials(uid, cid, extraCookie);
        Alert.alert(
          '登录成功',
          `欢迎回来，${profile?.username || `UID ${uid}`}！`,
          [{ text: '确定', onPress: () => router.back() }]
        );
      } catch (err) {
        handledRef.current = false;
        Alert.alert(
          '登录验证失败',
          err instanceof Error
            ? err.message
            : '未能通过 NGA 登录状态校验，请检查 Cookie 或重新登录。'
        );
      } finally {
        setVerifying(false);
      }
    },
    [loginWithCredentials, router, verifying]
  );

  const handleWebViewMessage = useCallback(
    (event: WebViewMessageEvent) => {
      try {
        const payload = JSON.parse(event.nativeEvent.data);
        if (payload?.type === 'NGA_LOGIN_SUCCESS' && payload.uid && payload.cid) {
          if (handledRef.current) return;
          handledRef.current = true;
          completeLogin(payload.uid, payload.cid);
        } else if (payload?.type === 'NGA_COOKIE_CHECK') {
          const parsed = parseCookieString(payload.cookie || '');
          if (parsed) {
            completeLogin(parsed.uid, parsed.cid, parsed.extraCookie);
          } else {
            Alert.alert('未检测到登录凭证', '请先在网页内完成登录操作，或改用手动 Cookie 导入。');
          }
        }
      } catch {
        // ignore non-JSON WebView messages
      }
    },
    [completeLogin]
  );

  const handleManualImport = () => {
    if (cookieInput.trim()) {
      const parsed = parseCookieString(cookieInput);
      if (!parsed) {
        Alert.alert(
          'Cookie 格式不完整',
          '未能识别到 ngaPassportUid 和 ngaPassportCid，请粘贴完整 Cookie 或在下方分别填写 UID 与 CID。'
        );
        return;
      }
      completeLogin(parsed.uid, parsed.cid, parsed.extraCookie);
      return;
    }

    if (!uidInput.trim() || !cidInput.trim()) {
      Alert.alert('请填写凭证', '请粘贴完整 Cookie，或者分别输入 ngaPassportUid 和 ngaPassportCid。');
      return;
    }
    completeLogin(uidInput.trim(), cidInput.trim());
  };

  return (
    <View style={[styles.container, { backgroundColor: palette.background }]}>
      <Stack.Screen options={{ title: '登录 NGA 账号' }} />

      {/* Mode Switch */}
      <View
        style={[
          styles.modeBar,
          { backgroundColor: palette.surface, borderBottomColor: palette.border },
        ]}
      >
        {Platform.OS !== 'web' ? (
          <Pressable
            onPress={() => setMode('webview')}
            style={[
              styles.modeBtn,
              {
                backgroundColor: mode === 'webview' ? palette.accent : palette.surfaceAlt,
              },
            ]}
          >
            <Text
              style={[
                styles.modeText,
                { color: mode === 'webview' ? palette.accentText : palette.textSecondary },
              ]}
            >
              网页登录 (推荐)
            </Text>
          </Pressable>
        ) : null}
        <Pressable
          onPress={() => setMode('cookie')}
          style={[
            styles.modeBtn,
            {
              backgroundColor: mode === 'cookie' ? palette.accent : palette.surfaceAlt,
            },
          ]}
        >
          <Text
            style={[
              styles.modeText,
              { color: mode === 'cookie' ? palette.accentText : palette.textSecondary },
            ]}
          >
            Cookie / UID+CID 导入
          </Text>
        </Pressable>
      </View>

      {verifying ? (
        <View style={[styles.verifyingBanner, { backgroundColor: palette.accentSoft }]}>
          <ActivityIndicator size="small" color={palette.accent} />
          <Text style={[styles.verifyingText, { color: palette.accent }]}>
            正在验证 NGA 登录凭证…
          </Text>
        </View>
      ) : null}

      {mode === 'webview' && Platform.OS !== 'web' ? (
        <View style={styles.webWrap}>
          <View
            style={[
              styles.webHintBar,
              { backgroundColor: palette.surfaceAlt, borderBottomColor: palette.border },
            ]}
          >
            <Text style={[styles.webHintText, { color: palette.textSecondary }]}>
              登录成功后将自动捕获凭证并返回；如未自动跳转可点右侧提取。
            </Text>
            <Pressable
              onPress={() => {
                webViewRef.current?.injectJavaScript(`
                  try {
                    window.ReactNativeWebView.postMessage(JSON.stringify({
                      type: 'NGA_COOKIE_CHECK',
                      cookie: document.cookie || ''
                    }));
                  } catch (e) {}
                  true;
                `);
              }}
              style={[styles.extractBtn, { backgroundColor: palette.accent }]}
            >
              <Text style={{ color: palette.accentText, fontSize: 12, fontWeight: '700' }}>
                提取凭证
              </Text>
            </Pressable>
          </View>

          {webLoading ? (
            <View style={styles.webLoader}>
              <ActivityIndicator size="small" color={palette.accent} />
              <Text style={{ color: palette.textMuted, fontSize: 12 }}>正在打开 NGA 通行证…</Text>
            </View>
          ) : null}

          <NativeWebView
            ref={webViewRef}
            source={{ uri: NGA_LOGIN_URL }}
            javaScriptEnabled
            domStorageEnabled
            thirdPartyCookiesEnabled
            injectedJavaScript={INJECTED_LOGIN_HOOK}
            onMessage={handleWebViewMessage}
            onLoadStart={() => setWebLoading(true)}
            onLoadEnd={() => {
              setWebLoading(false);
              webViewRef.current?.injectJavaScript(INJECTED_LOGIN_HOOK);
            }}
            style={styles.webView}
          />
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.cookieContainer}>
          <View
            style={[
              styles.card,
              { backgroundColor: palette.card, borderColor: palette.border },
            ]}
          >
            <Text style={[styles.cardTitle, { color: palette.text }]}>
              方式一：粘贴完整 Cookie
            </Text>
            <Text style={[styles.cardDesc, { color: palette.textSecondary }]}>
              在电脑或手机浏览器登录 bbs.nga.cn 后，复制包含 ngaPassportUid 与 ngaPassportCid 的 Cookie 字符串粘贴到此处。
            </Text>
            <TextInput
              value={cookieInput}
              onChangeText={setCookieInput}
              placeholder="例如: ngaPassportUid=123456; ngaPassportCid=X8a..."
              placeholderTextColor={palette.textMuted}
              multiline
              numberOfLines={4}
              style={[
                styles.textarea,
                {
                  color: palette.text,
                  borderColor: palette.border,
                  backgroundColor: palette.background,
                },
              ]}
            />
          </View>

          <View
            style={[
              styles.card,
              { backgroundColor: palette.card, borderColor: palette.border },
            ]}
          >
            <Text style={[styles.cardTitle, { color: palette.text }]}>
              方式二：分别填写 UID 与 CID
            </Text>
            <TextInput
              value={uidInput}
              onChangeText={setUidInput}
              placeholder="ngaPassportUid（纯数字 UID）"
              placeholderTextColor={palette.textMuted}
              keyboardType="number-pad"
              style={[
                styles.input,
                {
                  color: palette.text,
                  borderColor: palette.border,
                  backgroundColor: palette.background,
                },
              ]}
            />
            <TextInput
              value={cidInput}
              onChangeText={setCidInput}
              placeholder="ngaPassportCid（登录 Token）"
              placeholderTextColor={palette.textMuted}
              autoCapitalize="none"
              style={[
                styles.input,
                {
                  color: palette.text,
                  borderColor: palette.border,
                  backgroundColor: palette.background,
                },
              ]}
            />
          </View>

          <Pressable
            disabled={verifying}
            onPress={handleManualImport}
            style={[
              styles.submitBtn,
              { backgroundColor: palette.accent, opacity: verifying ? 0.6 : 1 },
            ]}
          >
            <Ionicons name="checkmark-circle-outline" size={18} color={palette.accentText} />
            <Text style={[styles.submitText, { color: palette.accentText }]}>
              验证并登录
            </Text>
          </Pressable>
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  modeBar: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  modeBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 10,
    alignItems: 'center',
  },
  modeText: {
    fontSize: 13,
    fontWeight: '700',
  },
  verifyingBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 10,
  },
  verifyingText: {
    fontSize: 13,
    fontWeight: '700',
  },
  webWrap: { flex: 1 },
  webHintBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: 1,
  },
  webHintText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 16,
  },
  extractBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  webLoader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 8,
  },
  webView: { flex: 1 },
  cookieContainer: {
    padding: 14,
    gap: 14,
  },
  card: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 14,
    gap: 10,
  },
  cardTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  cardDesc: {
    fontSize: 12,
    lineHeight: 18,
  },
  textarea: {
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
    fontSize: 13,
    minHeight: 90,
    textAlignVertical: 'top',
  },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  submitBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 13,
    borderRadius: 12,
  },
  submitText: {
    fontSize: 15,
    fontWeight: '700',
  },
});
