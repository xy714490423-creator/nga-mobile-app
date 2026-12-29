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
const settledDismissIds = new Set<number>();

function markDismissSettled(id: number): void {
  settledDismissIds.add(id);
  if (settledDismissIds.size > 512) {
    // Prevent unbounded growth over very long sessions
    const first = settledDismissIds.values().next().value;
    if (first !== undefined) settledDismissIds.delete(first);
  }
}

function invokeDismissOnce(item: NgaDialogItem | null | undefined): void {
  if (!item) return;
  if (settledDismissIds.has(item.id)) return;
  if (item.onDismiss) {
    try {
      item.onDismiss();
    } catch {
      // Isolate caller onDismiss errors
    }
  }
  markDismissSettled(item.id);
}

export function settleNgaDialogDismiss(item: NgaDialogItem | null | undefined): void {
  invokeDismissOnce(item);
}

function notify(): void {
  const head = queue[0] ?? null;
  for (const fn of Array.from(listeners)) {
    try {
      fn(head);
    } catch {
      // Isolate faulty listener so other subscribers still update
    }
  }
}

export function getCurrentNgaDialog(): NgaDialogItem | null {
  return queue[0] ?? null;
}

export function isNgaDialogOpen(): boolean {
  return queue.length > 0;
}

/**
 * Only returns a button explicitly marked `style === 'cancel'` so backdrop taps
 * and hardware back presses never forcibly execute a primary action's onPress.
 */
export function resolveBackdropDismissButton(
  item: NgaDialogItem | null | undefined
): NormalizedNgaDialogButton | undefined {
  if (!item) return undefined;
  return item.buttons.find((b) => b.style === 'cancel');
}

export function subscribeNgaDialog(listener: DialogListener): () => void {
  listeners.add(listener);
  try {
    listener(queue[0] ?? null);
  } catch {
    // Isolate initial subscriber error
  }
  return () => {
    listeners.delete(listener);
  };
}

export function dismissNgaDialog(
  id?: number,
  opts?: { silent?: boolean }
): NgaDialogItem | null {
  if (queue.length === 0) return null;
  let removed: NgaDialogItem | null = null;
  if (id !== undefined) {
    const idx = queue.findIndex((x) => x.id === id);
    if (idx < 0) return null;
    [removed] = queue.splice(idx, 1);
  } else {
    removed = queue.shift() ?? null;
  }
  notify();
  if (!opts?.silent) {
    invokeDismissOnce(removed);
  }
  return removed;
}

export function popCurrentNgaDialog(): NgaDialogItem | null {
  return dismissNgaDialog(undefined, { silent: true });
}

export function clearAllNgaDialogs(): void {
  if (queue.length === 0) {
    notify();
    return;
  }
  const cleared = queue.splice(0, queue.length);
  notify();
  for (const item of cleared) {
    invokeDismissOnce(item);
  }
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

  const dialogId = nextId++;
  const rawOnDismiss = options?.onDismiss;
  const guardedOnDismiss = rawOnDismiss
    ? () => {
        if (settledDismissIds.has(dialogId)) return;
        markDismissSettled(dialogId);
        try {
          rawOnDismiss();
        } catch {
          // Isolate caller onDismiss errors
        }
      }
    : undefined;

  queue.push({
    id: dialogId,
    title: title || '提示',
    message: message && message.trim() ? message.trim() : undefined,
    buttons: normalized,
    cancelable,
    onDismiss: guardedOnDismiss,
  });
  notify();
}
