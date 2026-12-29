import { requireOptionalNativeModule } from 'expo-modules-core';

export interface ApkDownloadProgress {
  received: number;
  total: number;
  percent: number;
}

export interface ApkDownloadResult {
  filePath: string;
  size: number;
  sha256: string;
}

export interface ApkArchiveVerificationResult {
  ok: boolean;
  packageName: string | null;
  signatureMatches: boolean;
  error?: string;
}

export interface ExportApkResult {
  ok: boolean;
  displayPath?: string;
  error?: string;
}

interface IncomingShareEvent {
  payload?: string;
  shareId?: string;
}

interface NgaNativeToolsNative {
  setAppBrightnessAsync(value: number): Promise<boolean>;
  restoreSystemBrightnessAsync(): Promise<boolean>;
  getSystemBrightnessAsync(): Promise<number>;
  copyToClipboardAsync(text: string): Promise<boolean>;
  getClipboardTextAsync(): Promise<string>;
  consumeIncomingShareAsync?: () => Promise<string>;
  clearPendingIncomingShareAsync?: (shareId: string | null) => Promise<boolean>;
  getSecureItemAsync?: (key: string) => Promise<string | null>;
  setSecureItemAsync?: (key: string, value: string) => Promise<boolean>;
  deleteSecureItemAsync?: (key: string) => Promise<boolean>;
  clearWebViewCookiesAsync?: () => Promise<boolean>;
  downloadApkAsync(url: string, fileName: string): Promise<ApkDownloadResult>;
  cancelApkDownloadAsync(): Promise<boolean>;
  deleteCachedApkAsync?: (filePath: string | null) => Promise<boolean>;
  verifyApkArchiveAsync?: (filePath: string) => Promise<ApkArchiveVerificationResult>;
  exportApkToPublicDownloadsAsync?: (filePath: string, fileName: string) => Promise<ExportApkResult>;
  canRequestPackageInstallsAsync(): Promise<boolean>;
  openUnknownSourcesSettingsAsync(): Promise<boolean>;
  installApkAsync(filePath: string): Promise<boolean>;
  addListener?: (
    eventName: 'onDownloadProgress' | 'onIncomingShare',
    listener: (event: any) => void
  ) => { remove: () => void };
}

const nativeModule = requireOptionalNativeModule<NgaNativeToolsNative>('NgaNativeTools');

export const isNativeToolsAvailable = Boolean(nativeModule?.setAppBrightnessAsync);

export const isSecureStorageAvailable = Boolean(
  nativeModule?.getSecureItemAsync &&
    nativeModule?.setSecureItemAsync &&
    nativeModule?.deleteSecureItemAsync
);

export async function getSecureItemNative(key: string): Promise<string | null> {
  if (!nativeModule?.getSecureItemAsync || !key) return null;
  try {
    const val = await nativeModule.getSecureItemAsync(key);
    return typeof val === 'string' ? val : null;
  } catch {
    return null;
  }
}

export async function setSecureItemNative(key: string, value: string): Promise<boolean> {
  if (!nativeModule?.setSecureItemAsync || !key) return false;
  try {
    return Boolean(await nativeModule.setSecureItemAsync(key, value));
  } catch {
    return false;
  }
}

export async function deleteSecureItemNative(key: string): Promise<boolean> {
  if (!nativeModule?.deleteSecureItemAsync || !key) return false;
  try {
    return Boolean(await nativeModule.deleteSecureItemAsync(key));
  } catch {
    return false;
  }
}

export async function clearWebViewCookiesNative(): Promise<boolean> {
  if (!nativeModule?.clearWebViewCookiesAsync) return false;
  try {
    return Boolean(await nativeModule.clearWebViewCookiesAsync());
  } catch {
    return false;
  }
}

export async function setAppBrightness(value: number): Promise<boolean> {
  if (!nativeModule?.setAppBrightnessAsync) return false;
  try {
    return await nativeModule.setAppBrightnessAsync(Math.max(0.02, Math.min(1, value)));
  } catch {
    return false;
  }
}

export async function restoreSystemBrightness(): Promise<boolean> {
  if (!nativeModule?.restoreSystemBrightnessAsync) return false;
  try {
    return await nativeModule.restoreSystemBrightnessAsync();
  } catch {
    return false;
  }
}

export async function getSystemBrightness(): Promise<number> {
  if (!nativeModule?.getSystemBrightnessAsync) return 0.5;
  try {
    const val = await nativeModule.getSystemBrightnessAsync();
    return Number.isFinite(val) ? Math.max(0.02, Math.min(1, val)) : 0.5;
  } catch {
    return 0.5;
  }
}

let lastSelfCopiedText = '';

export function getLastSelfCopiedText(): string {
  return lastSelfCopiedText;
}

export async function copyTextNative(text: string): Promise<boolean> {
  lastSelfCopiedText = text.trim();
  if (!nativeModule?.copyToClipboardAsync) return false;
  try {
    return await nativeModule.copyToClipboardAsync(text);
  } catch {
    return false;
  }
}

