import { DEFAULT_VOICE_ID, type Tone } from './voices';

export type Msg = { role: 'user' | 'assistant'; content: string };

export type Session = { id: string; title: string; createdAt: number };

export type Settings = { nickname: string; voiceId: string; tone: Tone | 'auto' };

export const DEFAULT_SETTINGS: Settings = {
  nickname: '小暖',
  voiceId: DEFAULT_VOICE_ID,
  tone: 'auto',
};

// 对话状态机
export type Mode = 'idle' | 'listening' | 'speaking' | 'thinking' | 'playing';

export const MODE_HINT: Record<Mode, string> = {
  idle: '',
  listening: '👂 小暖在听,直接开口说话即可…',
  speaking: '🔴 正在聆听…(说完会自动发送)',
  thinking: '💭 小暖正在想…',
  playing: '🔊 小暖在说…(直接开口可打断)',
};

export const WELCOME_MESSAGE: Msg = {
  role: 'assistant',
  content: '你好呀,我是你的陪伴伙伴。点下面的🎤,或者打字跟我说说话吧。',
};
