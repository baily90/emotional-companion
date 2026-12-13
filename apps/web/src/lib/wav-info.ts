// WAV 头解析(服务端校验时长用,纯函数便于单测)

export type WavInfo = { sampleRate: number; channels: number; bitsPerSample: number; duration: number };

function fourCC(view: DataView, offset: number): string {
  return String.fromCharCode(
    view.getUint8(offset),
    view.getUint8(offset + 1),
    view.getUint8(offset + 2),
    view.getUint8(offset + 3),
  );
}

/**
 * 解析 WAV 基本信息;不是合法 WAV 时返回 null。
 * 只做校验用途,不读取音频内容。
 */
export function parseWavInfo(buf: Uint8Array): WavInfo | null {
  if (buf.length < 44) return null;
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  if (fourCC(view, 0) !== 'RIFF' || fourCC(view, 8) !== 'WAVE') return null;

  let sampleRate = 0;
  let channels = 0;
  let bitsPerSample = 0;
  let dataSize = -1;

  let offset = 12;
  while (offset + 8 <= buf.length) {
    const id = fourCC(view, offset);
    const size = view.getUint32(offset + 4, true);
    const body = offset + 8;

    if (id === 'fmt ' && body + 16 <= buf.length) {
      channels = view.getUint16(body + 2, true);
      sampleRate = view.getUint32(body + 4, true);
      bitsPerSample = view.getUint16(body + 14, true);
    } else if (id === 'data') {
      dataSize = Math.min(size, Math.max(0, buf.length - body));
    }

    // chunk 按偶数字节对齐
    offset = body + size + (size & 1);
    if (size === 0 && id !== 'data') offset = body; // 防止异常文件死循环
    if (id === 'data' && dataSize >= 0) break;
  }

  if (!sampleRate || !channels || !bitsPerSample || dataSize < 0) return null;
  const bytesPerSample = bitsPerSample / 8;
  const duration = dataSize / (sampleRate * channels * bytesPerSample);
  return { sampleRate, channels, bitsPerSample, duration };
}
