'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ASR_FRAME_BYTES,
  SILENT_WAV,
  floatTo16BitPCM,
  resampleTo16k,
  rmsOf,
  uint8ToBase64,
} from '@/lib/audio';
import { apiFetch } from '@/lib/api';
import { parseSSE } from '@/lib/sse';
import { getVoiceTone } from '@/lib/voices';
import { shouldStopIdle } from '@/lib/idle';
import { toast } from '@/lib/toast';
import type { Mode, Msg, Settings } from '@/lib/chat-types';

// ===== VAD 参数(可按实测微调)=====
const SPEECH_THRESHOLD = 0.02; // RMS 能量阈值,超过视为"有人在说话"
const SILENCE_MS = 1100; // 静音持续多久判定"说完了"
const MIN_SPEECH_MS = 400; // 最短有效语音,过滤噪声误触发
const MAX_RECORD_MS = 55000; // 最长录音保护(讯飞 iat 单次上限 60s,留余量)
// 连续多少帧有声音才判定"在说话",过滤键盘/物品瞬态声(约 360ms)
const ONSET_FRAMES_40MS = 9; // AudioWorklet:40ms/帧
const ONSET_FRAMES_128MS = 3; // ScriptProcessor 兜底:128ms/帧

type Options = {
  voiceOn: boolean;
  getThreadId: () => string;
  getSettings: () => Settings;
  // 克隆音色在服务端失效并回退默认音色时通知页面更新设置
  onVoiceInvalid?: () => void;
};

