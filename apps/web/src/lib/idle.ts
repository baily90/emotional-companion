import type { Mode } from './chat-types';

export const IDLE_STOP_MS = 30 * 1000; // 语音模式无有效输入自动关闭

export type IdleStopInput = {
  mode: Mode;
  micOn: boolean;
  lastValidInput: number;
  now: number;
  timeout?: number;
};

// 只有在「麦克风开着 + 正在等用户说话(listening)」时才允许空闲自动关闭。
// thinking/playing/speaking 期间不计时,避免 TTS 播到一半被关掉。
export function shouldStopIdle({
  mode,
  micOn,
  lastValidInput,
  now,
  timeout = IDLE_STOP_MS,
}: IdleStopInput): boolean {
  return micOn && mode === 'listening' && now - lastValidInput > timeout;
}
