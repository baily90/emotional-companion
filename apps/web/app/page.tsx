'use client';
import { useState, useRef, useEffect } from 'react';

type Msg = { role: 'user' | 'assistant'; content: string };

type Tone = 'gentle' | 'playful' | 'tsundere';
type Session = { id: string; title: string; createdAt: number };
type Settings = { nickname: string; tone: Tone };

// 对话状态机
type Mode = 'idle' | 'listening' | 'speaking' | 'thinking' | 'playing';

// VAD 参数(可按实测微调)
const SPEECH_THRESHOLD = 0.02;   // RMS 能量阈值,超过视为"有人在说话"
const SILENCE_MS = 1100;         // 静音持续多久判定"说完了"
const MIN_SPEECH_MS = 400;       // 最短有效语音,过滤噪声误触发
const MAX_RECORD_MS = 20000;     // 最长录音保护,防止一直不发送
const ASR_FRAME_BYTES = 1280;    // 讯飞每帧 1280 字节(40ms @16kHz 16bit)
const VOICE_ONSET_FRAMES = 3;    // 连续多少帧(每帧约128ms)有声音才判定"在说话",过滤键盘/物品瞬态声

// Float32 → 16bit PCM
function floatTo16BitPCM(float32: Float32Array): Int16Array {
  const int16 = new Int16Array(float32.length);
  for (let i = 0; i < float32.length; i++) {
    const s = Math.max(-1, Math.min(1, float32[i]));
    int16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  return int16;
}

// Uint8Array → base64
function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + chunk)));
  }
  return btoa(binary);
}

// localStorage 读写
function loadJSON<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
function saveJSON(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch {}
}

