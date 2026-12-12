import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dismissToast, getToasts, resetToasts, subscribeToasts, toast } from './toast';

describe('toast store', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resetToasts();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('新增 toast 会通知订阅者并带出消息', () => {
    const listener = vi.fn();
    subscribeToasts(listener);

    toast('登录已失效,请重新登录');

    expect(listener).toHaveBeenCalledTimes(1);
    expect(getToasts()).toHaveLength(1);
    expect(getToasts()[0].message).toBe('登录已失效,请重新登录');
  });

  it('到期后自动消失', () => {
    toast('hi', 1000);

    vi.advanceTimersByTime(999);
    expect(getToasts()).toHaveLength(1);

    vi.advanceTimersByTime(1);
    expect(getToasts()).toHaveLength(0);
  });

  it('duration <= 0 时不自动消失', () => {
    toast('常驻', 0);
    vi.advanceTimersByTime(60_000);
    expect(getToasts()).toHaveLength(1);
  });

  it('取消订阅后不再收到通知', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeToasts(listener);
    unsubscribe();

    toast('不应通知');
    expect(listener).not.toHaveBeenCalled();
  });

  it('无变化时快照引用稳定(满足 useSyncExternalStore 要求)', () => {
    const first = getToasts();
    expect(getToasts()).toBe(first);

    const id = toast('a');
    const second = getToasts();
    expect(second).not.toBe(first);

    dismissToast(id);
    expect(getToasts()).not.toBe(second);
  });
});
