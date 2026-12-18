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

interface NgaNativeToolsNative {
  setAppBrightnessAsync(value: number): Promise<boolean>;
  restoreSystemBrightnessAsync(): Promise<boolean>;
  getSystemBrightnessAsync(): Promise<number>;
  copyToClipboardAsync(text: string): Promise<boolean>;
  getClipboardTextAsync?: () => Promise<string>;
  consumeIncomingShareAsync?: () => Promise<string>;
  downloadApkAsync(url: string, fileName: string): Promise<ApkDownloadResult>;
  cancelApkDownloadAsync(): Promise<boolean>;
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

export function subscribeIncomingShare(
  listener: (payload: string) => void
): () => void {
  if (!nativeModule?.addListener) {
    return () => undefined;
  }
  const sub = nativeModule.addListener('onIncomingShare', (ev: { payload?: string }) => {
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