export function useVoiceSession({ voiceOn, getThreadId, getSettings, onVoiceInvalid }: Options) {
  const [messages, setMessages] = useState<Msg[]>([]);
  const [mode, setMode] = useState<Mode>('idle');
  const [streamingReply, setStreamingReply] = useState('');
  const [liveTranscript, setLiveTranscript] = useState('');

  // 最新的闭包配置放到 ref,避免长生命周期的 WS / worklet 回调拿到旧值
  const messagesRef = useRef<Msg[]>([]);
  const voiceOnRef = useRef(voiceOn);
  voiceOnRef.current = voiceOn;
  const getThreadIdRef = useRef(getThreadId);
  getThreadIdRef.current = getThreadId;
  const getSettingsRef = useRef(getSettings);
  getSettingsRef.current = getSettings;
  const onVoiceInvalidRef = useRef(onVoiceInvalid);
  onVoiceInvalidRef.current = onVoiceInvalid;
  const newThreadRef = useRef(false);

  // 播放器 / 请求中断
  const currentAudioRef = useRef<HTMLAudioElement | null>(null);
  const ttsPlayerRef = useRef<HTMLAudioElement | null>(null);
  const audioUnlockedRef = useRef(false);
  const audioQueueRef = useRef<string[]>([]);
  const isPlayingRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);

  // 麦克风 / 音频节点
  const audioCtxRef = useRef<AudioContext | null>(null);
  const procRef = useRef<ScriptProcessorNode | null>(null);
  const workletRef = useRef<AudioWorkletNode | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  // 流式 ASR
  const asrWsRef = useRef<WebSocket | null>(null);
  const asrFrameIdxRef = useRef(0);
  const pendingPcmRef = useRef<Uint8Array>(new Uint8Array(0));
  const asrReadyRef = useRef(false);
  const onsetRef = useRef<Uint8Array[]>([]);
  const lastValidInputRef = useRef(Date.now());

  // VAD 状态机(truth 放 ref,setMode 仅驱动 UI)
  const vadRef = useRef<{ mode: Mode; speechStart: number; lastVoice: number; voiceFrames: number }>({
    mode: 'idle',
    speechStart: 0,
    lastVoice: 0,
    voiceFrames: 0,
  });

  const fnRef = useRef<any>({});

  const updateMessages = useCallback((updater: (prev: Msg[]) => Msg[]) => {
    setMessages((prev) => {
      const next = updater(prev);
      messagesRef.current = next;
      return next;
    });
  }, []);

  const replaceMessages = useCallback((next: Msg[]) => {
    messagesRef.current = next;
    setMessages(next);
  }, []);

  const appendAssistant = useCallback(
    (content: string) => updateMessages((prev) => [...prev, { role: 'assistant', content }]),
    [updateMessages],
  );

  const setNewThread = useCallback((value: boolean) => {
    newThreadRef.current = value;
  }, []);

  function setVadMode(next: Mode) {
    vadRef.current.mode = next;
    setMode(next);
  }

  function stopAudio() {
    const a = currentAudioRef.current;
    if (!a) return;
    a.onended = null;
    a.pause();
    a.removeAttribute('src');
    currentAudioRef.current = null;
  }

  function getTtsPlayer(): HTMLAudioElement {
    if (!ttsPlayerRef.current) ttsPlayerRef.current = new Audio();
    return ttsPlayerRef.current;
  }

  // 在用户手势中调用:播放一段静音,解锁移动端(Safari/微信)自动播放限制(只解锁一次)
  function unlockAudio() {
    if (audioUnlockedRef.current) return;
    audioUnlockedRef.current = true;
    const a = getTtsPlayer();
    a.src = SILENT_WAV;
    a.play()
      .then(() => {
        a.pause();
        a.removeAttribute('src');
      })
      .catch(() => {});
  }

  function closeAsrWs() {
    const ws = asrWsRef.current;
    if (!ws) return;
    ws.onopen = null;
    ws.onmessage = null;
    ws.onerror = null;
    ws.onclose = null;
    try {
      ws.close();
    } catch {
      // ignore
    }
    asrWsRef.current = null;
  }

  // 打断:停播 + 清空队列 + 中断后端请求 + 关闭 ASR 连接
  function bargeIn() {
    stopAudio();
    audioQueueRef.current = [];
    isPlayingRef.current = false;
    abortRef.current?.abort();
    abortRef.current = null;
    closeAsrWs();
    onsetRef.current = [];
    setStreamingReply('');
    setLiveTranscript('');
  }

  // 回到「待机监听」或「空闲」:取决于麦克风是否还开着
  function backToListening() {
    lastValidInputRef.current = Date.now();
    setVadMode(streamRef.current ? 'listening' : 'idle');
  }

  function playNextInQueue() {
    const next = audioQueueRef.current.shift();
    if (!next) {
      isPlayingRef.current = false;
      return;
    }
    isPlayingRef.current = true;
    const audio = getTtsPlayer();
    audio.src = 'data:audio/mp3;base64,' + next;
    currentAudioRef.current = audio;
    vadRef.current.mode = 'playing';
    setMode('playing');
    audio.onended = () => {
      currentAudioRef.current = null;
      isPlayingRef.current = false;
      if (audioQueueRef.current.length > 0) playNextInQueue();
      else backToListening();
    };
    audio.play().catch(() => {
      currentAudioRef.current = null;
      isPlayingRef.current = false;
      if (audioQueueRef.current.length > 0) playNextInQueue();
      else backToListening();
    });
  }

  function enqueueAudio(base64: string) {
    if (!voiceOnRef.current || !base64) return;
    audioQueueRef.current.push(base64);
    if (!isPlayingRef.current) playNextInQueue();
  }

  // 把文字发给后端(agent 流式 + 分段 TTS),消费 SSE
  async function requestReply(text: string, isNewThread: boolean) {
    const settings = getSettingsRef.current();
    const ac = new AbortController();
    abortRef.current = ac;
    let replyText = '';
    setStreamingReply('');
    setVadMode('thinking');

    try {
      const res = await apiFetch('/api/voice', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text,
          thread: getThreadIdRef.current(),
          nickname: settings.nickname,
          tone: settings.tone === 'auto' ? getVoiceTone(settings.voiceId) : settings.tone,
          voiceId: settings.voiceId,
          tts: voiceOnRef.current,
          isNewThread,
        }),
        signal: ac.signal,
      });
      if (res.status === 401) {
        // 登录失效:apiFetch 已统一 toast + 跳转登录页,这里只收敛语音状态,
        // 不再往消息列表里塞一条"(出错了)"的误导性提示。
        setStreamingReply('');
        stopListening();
        return;
      }
      if (!res.ok || !res.body) throw new Error('语音请求失败');

      for await (const data of parseSSE(res.body, ac.signal)) {
        if (data.type === 'textDelta') {
          replyText += data.text;
          setStreamingReply(replyText);
        } else if (data.type === 'sentence') {
          enqueueAudio(data.audio);
        } else if (data.type === 'done') {
          if (replyText) appendAssistant(replyText);
          setStreamingReply('');
          if (!isPlayingRef.current && audioQueueRef.current.length === 0) {
            backToListening();
          }
        } else if (data.type === 'notice') {
          // 克隆音色失效等服务端提示:弹 toast,并把设置回退到默认音色
          if (typeof data.message === 'string') toast(data.message);
          onVoiceInvalidRef.current?.();
        } else if (data.type === 'error') {
          appendAssistant('(出错:' + data.error + ')');
          setStreamingReply('');
          backToListening();
        }
      }
    } catch (e: any) {
      // 主动打断(barge-in / 关麦)时不处理:模式已由调用方接管,
      // 这里再 backToListening 会把刚进入的 speaking 状态覆盖掉。
      if (!ac.signal.aborted) {
        const msg =
          e instanceof TypeError
            ? '(后端服务未启动或网络异常,请先启动 Mastra 服务再试)'
            : '(出错了,请稍后再试)';
        appendAssistant(msg);
        setStreamingReply('');
        backToListening();
      }
    } finally {
      if (abortRef.current === ac) abortRef.current = null;
    }
  }

  // 语音识别完成后的回复:流式 ASR 已把最终文字上到实时字幕,这里再把它固化为用户消息
  function sendVoice(text: string) {
    const t = text.trim();
    if (!t || !/[一-鿿A-Za-z0-9]/.test(t)) {
      // 无有效输入:清掉字幕、回到监听,但不重置 30s 计时(避免杂音续命)
      setLiveTranscript('');
      setVadMode(streamRef.current ? 'listening' : 'idle');
      return;
    }
    lastValidInputRef.current = Date.now();
    const isNewThread = newThreadRef.current;
    newThreadRef.current = false;
    updateMessages((prev) => [...prev, { role: 'user', content: t }]);
    setLiveTranscript('');
    void requestReply(t, isNewThread);
  }

  // ===== 流式 ASR(讯飞)=====

  // 发送 pending 中能凑成完整帧的音频
  function sendPending() {
    const ws = asrWsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN || !asrReadyRef.current) return;
    let pending = pendingPcmRef.current;
    while (pending.length >= ASR_FRAME_BYTES) {
      const frame = pending.slice(0, ASR_FRAME_BYTES);
      pending = pending.slice(ASR_FRAME_BYTES);
      const status = asrFrameIdxRef.current === 0 ? 0 : 1;
      asrFrameIdxRef.current++;
      ws.send(JSON.stringify({ type: 'audio', status, audio: uint8ToBase64(frame) }));
    }
    pendingPcmRef.current = pending;
  }

  // 把一段 16bit PCM 字节加入待发送缓冲,并尽量发出
  function pushPcmToAsr(bytes: Uint8Array) {
    const pending = pendingPcmRef.current;
    const merged = new Uint8Array(pending.length + bytes.length);
    merged.set(pending, 0);
    merged.set(bytes, pending.length);
    pendingPcmRef.current = merged;
    sendPending();
  }

  // 一段话说完了:flush 剩余帧 + 发结束帧,等最终识别结果
  function finishAndSend() {
    const v = vadRef.current;
    const ws = asrWsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN || !asrReadyRef.current) return; // 未就绪,下一轮静音判定再试

    const pending = pendingPcmRef.current;
    if (pending.length > 0) {
      ws.send(
        JSON.stringify({
          type: 'audio',
          status: asrFrameIdxRef.current === 0 ? 0 : 1,
          audio: uint8ToBase64(pending),
        }),
      );
      asrFrameIdxRef.current++;
      pendingPcmRef.current = new Uint8Array(0);
    }
    ws.send(JSON.stringify({ type: 'audio', status: 2, audio: '' }));
    v.mode = 'thinking';
    setMode('thinking');
  }

  // 开始捕获一段语音:建立 ASR WebSocket
  function startCapture(now: number, onsetChunks: Uint8Array[]) {
    const v = vadRef.current;
    v.speechStart = now;
    v.lastVoice = now;
    v.voiceFrames = 0;
    v.mode = 'speaking';
    setMode('speaking');
    setLiveTranscript('');
    asrFrameIdxRef.current = 0;
    pendingPcmRef.current = new Uint8Array(0);
    asrReadyRef.current = false;

    // 连 Mastra 后端的流式 ASR WebSocket(生产环境用 NEXT_PUBLIC_AGENT_WS_URL 配置)
    const ws = new WebSocket(process.env.NEXT_PUBLIC_AGENT_WS_URL || 'ws://localhost:4112/api/ws/asr');
    asrWsRef.current = ws;

    ws.onmessage = (e) => {
      let data: any;
      try {
        data = JSON.parse(e.data);
      } catch {
        return;
      }
      if (data.type === 'ready') {
        // 后端(讯飞)已就绪,才开始发音频(含起始缓存的 onset)
        asrReadyRef.current = true;
        for (const chunk of onsetChunks) fnRef.current.pushPcmToAsr(chunk);
      } else if (data.type === 'partial') {
        setLiveTranscript(data.text);
      } else if (data.type === 'final') {
        setLiveTranscript(data.text);
        closeAsrWs();
        fnRef.current.sendVoice(data.text);
      } else if (data.type === 'error') {
        closeAsrWs();
        fnRef.current.appendAssistant('(识别出错:' + data.error + ')');
        setLiveTranscript('');
        setVadMode('listening');
      }
    };
    ws.onclose = () => {
      // 异常断开(主动 closeAsrWs 会先置空 onclose,不会走到这里)
      if (asrWsRef.current === ws) {
        asrWsRef.current = null;
        if (v.mode === 'speaking' || v.mode === 'thinking') {
          fnRef.current.appendAssistant('(语音连接断开了,再说一次试试)');
          setLiveTranscript('');
          setVadMode('listening');
        }
      }
    };
    ws.onerror = () => {
      closeAsrWs();
      fnRef.current.appendAssistant('(语音识别连接失败)');
      setLiveTranscript('');
      setVadMode('listening');
    };
  }

  // 统一音频帧入口:rms 驱动 VAD,bytes 直接送 ASR
  function handleFrame(bytes: Uint8Array, rms: number, frameMs: number) {
    const now = Date.now();
    const v = vadRef.current;
    const voiced = rms > SPEECH_THRESHOLD;
    const onsetFrames = frameMs <= 64 ? ONSET_FRAMES_40MS : ONSET_FRAMES_128MS;

    if (voiced) v.voiceFrames++;
    else v.voiceFrames = 0;

    if (v.mode === 'listening') {
      if (voiced) {
        onsetRef.current.push(bytes);
        if (v.voiceFrames >= onsetFrames) {
          const onset = onsetRef.current;
          onsetRef.current = [];
          startCapture(now, onset);
        }
      } else {
        onsetRef.current = [];
      }
    } else if (v.mode === 'speaking') {
      pushPcmToAsr(bytes);
      if (voiced) v.lastVoice = now;
      const silence = now - v.lastVoice;
      const dur = now - v.speechStart;
      if (dur > MAX_RECORD_MS || (silence > SILENCE_MS && dur > MIN_SPEECH_MS)) {
        finishAndSend();
      }
    } else if (v.mode === 'playing' || v.mode === 'thinking') {
      // 小暖在说 / 在思考,连续有声音若干帧才判定打断(过滤键盘/物品瞬态声)
      if (voiced) {
        onsetRef.current.push(bytes);
        if (v.voiceFrames >= onsetFrames) {
          const onset = onsetRef.current;
          onsetRef.current = [];
          bargeIn();
          startCapture(now, onset);
        }
      } else {
        onsetRef.current = [];
      }
    }
    // idle: 忽略
  }

  // 开启对话模式(常驻麦克风)
  async function startListening() {
    if (streamRef.current) return;
    unlockAudio();

    let acquiredStream: MediaStream | null = null;
    let acquiredCtx: AudioContext | null = null;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      });
      acquiredStream = stream;

      let ctx: AudioContext;
      try {
        ctx = new AudioContext({ sampleRate: 16000 });
      } catch {
        ctx = new AudioContext();
      }
      acquiredCtx = ctx;
      await ctx.resume().catch(() => {});

      const src = ctx.createMediaStreamSource(stream);
      const muteGain = ctx.createGain();
      muteGain.gain.value = 0;
      muteGain.connect(ctx.destination);

      let worklet: AudioWorkletNode | null = null;
      let proc: ScriptProcessorNode | null = null;

      if (ctx.audioWorklet) {
        try {
          await ctx.audioWorklet.addModule('/worklets/pcm-capture.js');
          const node = new AudioWorkletNode(ctx, 'pcm-capture');
          node.port.onmessage = (e: MessageEvent) => {
            const { pcm, rms } = e.data as { pcm: Int16Array; rms: number };
            fnRef.current.handleFrame(new Uint8Array(pcm.buffer), rms, 40);
          };
          src.connect(node);
          node.connect(muteGain);
          worklet = node;
        } catch {
          // 模块加载失败 → 回退 ScriptProcessor
          worklet = null;
        }
      }

      if (!worklet) {
        const p = ctx.createScriptProcessor(2048, 1, 1);
        p.onaudioprocess = (e: AudioProcessingEvent) => {
          const data = e.inputBuffer.getChannelData(0);
          const resampled = resampleTo16k(data, ctx.sampleRate);
          const frameMs = (resampled.length / 16000) * 1000;
          const int16 = floatTo16BitPCM(resampled);
          fnRef.current.handleFrame(new Uint8Array(int16.buffer), rmsOf(resampled), frameMs);
        };
        src.connect(p);
        p.connect(muteGain);
        proc = p;
      }

      streamRef.current = stream;
      audioCtxRef.current = ctx;
      procRef.current = proc;
      workletRef.current = worklet;
      pendingPcmRef.current = new Uint8Array(0);
      lastValidInputRef.current = Date.now();
      setVadMode('listening');
    } catch {
      // 初始化失败时释放已拿到的麦克风/音频上下文,避免设备被占用
      acquiredStream?.getTracks().forEach((t) => t.stop());
      void acquiredCtx?.close().catch(() => {});
      alert('麦克风权限被拒绝,请在浏览器允许麦克风');
    }
  }

  function stopListening() {
    bargeIn();
    try {
      workletRef.current?.port.close();
      workletRef.current?.disconnect();
    } catch {
      // ignore
    }
    try {
      procRef.current?.disconnect();
    } catch {
      // ignore
    }
    streamRef.current?.getTracks().forEach((t) => t.stop());
    void audioCtxRef.current?.close().catch(() => {});
    workletRef.current = null;
    procRef.current = null;
    streamRef.current = null;
    audioCtxRef.current = null;
    pendingPcmRef.current = new Uint8Array(0);
    setVadMode('idle');
  }

  function toggleMic() {
    if (vadRef.current.mode === 'idle') void startListening();
    else stopListening();
  }

  // 保持 fnRef 指向最新闭包,供 worklet / WebSocket 长生命周期回调使用
  fnRef.current = { handleFrame, pushPcmToAsr, sendVoice, appendAssistant, stopListening };

  // 语音模式 30 秒无有效输入自动关闭:
  // 只在 listening(等用户说话)时计时;thinking/playing/speaking 期间不计时,
  // 避免 TTS 播到一半或用户正在说话时被误关。
  useEffect(() => {
    const timer = setInterval(() => {
      const shouldStop = shouldStopIdle({
        mode: vadRef.current.mode,
        micOn: !!streamRef.current,
        lastValidInput: lastValidInputRef.current,
        now: Date.now(),
      });
      if (shouldStop) fnRef.current.stopListening();
    }, 5000);
    return () => {
      clearInterval(timer);
      fnRef.current.stopListening?.();
    };
  }, []);

  return {
    messages,
    mode,
    streamingReply,
    liveTranscript,
    replaceMessages,
    setNewThread,
    startListening,
    stopListening,
    toggleMic,
    bargeIn,
  };
}
