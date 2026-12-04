// AudioWorklet:麦克风 Float32 → 16kHz / 16bit PCM(每 40ms 一帧)
//
// - 在音频线程完成聚合、重采样、Int16 转换和 RMS 计算,主线程只处理语音状态机;
// - 重采样到 16kHz:AudioContext 未按请求的 sampleRate 创建时(部分 Safari)兜底;
// - 每帧 640 samples = 1280 bytes,正好是讯飞 ASR 的单帧大小。
class PcmCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.targetRate = 16000;
    this.ratio = sampleRate / this.targetRate; // >= 1
    this.frameSize = 640; // 40ms @ 16kHz
    this.out = new Float32Array(this.frameSize);
    this.outLen = 0;
    this.sum = 0;
    this.pos = 0; // 当前 chunk 内的输入采样位置(分数)
  }

  process(inputs) {
    const channel = inputs[0] && inputs[0][0];
    if (!channel) return true;

    while (this.pos < channel.length) {
      const i0 = Math.floor(this.pos);
      const i1 = Math.min(i0 + 1, channel.length - 1);
      const frac = this.pos - i0;
      const sample = channel[i0] * (1 - frac) + channel[i1] * frac;

      this.out[this.outLen] = sample;
      this.sum += sample * sample;
      this.outLen++;

      if (this.outLen === this.frameSize) {
        const rms = Math.sqrt(this.sum / this.frameSize);
        const pcm = new Int16Array(this.frameSize);
        for (let j = 0; j < this.frameSize; j++) {
          const v = Math.max(-1, Math.min(1, this.out[j]));
          pcm[j] = v < 0 ? v * 0x8000 : v * 0x7fff;
        }
        this.port.postMessage({ pcm, rms }, [pcm.buffer]);
        this.outLen = 0;
        this.sum = 0;
      }

      this.pos += this.ratio;
    }

    // 转成相对下一个 chunk 的偏移量,保证跨 chunk 的重采样连续
    this.pos -= channel.length;
    if (this.pos < 0) this.pos = 0;

    return true;
  }
}

registerProcessor('pcm-capture', PcmCapture);
