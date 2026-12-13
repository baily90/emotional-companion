import { describe, expect, it } from 'vitest';
import { encodeWav, floatTo16BitPCM, resampleTo16k, rmsOf, uint8ToBase64 } from './audio';
import { parseWavInfo } from './wav-info';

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

  it('encodeWav 输出合法的 16bit 单声道 WAV', async () => {
    const blob = encodeWav(new Float32Array([0, 0.5, -0.5]), 16000);
    expect(blob.type).toBe('audio/wav');
    const buf = Buffer.from(await blob.arrayBuffer());

    expect(buf.toString('ascii', 0, 4)).toBe('RIFF');
    expect(buf.toString('ascii', 8, 12)).toBe('WAVE');
    expect(buf.readUInt16LE(20)).toBe(1); // PCM
    expect(buf.readUInt16LE(22)).toBe(1); // 单声道
    expect(buf.readUInt32LE(24)).toBe(16000);
    expect(buf.readUInt16LE(34)).toBe(16);
    expect(buf.readUInt32LE(40)).toBe(6); // 3 samples * 2 bytes
    expect(buf.length).toBe(50);

    const info = parseWavInfo(new Uint8Array(buf));
    expect(info).not.toBeNull();
    expect(info!.sampleRate).toBe(16000);
    expect(info!.channels).toBe(1);
    expect(info!.duration).toBeCloseTo(3 / 16000);
  });
});
