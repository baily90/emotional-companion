import { describe, expect, it } from 'vitest';
import { floatTo16BitPCM, resampleTo16k, rmsOf, uint8ToBase64 } from './audio';

describe('audio utils', () => {
  it('Float32 → Int16 并做削波', () => {
    const out = floatTo16BitPCM(new Float32Array([0, 1, -1, 2, -2]));
    expect(Array.from(out)).toEqual([0, 32767, -32768, 32767, -32768]);
  });

  it('RMS 计算', () => {
    expect(rmsOf(new Float32Array([1, -1]))).toBeCloseTo(1);
    expect(rmsOf(new Float32Array([]))).toBe(0);
  });

  it('48k → 16k 重采样后长度约为 1/3', () => {
    const input = new Float32Array(48);
    const out = resampleTo16k(input, 48000);
    expect(out.length).toBe(16);
  });

  it('16k 输入不重采样', () => {
    const input = new Float32Array([0.1, 0.2, 0.3]);
    expect(resampleTo16k(input, 16000)).toBe(input);
  });

  it('Uint8Array → base64', () => {
    expect(uint8ToBase64(new Uint8Array([72, 105]))).toBe('SGk=');
  });
});
