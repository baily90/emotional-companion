import { describe, expect, it } from 'vitest';
import { IDLE_STOP_MS, shouldStopIdle } from './idle';
import type { Mode } from './chat-types';

const base = {
  micOn: true,
  lastValidInput: 0,
  now: IDLE_STOP_MS + 1,
};

describe('shouldStopIdle', () => {
  it('listening 且超过 30s 无有效输入时关闭', () => {
    expect(shouldStopIdle({ ...base, mode: 'listening' })).toBe(true);
  });

  it('不足 30s 不关闭', () => {
    expect(shouldStopIdle({ ...base, mode: 'listening', now: IDLE_STOP_MS - 1 })).toBe(false);
  });

  it.each(['speaking', 'thinking', 'playing'] as Mode[])(
    '%s 状态不关闭(TTS/思考/说话期间不计时)',
    (mode) => {
      expect(shouldStopIdle({ ...base, mode })).toBe(false);
    },
  );

  it('idle(麦克风已关)不重复关闭', () => {
    expect(shouldStopIdle({ ...base, mode: 'idle' })).toBe(false);
  });

  it('麦克风未开启时不关闭', () => {
    expect(shouldStopIdle({ ...base, mode: 'listening', micOn: false })).toBe(false);
  });
});
