'use client';
import { useState, useRef, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { NEU, neuRaised, neuRaisedSm, neuInset, neuInsetSm, neuCircle, neuCircleSm, neuAccentButton, neuAccentBubble, neuRecording } from '@/lib/neu';
import { IconMenu, IconClose, IconPlus, IconTrash, IconSettings, IconLogout, IconSoundOn, IconSoundOff, IconMic, IconStop, IconPlay, AvatarUser } from '@/components/icons';
import { VOICE_GROUPS, getVoiceTone, TONE_OPTIONS, DEFAULT_VOICE_ID, type Tone } from '@/lib/voices';

type Msg = { role: 'user' | 'assistant'; content: string };

type Session = { id: string; title: string; createdAt: number };
type Settings = { nickname: string; voiceId: string; tone: Tone | 'auto' };

const DEFAULT_SETTINGS: Settings = { nickname: '小暖', voiceId: DEFAULT_VOICE_ID, tone: 'auto' };

// 对话状态机
type Mode = 'idle' | 'listening' | 'speaking' | 'thinking' | 'playing';

// VAD 参数(可按实测微调)
const SPEECH_THRESHOLD = 0.02;   // RMS 能量阈值,超过视为"有人在说话"
const SILENCE_MS = 1100;         // 静音持续多久判定"说完了"
const MIN_SPEECH_MS = 400;       // 最短有效语音,过滤噪声误触发
const MAX_RECORD_MS = 55000;     // 最长录音保护(讯飞 iat 单次上限 60s,留余量)
const ASR_FRAME_BYTES = 1280;    // 讯飞每帧 1280 字节(40ms @16kHz 16bit)
const VOICE_ONSET_FRAMES = 3;    // 连续多少帧(每帧约128ms)有声音才判定"在说话",过滤键盘/物品瞬态声
// 静音音频(用户手势中播放一次,解锁移动端自动播放限制)
const SILENT_WAV = 'data:audio/wav;base64,UklGRmQGAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YUAGAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';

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

// 请求头:附带登录 token(若有)
function authHeaders(): Record<string, string> {
  const token = localStorage.getItem('token');
  return token ? { Authorization: 'Bearer ' + token } : {};
}

function genId(): string {
  try { return crypto.randomUUID(); } catch { return 't-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8); }
}
function newTitle(): string {
  const d = new Date();
  return `对话 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

// 从 ISO 时间生成会话标题
function formatTime(iso: string): string {
  const d = new Date(iso);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `对话 ${mm}-${dd} ${hh}:${mi}`;
}

// 三种语气(带反差)

const MODE_HINT: Record<Mode, string> = {
  idle: '',
  listening: '👂 小暖在听,直接开口说话即可…',
  speaking: '🔴 正在聆听…(说完会自动发送)',
  thinking: '💭 小暖正在想…',
  playing: '🔊 小暖在说…(直接开口可打断)',
};

export default function Home() {
  const [messages, setMessages] = useState<Msg[]>([]);
  const [mode, setMode] = useState<Mode>('idle');
  const [voiceOn, setVoiceOn] = useState(true);
  const [streamingReply, setStreamingReply] = useState('');
  const [liveTranscript, setLiveTranscript] = useState('');
  const [sessions, setSessions] = useState<Session[]>([]);
  const [currentThreadId, setCurrentThreadId] = useState('');
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [activeVoiceGroup, setActiveVoiceGroup] = useState('female'); // 当前音色分组 tab(女声/男声/童声)
  const [previewingId, setPreviewingId] = useState<string | null>(null); // 正在试听的音色 id
  const [previewLoading, setPreviewLoading] = useState(false);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const previewSeqRef = useRef(0); // 试听请求序号,用于取消过期请求(保证只播最后一次)
  const [memoryOpen, setMemoryOpen] = useState(false); // 记忆面板
  const [profile, setProfile] = useState<string | null>(null); // 小暖记住的画像
  const [memoryLoading, setMemoryLoading] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  const voiceOnRef = useRef(true);
  voiceOnRef.current = voiceOn;
  const threadIdRef = useRef('');
  threadIdRef.current = currentThreadId;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const lastValidInputRef = useRef(Date.now()); // 最后一次有效输入(识别出文字)时间,用于语音模式空闲自动关闭

  // 麦克风/音频资源
  const audioCtxRef = useRef<AudioContext | null>(null);
  const procRef = useRef<ScriptProcessorNode | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const currentAudioRef = useRef<HTMLAudioElement | null>(null);
  const ttsPlayerRef = useRef<HTMLAudioElement | null>(null); // 持久化播放器(移动端自动播放限制需复用同一元素)
  const audioUnlockedRef = useRef(false); // 是否已解锁自动播放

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

  const router = useRouter();

  // 路由守卫:未登录则跳转登录页
  useEffect(() => {
    if (!localStorage.getItem('token')) {
      router.push('/login');
    }
  }, [router]);

  // 退出登录
  function logout() {
    if (!window.confirm('确定退出登录吗?')) return;
    localStorage.removeItem('token');
    localStorage.removeItem('phone');
    router.push('/login');
  }

  // 初始化:加载设置 + 会话列表(会话从后端按用户加载)
  useEffect(() => {
    const savedSettings = loadJSON<Settings | null>('companion.settings', null);
    if (savedSettings?.nickname) setSettings({ ...DEFAULT_SETTINGS, ...savedSettings });

    fetch('/api/conversations', {
      headers: { ...authHeaders() },
    })
      .then((r) => r.json())
      .then((data) => {
        const threads = (data.threads ?? []) as { id: string; title: string; createdAt: string }[];
        if (threads.length > 0) {
          const list: Session[] = threads.map((t) => ({
            id: t.id,
            title: t.title || formatTime(t.createdAt),
            createdAt: new Date(t.createdAt).getTime(),
          }));
          setSessions(list);
          setCurrentThreadId(list[0].id);
        } else {
          const s: Session = { id: genId(), title: newTitle(), createdAt: Date.now() };
          setSessions([s]);
          setCurrentThreadId(s.id);
        }
      })
      .catch(() => {
        const s: Session = { id: genId(), title: newTitle(), createdAt: Date.now() };
        setSessions([s]);
        setCurrentThreadId(s.id);
      });
  }, []);

  // 设置变化时持久化
  useEffect(() => {
    saveJSON('companion.settings', settings);
  }, [settings]);

  // 会话切换时加载历史消息
  useEffect(() => {
    if (!currentThreadId) return;
    let cancelled = false;
    const welcome: Msg = { role: 'assistant', content: '你好呀,我是你的陪伴伙伴。点下面的🎤,或者打字跟我说说话吧。' };
    fetch('/api/history?thread=' + encodeURIComponent(currentThreadId), {
      headers: { ...authHeaders() },
    })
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
      a.removeAttribute('src');
      currentAudioRef.current = null;
    }
  }

  // 获取持久化的 TTS 播放器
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
    a.play().then(() => { a.pause(); a.removeAttribute('src'); }).catch(() => {});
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
    // 助手回合结束回到「等你说话」:重置 30s 计时,给你完整 30 秒
    lastValidInputRef.current = Date.now();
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
    if (!voiceOnRef.current) return;
    audioQueueRef.current.push(base64);
    if (!isPlayingRef.current) playNextInQueue();
  }

  // 把文字发给后端(agent 流式 + 分段 TTS),消费 SSE;用户消息由调用方先上屏
  async function requestReply(text: string) {
    const ac = new AbortController();
    abortRef.current = ac;
    let replyText = '';
    setStreamingReply('');
    vadRef.current.mode = 'thinking';
    setMode('thinking');

    try {
      const res = await fetch('/api/voice', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({
          text,
          thread: threadIdRef.current,
          nickname: settingsRef.current.nickname,
          tone: settingsRef.current.tone === 'auto' ? getVoiceTone(settingsRef.current.voiceId) : settingsRef.current.tone,
          voiceId: settingsRef.current.voiceId,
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

          if (data.type === 'textDelta') {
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
    // 丢弃无意义输入(空白/纯标点),不提交、不调接口
    const t = text.trim();
    if (!t || !/[\u4e00-\u9fffA-Za-z0-9]/.test(t)) {
      // 无有效输入:清掉字幕、回到监听,但不重置 30s 计时(避免杂音续命)
      setLiveTranscript('');
      const m: Mode = streamRef.current ? 'listening' : 'idle';
      vadRef.current.mode = m;
      setMode(m);
      return;
    }
    lastValidInputRef.current = Date.now();
    // ASR 出最终结果就立即固化为用户消息,不等后端回显;续说/打断时前半句不丢
    setMessages((m) => [...m, { role: 'user', content: t }]);
    setLiveTranscript('');
    requestReply(t);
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
    unlockAudio();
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
      lastValidInputRef.current = Date.now();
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

  // 试听音色:调用预览接口,播放固定样本句(用序号取消过期请求,保证只播最后一次)
  async function previewVoice(voiceId: string) {
    const cur = previewAudioRef.current;
    if (cur) { cur.onended = null; cur.pause(); previewAudioRef.current = null; }
    if (previewingId === voiceId && !previewLoading) { setPreviewingId(null); return; }
    const seq = ++previewSeqRef.current;
    setPreviewingId(voiceId);
    setPreviewLoading(true);
    try {
      const res = await fetch('/api/voice/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ voiceId }),
      });
      const data = await res.json();
      if (!data.audio) throw new Error(data.error || '预览失败');
      if (seq !== previewSeqRef.current) return; // 已有更新的预览请求,丢弃本次
      const audio = new Audio('data:audio/mp3;base64,' + data.audio);
      previewAudioRef.current = audio;
      audio.onended = () => { if (seq === previewSeqRef.current) setPreviewingId(null); };
      await audio.play();
      if (seq === previewSeqRef.current) setPreviewLoading(false);
    } catch {
      if (seq === previewSeqRef.current) {
        setPreviewLoading(false);
        setPreviewingId(null);
      }
    }
  }

  // 关闭设置弹窗时停止试听
  useEffect(() => {
    if (!settingsOpen) {
      previewSeqRef.current++;
      const cur = previewAudioRef.current;
      if (cur) { cur.onended = null; cur.pause(); previewAudioRef.current = null; }
      setPreviewingId(null);
      setPreviewLoading(false);
    }
  }, [settingsOpen]);

  // 打开记忆面板:读取画像
  async function openMemory() {
    setMemoryOpen(true);
    setMemoryLoading(true);
    setProfile(null);
    try {
      const res = await fetch('/api/memory/profile', { headers: { ...authHeaders() } });
      const data = await res.json();
      setProfile(data.memory ?? '');
    } catch {
      setProfile('');
    } finally {
      setMemoryLoading(false);
    }
  }

  // 清除记忆(二次确认)
  async function clearMemory() {
    if (!window.confirm('确定要让小暖忘记关于你的一切吗?此操作不可恢复')) return;
    setMemoryLoading(true);
    try {
      await fetch('/api/memory/clear', { method: 'POST', headers: { ...authHeaders() } });
      setProfile('');
    } catch {
      // 清除失败静默,保留原画像
    } finally {
      setMemoryLoading(false);
    }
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
    if (!window.confirm('确定删除这个会话吗?')) return;
    const next = sessions.filter((s) => s.id !== id);
    setSessions(next);
    fetch('/api/threads', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json', ...authHeaders() },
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

  // 语音模式 30 秒无有效输入自动关闭(有效输入=识别出文字,杂乱声音不计入)
  useEffect(() => {
    const timer = setInterval(() => {
      if (streamRef.current && Date.now() - lastValidInputRef.current > 30 * 1000) {
        stopListening();
      }
    }, 5000);
    return () => clearInterval(timer);
  }, []);


  return (
    <div style={{ display: 'flex', height: '100dvh', background: NEU.bg, color: NEU.text }}>
      {/* 会话列表 sidebar(覆盖式 + 遮罩) */}
      {sidebarOpen && (
        <>
          <div style={{ position: 'fixed', inset: 0, background: 'rgba(60,70,85,0.35)', zIndex: 90 }} onClick={() => setSidebarOpen(false)} />
          <aside style={{ position: 'fixed', left: 0, top: 0, bottom: 0, width: 280, display: 'flex', flexDirection: 'column', zIndex: 91, padding: 16, borderRadius: '0 22px 22px 0', background: NEU.bg }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '4px 6px 14px' }}>
              <span style={{ fontSize: 16, fontWeight: 600 }}>会话列表</span>
              <button onClick={() => setSidebarOpen(false)} style={{ border: 'none', cursor: 'pointer', color: NEU.textSub, width: 30, height: 30, ...neuCircleSm }}><IconClose size={14} /></button>
            </div>
            <button
              onClick={newSession}
              style={{ marginBottom: 14, padding: '12px', borderRadius: 14, border: 'none', fontSize: 14, cursor: 'pointer', fontWeight: 600, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, ...neuAccentButton }}
            >
              <IconPlus size={16} />
              新建对话
            </button>
            <div style={{ flex: 1, overflowY: 'auto', padding: '2px 4px' }}>
              {sessions.map((s) => (
                <div
                  key={s.id}
                  onClick={() => switchSession(s.id)}
                  style={{
                    padding: '11px 12px',
                    borderRadius: 12,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 6,
                    marginBottom: 8,
                    ...(s.id === currentThreadId ? { background: NEU.accentSoft, color: NEU.accentDeep, boxShadow: neuInsetSm.boxShadow } : { color: NEU.text }),
                  }}
                >
                  <span style={{ fontSize: 14, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {s.title}
                  </span>
                  <button
                    onClick={(e) => { e.stopPropagation(); deleteSession(s.id); }}
                    title="删除会话"
                    style={{ border: 'none', background: 'none', cursor: 'pointer', opacity: 0.5, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                  >
                    <IconTrash size={15} />
                  </button>
                </div>
              ))}
            </div>
          </aside>
        </>
      )}

      {/* 设置面板(右侧抽屉) */}
      {settingsOpen && (
        <div className="drawer-overlay" onClick={() => setSettingsOpen(false)}>
          <div className="drawer-panel" style={{ background: NEU.bg }} onClick={(e) => e.stopPropagation()}>
            {/* 头部 */}
            <div style={{ padding: '16px 16px 12px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexShrink: 0 }}>
              <span style={{ fontSize: 16, fontWeight: 600 }}>设置</span>
              <button onClick={() => setSettingsOpen(false)} style={{ border: 'none', cursor: 'pointer', color: NEU.textSub, width: 30, height: 30, ...neuCircleSm }}><IconClose size={14} /></button>
            </div>

            {/* 滚动主体 */}
            <div className="panel-body" style={{ padding: '0 20px' }}>
              {/* 智能体昵称 */}
              <div style={{ marginBottom: 16 }}>
                <label style={{ fontSize: 13, color: NEU.textSub, display: 'block', marginBottom: 8 }}>智能体昵称</label>
                <input
                  value={settings.nickname}
                  onChange={(e) => setSettings((p) => ({ ...p, nickname: e.target.value }))}
                  placeholder="给 TA 起个名字"
                  style={{ width: '100%', padding: '12px 14px', borderRadius: 14, border: 'none', fontSize: 15, outline: 'none', boxSizing: 'border-box', color: NEU.text, ...neuInset }}
                />
              </div>

              {/* 性格微调 */}
              <div style={{ marginBottom: 16 }}>
                <label style={{ fontSize: 13, color: NEU.textSub, display: 'block', marginBottom: 8 }}>性格</label>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  <button
                    type="button"
                    onClick={() => setSettings((p) => ({ ...p, tone: 'auto' }))}
                    style={{ padding: '8px 14px', borderRadius: 20, border: 'none', fontSize: 13, cursor: 'pointer', ...(settings.tone === 'auto' ? { background: NEU.accentSoft, color: NEU.accentDeep, boxShadow: neuInsetSm.boxShadow } : { background: 'transparent', color: NEU.textSub }) }}
                  >
                    跟随音色
                  </button>
                  {TONE_OPTIONS.map((t) => (
                    <button
                      type="button"
                      key={t.id}
                      onClick={() => setSettings((p) => ({ ...p, tone: t.id }))}
                      style={{ padding: '8px 14px', borderRadius: 20, border: 'none', fontSize: 13, cursor: 'pointer', ...(settings.tone === t.id ? { background: NEU.accentSoft, color: NEU.accentDeep, boxShadow: neuInsetSm.boxShadow } : { background: 'transparent', color: NEU.textSub }) }}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* 声音(横向 tab 分组 + 试听) */}
              <div style={{ marginBottom: 8 }}>
                <label style={{ fontSize: 13, color: NEU.textSub, display: 'block', marginBottom: 8 }}>声音</label>
                <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
                  {VOICE_GROUPS.map((group) => (
                    <button
                      type="button"
                      key={group.id}
                      onClick={() => setActiveVoiceGroup(group.id)}
                      style={{ flex: 1, padding: '10px 0', borderRadius: 12, border: 'none', fontSize: 14, cursor: 'pointer', fontWeight: 600, ...(activeVoiceGroup === group.id ? { background: NEU.accentSoft, color: NEU.accentDeep, boxShadow: neuInsetSm.boxShadow } : { background: 'transparent', color: NEU.textSub }) }}
                    >
                      {group.label}
                    </button>
                  ))}
                </div>
                {VOICE_GROUPS.filter((g) => g.id === activeVoiceGroup).map((group) => (
                  <div key={group.id}>
                    {group.voices.map((v) => {
                      const selected = settings.voiceId === v.id;
                      const previewing = previewingId === v.id;
                      return (
                        <div
                          key={v.id}
                          onClick={() => setSettings((p) => ({ ...p, voiceId: v.id }))}
                          style={{
                            margin: '0 2px 4px',
                            padding: '10px 12px',
                            borderRadius: 12,
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            gap: 8,
                            ...(selected ? { background: NEU.accentSoft, boxShadow: neuInsetSm.boxShadow } : {}),
                          }}
                        >
                          <span style={{ flex: 1, fontSize: 14, color: selected ? NEU.accentDeep : NEU.text }}>{v.name}</span>
                          {selected && <span style={{ fontSize: 14, color: NEU.accent }}>✓</span>}
                          <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); previewVoice(v.id); }}
                            title={previewing ? '停止' : '试听'}
                            style={{ border: 'none', cursor: 'pointer', padding: 0, width: 26, height: 26, color: previewing ? NEU.accent : NEU.textSub, ...neuCircleSm }}
                          >
                            {previewing ? <IconStop size={11} /> : <IconPlay size={12} />}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>

              {/* 记忆入口 */}
              <button
                type="button"
                onClick={() => { setSettingsOpen(false); openMemory(); }}
                style={{ width: '100%', padding: '12px 14px', borderRadius: 12, border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: 'transparent', color: NEU.text, fontSize: 14, fontWeight: 600 }}
              >
                <span>记忆</span>
                <span style={{ color: NEU.textSub, fontSize: 13 }}>小暖记住的你 ›</span>
              </button>
            </div>

            {/* 底部 */}
            <div style={{ padding: '12px 20px calc(20px + env(safe-area-inset-bottom))', flexShrink: 0 }}>
              <button
                onClick={() => setSettingsOpen(false)}
                style={{ width: '100%', padding: '12px', borderRadius: 14, border: 'none', fontSize: 15, cursor: 'pointer', fontWeight: 600, ...neuAccentButton }}
              >
                完成
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 记忆面板(底部 actionsheet) */}
      {memoryOpen && (
        <div className="sheet-overlay" onClick={() => setMemoryOpen(false)}>
          <div className="sheet-panel" style={{ ...neuRaised }} onClick={(e) => e.stopPropagation()}>
            <div style={{ padding: '18px 20px 14px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexShrink: 0 }}>
              <span style={{ fontSize: 17, fontWeight: 600 }}>记忆</span>
              <button onClick={() => setMemoryOpen(false)} style={{ border: 'none', cursor: 'pointer', color: NEU.textSub, width: 30, height: 30, ...neuCircleSm }}><IconClose size={14} /></button>
            </div>
            <div className="panel-body" style={{ padding: '0 20px' }}>
              <label style={{ fontSize: 13, color: NEU.textSub, display: 'block', marginBottom: 8 }}>小暖记住的你</label>
              <div style={{ padding: '14px 16px', borderRadius: 14, minHeight: 120, whiteSpace: 'pre-wrap', fontSize: 14, lineHeight: 1.7, color: NEU.text, wordBreak: 'break-word', ...neuInset }}>
                {memoryLoading ? '加载中…' : profile && profile.trim() ? profile : '小暖还没记住关于你的任何事。'}
              </div>
            </div>
            <div style={{ padding: '12px 20px calc(20px + env(safe-area-inset-bottom))', flexShrink: 0 }}>
              <button
                type="button"
                onClick={clearMemory}
                style={{ width: '100%', padding: '12px', borderRadius: 14, border: 'none', fontSize: 15, cursor: 'pointer', fontWeight: 600, background: NEU.error, color: '#fff', boxShadow: '5px 5px 12px rgba(163, 177, 198, 0.6), -5px -5px 12px rgba(255, 255, 255, 0.85)' }}
              >
                清除全部记忆
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 主聊天界面 */}
      <div style={{ flex: 1, maxWidth: 640, margin: '0 auto', display: 'flex', flexDirection: 'column', width: '100%' }}>
        <header style={{ padding: 'calc(12px + env(safe-area-inset-top)) 16px 12px', display: 'flex', alignItems: 'center', gap: 10 }}>
          <button onClick={() => setSidebarOpen(true)} title="会话列表" style={{ border: 'none', cursor: 'pointer', padding: 0, width: 40, height: 40, color: NEU.text, ...neuCircle }}><IconMenu size={20} /></button>
          <div style={{ width: 42, height: 42, borderRadius: '50%', background: NEU.accentSoft, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 22 }}>🌸</div>
          <div style={{ flex: 1 }}>
            <h1 style={{ margin: 0, fontSize: 17, color: NEU.text }}>{settings.nickname || '小暖'}</h1>
            <div style={{ fontSize: 12, color: NEU.textSub }}>温柔的情感陪伴</div>
          </div>
          <button onClick={() => setSettingsOpen(true)} title="设置" style={{ border: 'none', cursor: 'pointer', padding: 0, width: 34, height: 34, color: NEU.text, ...neuCircleSm }}><IconSettings size={16} /></button>
          <button onClick={logout} title="退出登录" style={{ border: 'none', cursor: 'pointer', padding: 0, width: 34, height: 34, opacity: 0.7, color: NEU.text, ...neuCircleSm }}><IconLogout size={15} /></button>
          <button
            onClick={() => setVoiceOn(!voiceOn)}
            title={voiceOn ? '关闭语音播报' : '开启语音播报'}
            style={{ border: 'none', cursor: 'pointer', padding: 0, width: 34, height: 34, color: NEU.text, ...neuCircleSm }}
          >
            {voiceOn ? <IconSoundOn size={15} /> : <IconSoundOff size={15} />}
          </button>
        </header>

        <div style={{ flex: 1, overflowY: 'auto', padding: '16px 16px 8px' }}>
          {messages.map((m, i) => (
            <div key={i} style={{ marginBottom: 14, display: 'flex', gap: 8, alignItems: 'flex-end', flexDirection: m.role === 'user' ? 'row-reverse' : 'row' }}>
              <div style={{ width: 34, height: 34, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 16, flexShrink: 0, ...(m.role === 'user' ? { background: NEU.accent, color: '#fff' } : { background: NEU.accentSoft }) }}>
                {m.role === 'user' ? <AvatarUser size={22} /> : '🌸'}
              </div>
              <div
                style={{
                  maxWidth: '78%',
                  padding: '11px 15px',
                  borderRadius: 16,
                  whiteSpace: 'pre-wrap',
                  lineHeight: 1.6,
                  ...(m.role === 'user' ? neuAccentBubble : neuRaisedSm),
                }}
              >
                {m.content}
              </div>
            </div>
          ))}
          {liveTranscript && (
            <div style={{ marginBottom: 14, display: 'flex', gap: 8, alignItems: 'flex-end', flexDirection: 'row-reverse' }}>
              <div style={{ width: 34, height: 34, borderRadius: '50%', background: NEU.accent, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}><AvatarUser size={22} /></div>
              <div style={{ maxWidth: '78%', padding: '11px 15px', borderRadius: 16, background: NEU.accentSoft, color: NEU.accentDeep, whiteSpace: 'pre-wrap', lineHeight: 1.6, boxShadow: neuInsetSm.boxShadow }}>
                {liveTranscript}▌
              </div>
            </div>
          )}
          {streamingReply && (
            <div style={{ marginBottom: 14, display: 'flex', gap: 8, alignItems: 'flex-end' }}>
              <div style={{ width: 34, height: 34, borderRadius: '50%', background: NEU.accentSoft, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 16, flexShrink: 0 }}>🌸</div>
              <div style={{ maxWidth: '78%', padding: '11px 15px', borderRadius: 16, whiteSpace: 'pre-wrap', lineHeight: 1.6, color: NEU.text, ...neuRaisedSm }}>
                {streamingReply}
              </div>
            </div>
          )}
          {MODE_HINT[mode] && (
            <div style={{ color: mode === 'speaking' ? NEU.error : NEU.textSub, fontSize: 13, padding: '2px 0 6px', textAlign: 'center' }}>
              {MODE_HINT[mode]}
            </div>
          )}
          <div ref={bottomRef} />
        </div>

        <div style={{ padding: '12px 16px calc(12px + env(safe-area-inset-bottom))' }}>
          <button
            type="button"
            onClick={toggleMic}
            style={{
              width: '100%',
              padding: '15px',
              borderRadius: 14,
              border: 'none',
              fontSize: 16,
              fontWeight: 600,
              cursor: 'pointer',
              ...(mode !== 'idle'
                ? { background: '#e5816a', color: '#fff', boxShadow: '5px 5px 12px rgba(163, 177, 198, 0.6), -5px -5px 12px rgba(255, 255, 255, 0.85)' }
                : neuAccentButton),
            }}
          >
            {mode === 'idle' ? '开启陪伴' : '关闭陪伴'}
          </button>
        </div>
      </div>
    </div>
  );
}