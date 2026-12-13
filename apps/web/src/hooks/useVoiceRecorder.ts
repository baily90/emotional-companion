'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { encodeWav, resampleTo16k, rmsOf } from '@/lib/audio';

export const MIN_RECORD_SECONDS = 10;
export const MAX_RECORD_SECONDS = 45;
const LEVEL_COUNT = 24;

type Options = {
  // 录音结束且时长达标时回调(WAV Blob + 实际秒数)
  onComplete: (blob: Blob, seconds: number) => void;
};

// 音色复刻录音:AudioContext 采集 PCM → 16k WAV
// 不用 MediaRecorder,是因为 Chrome 出 webm,而 MiniMax 只接受 mp3/m4a/wav。
export function useVoiceRecorder({ onComplete }: Options) {
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [levels, setLevels] = useState<number[]>(() => new Array(LEVEL_COUNT).fill(0));
  const [error, setError] = useState<string | null>(null);

  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  const streamRef = useRef<MediaStream | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const procRef = useRef<ScriptProcessorNode | null>(null);
  const sinkRef = useRef<GainNode | null>(null);
  const chunksRef = useRef<Float32Array[]>([]);
  const levelsRef = useRef<number[]>(new Array(LEVEL_COUNT).fill(0));
  const startedAtRef = useRef(0);
  const timerRef = useRef<number | null>(null);
  const recordingRef = useRef(false);
  const lastPaintRef = useRef(0);
  const mountedRef = useRef(true);
  const stopRef = useRef<(emit: boolean) => void>(() => {});

  const cleanup = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    try {
      procRef.current?.disconnect();
      sourceRef.current?.disconnect();
      sinkRef.current?.disconnect();
    } catch {
      // 节点可能已断开
    }
    procRef.current = null;
    sourceRef.current = null;
    sinkRef.current = null;

    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;

    const ctx = ctxRef.current;
    ctxRef.current = null;
    if (ctx && ctx.state !== 'closed') void ctx.close().catch(() => {});
  }, []);

  const stop = useCallback(
    (emit: boolean) => {
      if (!recordingRef.current) return;
      recordingRef.current = false;
      if (mountedRef.current) setRecording(false);

      const chunks = chunksRef.current;
      const sampleRate = ctxRef.current?.sampleRate || 48000;
      cleanup();

      if (!emit) return;

      const total = chunks.reduce((n, c) => n + c.length, 0);
      const secs = total / sampleRate;
      if (secs < MIN_RECORD_SECONDS) {
        if (mountedRef.current) setError(`录音太短，请至少录制 ${MIN_RECORD_SECONDS} 秒`);
        return;
      }

      const merged = new Float32Array(total);
      let offset = 0;
      for (const c of chunks) {
        merged.set(c, offset);
        offset += c.length;
      }
      const pcm16k = resampleTo16k(merged, sampleRate);
      onCompleteRef.current(encodeWav(pcm16k, 16000), secs);
    },
    [cleanup],
  );
  stopRef.current = stop;

  const start = useCallback(async () => {
    if (recordingRef.current) return;
    setError(null);
    setSeconds(0);
    levelsRef.current = new Array(LEVEL_COUNT).fill(0);
    setLevels([...levelsRef.current]);

    let stream: MediaStream | null = null;
    try {
      // 先在用户手势中创建/恢复 AudioContext(iOS 的自动播放策略更严格)
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) throw new Error('当前浏览器不支持录音');
      const ctx = new Ctx();
      ctxRef.current = ctx;
      if (ctx.state === 'suspended') await ctx.resume();

      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      streamRef.current = stream;

      const source = ctx.createMediaStreamSource(stream);
      const proc = ctx.createScriptProcessor(4096, 1, 1);
      const sink = ctx.createGain();
      sink.gain.value = 0; // 只用于驱动 onaudioprocess,不把麦克风外放
      source.connect(proc);
      proc.connect(sink);
      sink.connect(ctx.destination);
      sourceRef.current = source;
      procRef.current = proc;
      sinkRef.current = sink;

      chunksRef.current = [];
      startedAtRef.current = Date.now();
      recordingRef.current = true;
      setRecording(true);

      proc.onaudioprocess = (e) => {
        if (!recordingRef.current) return;
        const input = e.inputBuffer.getChannelData(0);
        chunksRef.current.push(new Float32Array(input));

        const elapsed = (Date.now() - startedAtRef.current) / 1000;
        if (elapsed >= MAX_RECORD_SECONDS) {
          // 放到微任务里,避免在音频回调中同步关闭节点
          queueMicrotask(() => stopRef.current(true));
          return;
        }

        const level = Math.min(1, rmsOf(input) * 10);
        levelsRef.current = [...levelsRef.current.slice(1), level];
        if (Date.now() - lastPaintRef.current > 80) {
          lastPaintRef.current = Date.now();
          if (mountedRef.current) setLevels([...levelsRef.current]);
        }
      };

      timerRef.current = window.setInterval(() => {
        const elapsed = (Date.now() - startedAtRef.current) / 1000;
        if (mountedRef.current) setSeconds(elapsed);
        if (elapsed >= MAX_RECORD_SECONDS) stopRef.current(true);
      }, 100);
    } catch (e: unknown) {
      cleanup();
      if (mountedRef.current) setRecording(false);
      const name = (e as { name?: string })?.name;
      const msg =
        name === 'NotAllowedError' || name === 'SecurityError'
          ? '没有麦克风权限，请在浏览器设置中允许后重试'
          : name === 'NotFoundError'
            ? '找不到麦克风设备'
            : (e as Error)?.message || '无法开始录音';
      if (mountedRef.current) setError(msg);
    }
  }, [cleanup]);

  const cancel = useCallback(() => stop(false), [stop]);

  const clearError = useCallback(() => setError(null), []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      stopRef.current(false);
    };
  }, []);

  return { recording, seconds, levels, error, start, stop, cancel, clearError };
}
