// 极简全局 toast:不引入 UI 库,用模块级 store + useSyncExternalStore 驱动渲染。
// 任何非 React 代码(请求封装、事件回调)都能直接调用 toast()。

export type ToastItem = { id: number; message: string };

const EMPTY: readonly ToastItem[] = [];
let items: readonly ToastItem[] = EMPTY;
let seq = 0;
const listeners = new Set<() => void>();

function emit() {
  for (const fn of listeners) fn();
}

/** 弹出一条 toast;durationMs <= 0 表示不自动消失 */
export function toast(message: string, durationMs = 2600): number {
  const id = ++seq;
  items = [...items, { id, message }];
  emit();
  if (durationMs > 0) setTimeout(() => dismissToast(id), durationMs);
  return id;
}

export function dismissToast(id: number): void {
  const next = items.filter((t) => t.id !== id);
  if (next.length === items.length) return;
  items = next;
  emit();
}

export function subscribeToasts(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getToasts(): readonly ToastItem[] {
  return items;
}

/** SSR / 首帧快照:必须是稳定引用,否则 useSyncExternalStore 会无限重渲染 */
export function getServerToasts(): readonly ToastItem[] {
  return EMPTY;
}

/** 仅测试用:清空 store,避免用例间互相影响 */
export function resetToasts(): void {
  items = EMPTY;
  listeners.clear();
}