export async function getClipboardTextNative(): Promise<string> {
  if (!nativeModule?.getClipboardTextAsync) return '';
  try {
    return (await nativeModule.getClipboardTextAsync()) || '';
  } catch {
    return '';
  }
}

export async function consumeIncomingShareNative(): Promise<string> {
  if (!nativeModule?.consumeIncomingShareAsync) return '';
  try {
    return (await nativeModule.consumeIncomingShareAsync()) || '';
  } catch {
    return '';
  }
}

export async function clearPendingIncomingShareNative(shareId?: string | null): Promise<boolean> {
  if (!nativeModule?.clearPendingIncomingShareAsync) return false;
  try {
    return Boolean(await nativeModule.clearPendingIncomingShareAsync(shareId ?? null));
  } catch {
    return false;
  }
}

export function subscribeIncomingShare(
  listener: (payload: string) => void
): () => void {
  if (!nativeModule?.addListener) {
    return () => undefined;
  }
  const sub = nativeModule.addListener('onIncomingShare', (ev: IncomingShareEvent) => {
    if (ev?.shareId) {
      clearPendingIncomingShareNative(ev.shareId).catch(() => undefined);
    }
    if (ev?.payload) {
      listener(ev.payload);
    }
  });
  return () => {
    try {
      sub?.remove?.();
    } catch {
      // ignore
    }
  };
}

export function subscribeApkDownloadProgress(
  listener: (progress: ApkDownloadProgress) => void
): () => void {
  if (!nativeModule?.addListener) {
    return () => undefined;
  }
  const sub = nativeModule.addListener('onDownloadProgress', listener);
  return () => {
    try {
      sub?.remove?.();
    } catch {
      // ignore
    }
  };
}

export async function downloadApkNative(
  url: string,
  fileName: string
): Promise<ApkDownloadResult> {
  if (!nativeModule?.downloadApkAsync) {
    throw new Error('当前环境不支持原生应用内下载');
  }
  return nativeModule.downloadApkAsync(url, fileName);
}

export async function cancelApkDownloadNative(): Promise<boolean> {
  if (!nativeModule?.cancelApkDownloadAsync) return false;
  try {
    return await nativeModule.cancelApkDownloadAsync();
  } catch {
    return false;
  }
}

export async function deleteCachedApkNative(filePath?: string | null): Promise<boolean> {
  if (!nativeModule?.deleteCachedApkAsync) return false;
  try {
    return Boolean(await nativeModule.deleteCachedApkAsync(filePath ?? null));
  } catch {
    return false;
  }
}

export async function verifyApkArchiveNative(
  filePath: string
): Promise<ApkArchiveVerificationResult> {
  if (!nativeModule?.verifyApkArchiveAsync) {
    return {
      ok: false,
      packageName: null,
      signatureMatches: false,
      error: '当前环境不支持原生 APK 签名校验',
    };
  }
  try {
    const res = await nativeModule.verifyApkArchiveAsync(filePath);
    return {
      ok: Boolean(res?.ok),
      packageName: typeof res?.packageName === 'string' ? res.packageName : null,
      signatureMatches: Boolean(res?.signatureMatches),
      error: typeof res?.error === 'string' && res.error ? res.error : undefined,
    };
  } catch (err) {
    return {
      ok: false,
      packageName: null,
      signatureMatches: false,
      error: err instanceof Error ? err.message : 'APK 校验失败',
    };
  }
}

export async function exportApkToPublicDownloadsNative(
  filePath: string,
  fileName: string
): Promise<ExportApkResult> {
  if (!nativeModule?.exportApkToPublicDownloadsAsync) {
    return { ok: false, error: '当前环境不支持导出到下载目录' };
  }
  try {
    const res = await nativeModule.exportApkToPublicDownloadsAsync(filePath, fileName);
    return {
      ok: Boolean(res?.ok),
      displayPath: typeof res?.displayPath === 'string' ? res.displayPath : undefined,
      error: typeof res?.error === 'string' && res.error ? res.error : undefined,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : '导出安装包失败',
    };
  }
}

export async function canRequestPackageInstalls(): Promise<boolean> {
  if (!nativeModule?.canRequestPackageInstallsAsync) return true;
  try {
    return await nativeModule.canRequestPackageInstallsAsync();
  } catch {
    return true;
  }
}

export async function openUnknownSourcesSettings(): Promise<boolean> {
  if (!nativeModule?.openUnknownSourcesSettingsAsync) return false;
  try {
    return await nativeModule.openUnknownSourcesSettingsAsync();
  } catch {
    return false;
  }
}

export async function installApkNative(filePath: string): Promise<boolean> {
  if (!nativeModule?.installApkAsync) return false;
  try {
    return await nativeModule.installApkAsync(filePath);
  } catch {
    return false;
  }
}
