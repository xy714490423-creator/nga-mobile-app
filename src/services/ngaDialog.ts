export interface NgaDialogButton {
  text?: string;
  onPress?: () => void;
  style?: 'default' | 'cancel' | 'destructive';
}

export interface NgaDialogOptions {
  cancelable?: boolean;
  onDismiss?: () => void;
}

export interface NormalizedNgaDialogButton {
  text: string;
  onPress?: () => void;
  style: 'default' | 'cancel' | 'destructive';
}

export interface NgaDialogItem {
  id: number;
  title: string;
  message?: string;
  buttons: NormalizedNgaDialogButton[];
  cancelable: boolean;
  onDismiss?: () => void;
}

export type NgaDialogTone = 'success' | 'danger' | 'warning' | 'info';

export function inferDialogTone(title: string): NgaDialogTone {
  const t = (title || '').trim();
  if (/成功|已签到|已签|已保存|已添加|已完成/.test(t)) return 'success';
  if (/失败|错误|移除|清空|删除|退出/.test(t)) return 'danger';
  if (/登录|权限|缺少|请填写|为空|稍候|未找到/.test(t)) return 'warning';
  return 'info';
}

type DialogListener = (current: NgaDialogItem | null) => void;

let nextId = 1;
const queue: NgaDialogItem[] = [];
const listeners = new Set<DialogListener>();

function notify(): void {
  const head = queue[0] ?? null;
  for (const fn of listeners) {
    fn(head);
  }
}

export function subscribeNgaDialog(listener: DialogListener): () => void {
  listeners.add(listener);
  listener(queue[0] ?? null);
  return () => {
    listeners.delete(listener);
  };
}

export function dismissNgaDialog(id?: number): NgaDialogItem | null {
  if (queue.length === 0) return null;
  if (id !== undefined && queue[0].id !== id) {
    const idx = queue.findIndex((x) => x.id === id);
    if (idx >= 0) {
      const [removed] = queue.splice(idx, 1);
      return removed;
    }
    return null;
  }
  const [shifted] = queue.shift() ? [queue[0]] : [null];
  notify();
  return shifted;
}

export function popCurrentNgaDialog(): NgaDialogItem | null {
  if (queue.length === 0) return null;
  const item = queue.shift() ?? null;
  notify();
  return item;
}

export function clearAllNgaDialogs(): void {
  queue.length = 0;
  notify();
}

/**
 * Drop-in themed replacement for React Native's native `Alert.alert(...)`.
 */
export function ngaAlert(
  title: string,
  message?: string,
  buttons?: NgaDialogButton[],
  options?: NgaDialogOptions
): void {
  const normalized: NormalizedNgaDialogButton[] =
    buttons && buttons.length > 0
      ? buttons.map((b) => ({
          text: (b.text && b.text.trim()) || '确定',
          onPress: b.onPress,
          style: b.style || 'default',
        }))
      : [{ text: '知道了', style: 'default' }];

  const hasCancel = normalized.some((b) => b.style === 'cancel');
  const cancelable =
    options?.cancelable !== undefined ? options.cancelable : normalized.length === 1 || hasCancel;

  queue.push({
    id: nextId++,
    title: title || '提示',
    message: message && message.trim() ? message.trim() : undefined,
    buttons: normalized,
    cancelable,
    onDismiss: options?.onDismiss,
  });
  notify();
}
