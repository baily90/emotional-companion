import { describe, expect, it } from 'vitest';
import { normalizeFileId } from './minimax-voice';

describe('normalizeFileId', () => {
  it('数字原样保留', () => {
    expect(normalizeFileId(473485971108381)).toBe(473485971108381);
  });

  it('数字字符串转成 number(字符串会导致 voice_clone 2013)', () => {
    expect(normalizeFileId('473485971108381')).toBe(473485971108381);
    expect(normalizeFileId(' 123 ')).toBe(123);
  });

  it('非数字 ID 保持字符串', () => {
    expect(normalizeFileId('file_abc')).toBe('file_abc');
  });
});