function genId(): string {
  try { return crypto.randomUUID(); } catch { return 't-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8); }
}
function newTitle(): string {
  const d = new Date();
  return `对话 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

// 三种语气(带反差)
const TONE_OPTIONS: { id: Tone; label: string; desc: string; emoji: string }[] = [
  { id: 'gentle', label: '温柔治愈', desc: '轻声细语,像老朋友', emoji: '🌸' },
  { id: 'playful', label: '俏皮毒舌', desc: '爱开玩笑,刀子嘴豆腐心', emoji: '😜' },
  { id: 'tsundere', label: '高冷傲娇', desc: '话少戳心,外冷内热', emoji: '🧊' },
];

const MODE_HINT: Record<Mode, string> = {
  idle: '',
  listening: '👂 小暖在听,直接开口说话即可…',
  speaking: '🔴 正在聆听…(说完会自动发送)',
  thinking: '💭 小暖正在想…',
  playing: '🔊 小暖在说…(直接开口可打断)',
};

export default function Home() {
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [mode, setMode] = useState<Mode>('idle');
  const [voiceOn, setVoiceOn] = useState(true);
  const [streamingReply, setStreamingReply] = useState('');
  const [liveTranscript, setLiveTranscript] = useState('');
  const [sessions, setSessions] = useState<Session[]>([]);
  const [currentThreadId, setCurrentThreadId] = useState('');
  const [settings, setSettings] = useState<Settings>({ nickname: '小暖', tone: 'gentle' });
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  const voiceOnRef = useRef(true);
  voiceOnRef.current = voiceOn;
  const threadIdRef = useRef('');
  threadIdRef.current = currentThreadId;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const lastActivityRef = useRef(Date.now());

  // 麦克风/音频资源
  const audioCtxRef = useRef<AudioContext | null>(null);
  const procRef = useRef<ScriptProcessorNode | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const currentAudioRef = useRef<HTMLAudioElement | null>(null);

  // 流式音频播放队列 + 后端请求中断
  const audioQueueRef = useRef<string[]>([]);
  const isPlayingRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);

  // 流式 ASR
  const asrWsRef = useRef<WebSocket | null>(null);
  const asrFrameIdxRef = useRef(0);
  const pendingPcmRef = useRef<Uint8Array>(new Uint8Array(0));
  const asrReadyRef = useRef(false); // 后端(讯飞)是否就绪,就绪后才发音频
  const onsetBufferRef = useRef<Float32Array[]>([]); // 说话起始(onset)音频缓存,确认后一起发

  // VAD 状态机(真相放 ref,setMode 仅驱动 UI)
  const vadRef = useRef<{ mode: Mode; speechStart: number; lastVoice: number; voiceFrames: number }>({
    mode: 'idle',
    speechStart: 0,
    lastVoice: 0,
    voiceFrames: 0,
  });

  // 初始化:加载设置 + 会话列表
  useEffect(() => {
    const savedSettings = loadJSON<Settings | null>('companion.settings', null);
    if (savedSettings?.nickname) setSettings(savedSettings);

    const savedSessions = loadJSON<Session[] | null>('companion.sessions', null);
    if (Array.isArray(savedSessions) && savedSessions.length > 0) {
      setSessions(savedSessions);
      setCurrentThreadId(savedSessions[0].id);
    } else {
      // 首次:默认会话沿用旧的固定 thread(local-thread),把历史迁移过来
      const s: Session = { id: 'local-thread', title: '历史对话', createdAt: Date.now() };
      setSessions([s]);
      setCurrentThreadId(s.id);
    }
  }, []);

  // 会话变化时持久化
  useEffect(() => {
    if (sessions.length > 0) saveJSON('companion.sessions', sessions);
  }, [sessions]);

  // 设置变化时持久化
  useEffect(() => {
    saveJSON('companion.settings', settings);
  }, [settings]);

  // 会话切换时加载历史消息
  useEffect(() => {
    if (!currentThreadId) return;
    let cancelled = false;
    const welcome: Msg = { role: 'assistant', content: '你好呀,我是你的陪伴伙伴。点下面的🎤,或者打字跟我说说话吧。' };
    fetch('/api/history?thread=' + encodeURIComponent(currentThreadId))
      .then((r) => r.json())
      .then((data) => {
        if (cancelled) return;
        const msgs: Msg[] = data.messages ?? [];
        setMessages(msgs.length > 0 ? msgs : [welcome]);
      })
      .catch(() => {
        if (!cancelled) setMessages([welcome]);
      });
    return () => { cancelled = true; };
  }, [currentThreadId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, mode, streamingReply, liveTranscript]);

  function stopAudio() {
    const a = currentAudioRef.current;
    if (a) {
      a.onended = null;
      a.pause();
      currentAudioRef.current = null;
    }
  }

  function closeAsrWs() {
    const ws = asrWsRef.current;
    if (ws) {
      ws.onopen = null;
      ws.onmessage = null;
      ws.onerror = null;
      ws.onclose = null;
      try { ws.close(); } catch {}
      asrWsRef.current = null;
    }
  }

  // 打断:停播 + 清空队列 + 中断后端请求 + 关闭 ASR 连接
  function bargeIn() {
    stopAudio();
    audioQueueRef.current = [];
    isPlayingRef.current = false;
    abortRef.current?.abort();
    abortRef.current = null;
    closeAsrWs();
    onsetBufferRef.current = [];
    setStreamingReply('');
    setLiveTranscript('');
  }

  // 回到「待机监听」或「空闲」:取决于麦克风是否还开着
  function backToListening() {
    if (streamRef.current) {
      vadRef.current.mode = 'listening';
      setMode('listening');
    } else {
      vadRef.current.mode = 'idle';
      setMode('idle');
    }
  }

  function playNextInQueue() {
    const next = audioQueueRef.current.shift();
    if (!next) {
      isPlayingRef.current = false;
      return;
    }
    isPlayingRef.current = true;
    const audio = new Audio('data:audio/mp3;base64,' + next);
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
    if (!voiceOnRef.current) return;
    audioQueueRef.current.push(base64);
    if (!isPlayingRef.current) playNextInQueue();
  }

  // 把文字发给后端(agent 流式 + 分段 TTS),消费 SSE;showUser 负责把用户消息上屏
  async function requestReply(text: string, showUser: (t: string) => void) {
    const ac = new AbortController();
    abortRef.current = ac;
    let replyText = '';
    setStreamingReply('');
    vadRef.current.mode = 'thinking';
    setMode('thinking');

    try {
      const res = await fetch('/api/voice', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text,
          resource: 'local-user',
          thread: threadIdRef.current,
          nickname: settingsRef.current.nickname,
          tone: settingsRef.current.tone,
        }),
        signal: ac.signal,
      });
      if (!res.ok || !res.body) throw new Error('语音请求失败');

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const events = buf.split('\n\n');
        buf = events.pop() ?? '';
        for (const ev of events) {
          const line = ev.trim();
          if (!line.startsWith('data:')) continue;
          let data: any;
          try { data = JSON.parse(line.slice(5).trim()); } catch { continue; }

          if (data.type === 'recognized') {
            showUser(data.text);
          } else if (data.type === 'textDelta') {
            replyText += data.text;
            setStreamingReply(replyText);
          } else if (data.type === 'sentence') {
            enqueueAudio(data.audio);
          } else if (data.type === 'done') {
            if (replyText) setMessages((m) => [...m, { role: 'assistant', content: replyText }]);
            setStreamingReply('');
            if (!isPlayingRef.current && audioQueueRef.current.length === 0) {
              backToListening();
            }
          } else if (data.type === 'error') {
            setMessages((m) => [...m, { role: 'assistant', content: '(出错:' + data.error + ')' }]);
            setStreamingReply('');
            backToListening();
          }
        }
      }
    } catch (e: any) {
      if (!ac.signal.aborted) {
        const msg = e instanceof TypeError
          ? '(后端服务未启动或网络异常,请先启动 Mastra 服务再试)'
          : '(出错了,请稍后再试)';
        setMessages((m) => [...m, { role: 'assistant', content: msg }]);
      }
      setStreamingReply('');
      backToListening();
    } finally {
      if (abortRef.current === ac) abortRef.current = null;
    }
  }

  // 语音识别完成后的回复:流式 ASR 已把最终文字上到实时字幕,这里再把它固化为用户消息
  function sendVoice(text: string) {
    requestReply(text, (t) => {
      setMessages((m) => [...m, { role: 'user', content: t }]);
      setLiveTranscript('');
    });
  }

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

  // 把一段 PCM 加入待发送缓冲,并尽量发出
  function pushPcmToAsr(float32: Float32Array) {
    const int16 = floatTo16BitPCM(float32);
    const bytes = new Uint8Array(int16.buffer);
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
      ws.send(JSON.stringify({ type: 'audio', status: asrFrameIdxRef.current === 0 ? 0 : 1, audio: uint8ToBase64(pending) }));
      asrFrameIdxRef.current++;
      pendingPcmRef.current = new Uint8Array(0);
    }
    ws.send(JSON.stringify({ type: 'audio', status: 2, audio: '' }));
    v.mode = 'thinking';
    setMode('thinking');
  }

  // 开始捕获一段语音:建立 ASR WebSocket
  function startCapture(now: number, onsetChunks: Float32Array[]) {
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
      try { data = JSON.parse(e.data); } catch { return; }
      if (data.type === 'ready') {
        // 后端(讯飞)已就绪,才开始发音频(含起始缓存的 onset)
        asrReadyRef.current = true;
        for (const chunk of onsetChunks) pushPcmToAsr(chunk);
      } else if (data.type === 'partial') {
        setLiveTranscript(data.text);
      } else if (data.type === 'final') {
        setLiveTranscript(data.text);
        closeAsrWs();
        sendVoice(data.text);
      } else if (data.type === 'error') {
        closeAsrWs();
        setMessages((m) => [...m, { role: 'assistant', content: '(识别出错:' + data.error + ')' }]);
        setLiveTranscript('');
        v.mode = 'listening';
        setMode('listening');
      }
    };
    ws.onclose = () => {
      // 异常断开(主动 closeAsrWs 会先置空 onclose,不会走到这里)
      if (asrWsRef.current === ws) {
        asrWsRef.current = null;
        if (v.mode === 'speaking' || v.mode === 'thinking') {
          setMessages((m) => [...m, { role: 'assistant', content: '(语音连接断开了,再说一次试试)' }]);
          setLiveTranscript('');
          v.mode = 'listening';
          setMode('listening');
        }
      }
    };
    ws.onerror = () => {
      closeAsrWs();
      setMessages((m) => [...m, { role: 'assistant', content: '(语音识别连接失败)' }]);
      setLiveTranscript('');
      v.mode = 'listening';
      setMode('listening');
    };
  }

  // 音频回调:能量检测 + 状态机
  function onAudio(e: AudioProcessingEvent) {
    const data = e.inputBuffer.getChannelData(0);
    let sum = 0;
    for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
    const rms = Math.sqrt(sum / data.length);
    const now = Date.now();
    const v = vadRef.current;
    const voiced = rms > SPEECH_THRESHOLD;

    // 更新连续有声音的帧计数
    if (voiced) {
      v.voiceFrames++;
      lastActivityRef.current = Date.now();
    } else v.voiceFrames = 0;

    if (v.mode === 'listening') {
      if (voiced) {
        onsetBufferRef.current.push(new Float32Array(data));
        if (v.voiceFrames >= VOICE_ONSET_FRAMES) {
          const onset = onsetBufferRef.current;
          onsetBufferRef.current = [];
          startCapture(now, onset);
        }
      } else {
        onsetBufferRef.current = [];
      }
    } else if (v.mode === 'speaking') {
      pushPcmToAsr(new Float32Array(data));
      if (voiced) v.lastVoice = now;
      const silence = now - v.lastVoice;
      const dur = now - v.speechStart;
      if (dur > MAX_RECORD_MS || (silence > SILENCE_MS && dur > MIN_SPEECH_MS)) {
        finishAndSend();
      }
    } else if (v.mode === 'playing' || v.mode === 'thinking') {
      // 小暖在说 / 在思考,连续有声音若干帧才判定打断(过滤键盘/物品瞬态声)
      if (voiced) {
        onsetBufferRef.current.push(new Float32Array(data));
        if (v.voiceFrames >= VOICE_ONSET_FRAMES) {
          const onset = onsetBufferRef.current;
          onsetBufferRef.current = [];
          bargeIn();
          startCapture(now, onset);
        }
      } else {
        onsetBufferRef.current = [];
      }
    }
    // idle: 忽略
  }

  // 开启对话模式(常驻麦克风)
  async function startListening() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      });
      const ctx = new AudioContext({ sampleRate: 16000 });
      const src = ctx.createMediaStreamSource(stream);
      const proc = ctx.createScriptProcessor(2048, 1, 1);
      proc.onaudioprocess = onAudio;
      src.connect(proc);
      const muteGain = ctx.createGain();
      muteGain.gain.value = 0;
      proc.connect(muteGain);
      muteGain.connect(ctx.destination);
      streamRef.current = stream;
      audioCtxRef.current = ctx;
      procRef.current = proc;
      pendingPcmRef.current = new Uint8Array(0);
      vadRef.current.mode = 'listening';
      setMode('listening');
    } catch (e) {
      alert('麦克风权限被拒绝,请在浏览器允许麦克风');
    }
  }

  function stopListening() {
    bargeIn();
    procRef.current?.disconnect();
    streamRef.current?.getTracks().forEach((t) => t.stop());
    audioCtxRef.current?.close();
    procRef.current = null;
    streamRef.current = null;
    audioCtxRef.current = null;
    pendingPcmRef.current = new Uint8Array(0);
    vadRef.current.mode = 'idle';
    setMode('idle');
  }

  function toggleMic() {
    if (vadRef.current.mode === 'idle') startListening();
    else stopListening();
  }

  // 新建会话
  function newSession() {
    const s: Session = { id: genId(), title: newTitle(), createdAt: Date.now() };
    const next = [s, ...sessions];
    setSessions(next);
    setCurrentThreadId(s.id);
    setSidebarOpen(false);
  }

  // 切换会话
  function switchSession(id: string) {
    if (id === currentThreadId) { setSidebarOpen(false); return; }
    stopListening();
    setCurrentThreadId(id);
    setSidebarOpen(false);
  }

  // 删除会话
  function deleteSession(id: string) {
    const next = sessions.filter((s) => s.id !== id);
    setSessions(next);
    fetch('/api/threads', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ threadId: id }),
    }).catch(() => {});
    if (id === currentThreadId) {
      if (next.length > 0) {
        setCurrentThreadId(next[0].id);
      } else {
        const s: Session = { id: genId(), title: newTitle(), createdAt: Date.now() };
        setSessions([s]);
        setCurrentThreadId(s.id);
      }
    }
  }

  // 空闲自动关闭麦克风(静默 5 分钟)
  useEffect(() => {
    const timer = setInterval(() => {
      if (vadRef.current.mode === 'listening' && Date.now() - lastActivityRef.current > 5 * 60 * 1000) {
        stopListening();
      }
    }, 30000);
    return () => clearInterval(timer);
  }, []);

  // 文字发送(同样走流式回复 + 语音播报)
  function send(text: string) {
    const msg = text.trim();
    if (!msg || vadRef.current.mode === 'thinking' || vadRef.current.mode === 'speaking') return;
    setMessages((m) => [...m, { role: 'user', content: msg }]);
    setInput('');
    // showUser 为空:用户消息已在上面上屏
    requestReply(msg, () => {});
  }

  const busy = mode === 'thinking';

  return (
    <div style={{ display: 'flex', height: '100vh', background: '#f5f6f8' }}>
      {/* 会话列表 sidebar(覆盖式 + 遮罩) */}
      {sidebarOpen && (
        <>
          <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.35)', zIndex: 90 }} onClick={() => setSidebarOpen(false)} />
          <aside style={{ position: 'fixed', left: 0, top: 0, bottom: 0, width: 280, background: '#fff', boxShadow: '2px 0 12px rgba(0,0,0,0.12)', display: 'flex', flexDirection: 'column', zIndex: 91 }}>
          <div style={{ padding: '14px 16px', borderBottom: '1px solid #eee', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: 15, fontWeight: 600 }}>会话列表</span>
            <button onClick={() => setSidebarOpen(false)} style={{ border: 'none', background: 'none', fontSize: 18, cursor: 'pointer', color: '#999' }}>✕</button>
          </div>
          <button
            onClick={newSession}
            style={{ margin: 12, padding: '10px', borderRadius: 10, border: '1px solid #4f8cff', background: '#eaf1ff', color: '#4f8cff', fontSize: 14, cursor: 'pointer', fontWeight: 600 }}
          >
            ＋ 新建对话
          </button>
          <div style={{ flex: 1, overflowY: 'auto', padding: '0 8px 8px' }}>
            {sessions.map((s) => (
              <div
                key={s.id}
                onClick={() => switchSession(s.id)}
                style={{
                  padding: '10px 12px',
                  borderRadius: 10,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 6,
                  background: s.id === currentThreadId ? '#f0f4ff' : 'transparent',
                  marginBottom: 2,
                }}
              >
                <span style={{ fontSize: 14, color: s.id === currentThreadId ? '#4f8cff' : '#333', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {s.title}
                </span>
                <button
                  onClick={(e) => { e.stopPropagation(); deleteSession(s.id); }}
                  title="删除会话"
                  style={{ border: 'none', background: 'none', fontSize: 14, cursor: 'pointer', opacity: 0.4, flexShrink: 0 }}
                >
                  🗑
                </button>
              </div>
            ))}
          </div>
          </aside>
        </>
      )}

      {/* 设置面板(modal) */}
      {settingsOpen && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.35)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100 }} onClick={() => setSettingsOpen(false)}>
          <div style={{ width: 360, maxWidth: '90vw', background: '#fff', borderRadius: 16, padding: 20, boxShadow: '0 8px 30px rgba(0,0,0,0.15)' }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
              <span style={{ fontSize: 16, fontWeight: 600 }}>设置</span>
              <button onClick={() => setSettingsOpen(false)} style={{ border: 'none', background: 'none', fontSize: 18, cursor: 'pointer', color: '#999' }}>✕</button>
            </div>

            <div style={{ marginBottom: 18 }}>
              <label style={{ fontSize: 13, color: '#666', display: 'block', marginBottom: 6 }}>智能体昵称</label>
              <input
                value={settings.nickname}
                onChange={(e) => setSettings((p) => ({ ...p, nickname: e.target.value }))}
                placeholder="给 TA 起个名字"
                style={{ width: '100%', padding: '10px 14px', borderRadius: 10, border: '1px solid #e5e7eb', fontSize: 15, outline: 'none', boxSizing: 'border-box' }}
              />
            </div>

            <div style={{ marginBottom: 6 }}>
              <label style={{ fontSize: 13, color: '#666', display: 'block', marginBottom: 8 }}>语气风格</label>
              {TONE_OPTIONS.map((t) => (
                <div
                  key={t.id}
                  onClick={() => setSettings((p) => ({ ...p, tone: t.id }))}
                  style={{
                    padding: '10px 12px',
                    borderRadius: 10,
                    border: settings.tone === t.id ? '2px solid #4f8cff' : '1px solid #eee',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    marginBottom: 8,
                  }}
                >
                  <span style={{ fontSize: 20 }}>{t.emoji}</span>
                  <div>
                    <div style={{ fontSize: 14, fontWeight: 600, color: settings.tone === t.id ? '#4f8cff' : '#333' }}>{t.label}</div>
                    <div style={{ fontSize: 12, color: '#999' }}>{t.desc}</div>
                  </div>
                </div>
              ))}
            </div>

            <button
              onClick={() => setSettingsOpen(false)}
              style={{ width: '100%', padding: '11px', borderRadius: 10, border: 'none', background: '#4f8cff', color: '#fff', fontSize: 15, cursor: 'pointer', fontWeight: 600, marginTop: 10 }}
            >
              完成
            </button>
          </div>
        </div>
      )}

      {/* 主聊天界面 */}
      <div style={{ flex: 1, maxWidth: 640, margin: '0 auto', display: 'flex', flexDirection: 'column', width: '100%' }}>
        <header style={{ padding: '12px 16px', background: '#fff', boxShadow: '0 1px 3px rgba(0,0,0,0.06)', display: 'flex', alignItems: 'center', gap: 10 }}>
          <button onClick={() => setSidebarOpen(true)} title="会话列表" style={{ border: 'none', background: 'none', fontSize: 20, cursor: 'pointer', padding: 4 }}>☰</button>
          <div style={{ width: 40, height: 40, borderRadius: '50%', background: '#ffe1ee', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 22 }}>🌸</div>
          <div style={{ flex: 1 }}>
            <h1 style={{ margin: 0, fontSize: 17 }}>{settings.nickname || '小暖'}</h1>
            <div style={{ fontSize: 12, color: '#999' }}>温柔的情感陪伴</div>
          </div>
          <button onClick={() => setSettingsOpen(true)} title="设置" style={{ border: 'none', background: 'none', fontSize: 20, cursor: 'pointer', padding: 4 }}>⚙️</button>
          <button
            onClick={() => setVoiceOn(!voiceOn)}
            title={voiceOn ? '关闭语音播报' : '开启语音播报'}
            style={{ border: '1px solid #eee', background: '#fff', borderRadius: 18, padding: '6px 12px', cursor: 'pointer', fontSize: 16 }}
          >
            {voiceOn ? '🔊' : '🔇'}
          </button>
        </header>

      <div style={{ flex: 1, overflowY: 'auto', padding: '16px 16px 8px' }}>
        {messages.map((m, i) => (
          <div key={i} style={{ marginBottom: 14, display: 'flex', gap: 8, alignItems: 'flex-end', flexDirection: m.role === 'user' ? 'row-reverse' : 'row' }}>
            <div style={{ width: 32, height: 32, borderRadius: '50%', background: m.role === 'user' ? '#4f8cff' : '#ffe1ee', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 16, flexShrink: 0 }}>
              {m.role === 'user' ? '🙂' : '🌸'}
            </div>
            <div
              style={{
                maxWidth: '78%',
                padding: '10px 14px',
                borderRadius: 14,
                background: m.role === 'user' ? '#4f8cff' : '#fff',
                color: m.role === 'user' ? '#fff' : '#333',
                whiteSpace: 'pre-wrap',
                lineHeight: 1.6,
                boxShadow: '0 1px 2px rgba(0,0,0,0.05)',
              }}
            >
              {m.content}
            </div>
          </div>
        ))}
        {liveTranscript && (
          <div style={{ marginBottom: 14, display: 'flex', gap: 8, alignItems: 'flex-end', flexDirection: 'row-reverse' }}>
            <div style={{ width: 32, height: 32, borderRadius: '50%', background: '#4f8cff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 16, flexShrink: 0 }}>🙂</div>
            <div style={{ maxWidth: '78%', padding: '10px 14px', borderRadius: 14, background: '#eaf1ff', color: '#4f8cff', whiteSpace: 'pre-wrap', lineHeight: 1.6 }}>
              {liveTranscript}▌
            </div>
          </div>
        )}
        {streamingReply && (
          <div style={{ marginBottom: 14, display: 'flex', gap: 8, alignItems: 'flex-end' }}>
            <div style={{ width: 32, height: 32, borderRadius: '50%', background: '#ffe1ee', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 16, flexShrink: 0 }}>🌸</div>
            <div style={{ maxWidth: '78%', padding: '10px 14px', borderRadius: 14, background: '#fff', color: '#333', whiteSpace: 'pre-wrap', lineHeight: 1.6, boxShadow: '0 1px 2px rgba(0,0,0,0.05)' }}>
              {streamingReply}
            </div>
          </div>
        )}
        {MODE_HINT[mode] && (
          <div style={{ color: mode === 'speaking' ? '#e33' : mode === 'thinking' ? '#999' : '#888', fontSize: 13, padding: '2px 0 6px' }}>
            {MODE_HINT[mode]}
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      <form
        onSubmit={(e) => { e.preventDefault(); send(input); }}
        style={{ display: 'flex', gap: 8, padding: 12, borderTop: '1px solid #eee', background: '#fff' }}
      >
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="或者打字也行…"
          style={{ flex: 1, padding: '10px 16px', borderRadius: 22, border: '1px solid #e5e7eb', fontSize: 15, outline: 'none', background: '#f5f6f8' }}
        />
        <button
          type="button"
          onClick={toggleMic}
          title={mode === 'idle' ? '开始语音对话' : '结束语音对话'}
          style={{ width: 44, height: 44, borderRadius: '50%', border: 'none', background: mode !== 'idle' ? '#ff5f6d' : '#4f8cff', color: '#fff', fontSize: 18, cursor: 'pointer', flexShrink: 0 }}
        >
          {mode === 'idle' ? '🎤' : '⏹'}
        </button>
        <button
          type="submit"
          disabled={busy}
          style={{ padding: '0 22px', height: 44, borderRadius: 22, border: 'none', background: busy ? '#b8c8ff' : '#4f8cff', color: '#fff', fontSize: 15, cursor: busy ? 'default' : 'pointer' }}
        >
          发送
        </button>
      </form>
      </div>
    </div>
  );
}
