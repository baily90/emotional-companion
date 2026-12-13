import { NextResponse } from 'next/server';
import { MastraClient } from '@mastra/client-js';
import { synthesize } from '@/lib/tts';
import { getPhoneFromRequest } from '@/lib/auth';
import { createSplitter } from '@/lib/sentence';
import { parseSSE } from '@/lib/sse';
import { DEFAULT_VOICE_ID, isSystemVoiceId } from '@/lib/voices';
import { ownsVoice, removeVoice } from '@/lib/voice-store';

const client = new MastraClient({
  baseUrl: process.env.MASTRA_API_URL || 'http://localhost:4112',
});

// 三种语气(带反差)
const TONES: Record<string, string> = {
  gentle: '语气温柔、亲切，像老朋友一样轻声细语，偶尔带一点俏皮',
  playful: '语气活泼俏皮，喜欢开玩笑和吐槽，偶尔毒舌但刀子嘴豆腐心，能让人会心一笑',
  tsundere: '高冷傲娇，话不多但句句戳心，表面冷淡疏离，其实默默关心着对方',
};

// 动态人设:昵称 + 语气
function buildPersona(nickname: string, tone: string): string {
  const desc = TONES[tone] || TONES.gentle;
  const name = (nickname || '小暖').trim();
  return `你的名字叫「${name}」。${desc}`;
}

// 限制同时进行的 TTS 请求数(MiniMax 有账号级 QPS 限制)
class Semaphore {
  private queue: (() => void)[] = [];
  constructor(private available: number) {}

  async acquire() {
    if (this.available > 0) {
      this.available--;
      return;
    }
    await new Promise<void>((resolve) => this.queue.push(resolve));
  }

  release() {
    const next = this.queue.shift();
    if (next) next();
    else this.available++;
  }
}

// 语音接口(流式 SSE):输入文字(前端流式 ASR 已识别好)→ agent 流式 → 按句 MiniMax TTS → 逐句推音频
//
// 关键点:
// - LLM 的 text-delta 立即转发,不被 TTS 阻塞;
// - TTS 并发合成(默认 3),结果按 seq 顺序发送,保证前端播放顺序;
// - tts=false 时完全跳过合成(关闭语音播报不花 TTS 钱);
// - isNewThread=true 时才更新会话标题,避免每轮一次多余 RPC。
export async function POST(req: Request) {
  // 认证:从 token 解析手机号作为 resource
  const phone = getPhoneFromRequest(req);
  if (!phone) {
    return NextResponse.json({ error: '未登录' }, { status: 401 });
  }

  let text: string;
  let thread: string;
  let nickname: string;
  let tone: string;
  let voiceId: string;
  let tts: boolean;
  let isNewThread: boolean;
  try {
    const body = await req.json();
    text = body.text ?? '';
    thread = body.thread || 'local-thread';
    nickname = body.nickname ?? '';
    tone = body.tone ?? 'gentle';
    voiceId = String(body.voiceId ?? DEFAULT_VOICE_ID);
    tts = body.tts !== false; // 默认 true,兼容旧客户端
    isNewThread = body.isNewThread === true;
  } catch {
    return NextResponse.json({ error: '请求体格式错误' }, { status: 400 });
  }
  const resource = phone; // 用户隔离:resource = 手机号

  // 克隆音色必须是当前用户创建的;非法/已删除时回退默认音色
  if (!isSystemVoiceId(voiceId)) {
    const owned = await ownsVoice(phone, voiceId).catch(() => false);
    if (!owned) voiceId = DEFAULT_VOICE_ID;
  }
  const requestedVoiceId = voiceId;
  let ttsVoiceId = voiceId;

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      // 安全发送:客户端断开后 enqueue 会抛错,这里静默吞掉
      const send = (obj: Record<string, unknown>) => {
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(obj)}\n\n`));
        } catch {
          // client closed
        }
      };

      let stopped = false;
      const onAbort = () => {
        stopped = true;
      };
      req.signal.addEventListener('abort', onAbort);

      const splitter = createSplitter();
      const sem = new Semaphore(3);
      const ready = new Map<number, string>(); // seq -> base64 音频
      const texts = new Map<number, string>(); // seq -> 原文
      const jobs: Promise<void>[] = [];
      let seq = 0;
      let nextToSend = 0;
      let fellBackToDefault = false;

      const flushInOrder = () => {
        while (!stopped && ready.has(nextToSend)) {
          const audio = ready.get(nextToSend)!;
          const sentence = texts.get(nextToSend)!;
          ready.delete(nextToSend);
          texts.delete(nextToSend);
          send({ type: 'sentence', seq: nextToSend, text: sentence, audio });
          nextToSend++;
        }
      };

      const synth = async (n: number, sentence: string) => {
        if (!tts || stopped) return;
        await sem.acquire();
        try {
          if (stopped) return;
          let audio = '';
          try {
            audio = (await synthesize(sentence, ttsVoiceId)).toString('base64');
          } catch (e) {
            // 克隆音色可能已过期/被删除:回退默认音色并清理失效记录,
            // 避免整段回复都退化成纯文字。系统音色失败仍按单句降级处理。
            if (!fellBackToDefault && !isSystemVoiceId(requestedVoiceId)) {
              fellBackToDefault = true;
              ttsVoiceId = DEFAULT_VOICE_ID;
              await removeVoice(phone, requestedVoiceId).catch(() => {});
              send({ type: 'notice', message: '音色已失效，已切换为默认音色' });
              try {
                audio = (await synthesize(sentence, DEFAULT_VOICE_ID)).toString('base64');
              } catch (e2) {
                console.error('[tts] fallback synthesize failed:', e2);
              }
            } else {
              // 单句失败降级为纯文字,不中断整段回复
              console.error('[tts] synthesize failed:', e);
            }
          }
          if (stopped) return;
          ready.set(n, audio);
          flushInOrder();
        } finally {
          sem.release();
        }
      };

      const enqueueSentence = (sentence: string) => {
        const n = seq++;
        texts.set(n, sentence);
        jobs.push(synth(n, sentence));
      };

      try {
        if (!text) {
          send({ type: 'error', error: '缺少文字' });
          controller.close();
          return;
        }
        send({ type: 'recognized', text });

        // agent 流式 + 按句分段 TTS(动态人设:昵称 + 语气)
        const agent = client.getAgent('companion');
        const persona = buildPersona(nickname, tone);
        const agentStream = await agent.stream(
          [
            { role: 'system', content: persona },
            { role: 'user', content: text },
          ],
          { memory: { resource, thread } },
        );
        if (!agentStream.body) throw new Error('agent 未返回流');

        // 自己解析 SSE,以便客户端断开时能 cancel 上游、停止 LLM 生成
        for await (const chunk of parseSSE(agentStream.body, req.signal)) {
          if (stopped) break;

          // Mastra 会把上游模型错误(鉴权失败 / 限流 / 超时)作为 error 事件推出。
          // 之前这类事件被直接忽略,前端只能收到一个空的 done,看起来就是"没有回复"。
          if (chunk.type === 'error') {
            const raw = chunk.payload?.error;
            const message = typeof raw === 'string' ? raw : raw?.message || '模型调用失败';
            console.error('[agent] stream error:', message);
            send({ type: 'error', error: message });
            return;
          }

          if (chunk.type !== 'text-delta') continue; // 其他事件忽略
          const delta = chunk.payload?.text ?? '';
          if (!delta) continue;

          // 文字立即转发,不等 TTS
          send({ type: 'textDelta', text: delta });

          if (tts) {
            for (const sentence of splitter.push(delta)) enqueueSentence(sentence);
          }
        }

        if (tts && !stopped) {
          for (const sentence of splitter.flush()) enqueueSentence(sentence);
        }

        // 等所有在飞 / 排队的 TTS 完成
        await Promise.all(jobs);

        // 新会话首次消息才设置标题(去掉每轮的 get() 探测)
        if (!stopped && isNewThread) {
          try {
            const memThread = client.getMemoryThread({ threadId: thread, agentId: 'companion' });
            await memThread.update({ title: text.slice(0, 15), agentId: 'companion' } as any);
          } catch {
            // 标题失败不影响对话
          }
        }

        if (!stopped) send({ type: 'done' });
      } catch (e: any) {
        if (!stopped) send({ type: 'error', error: e?.message || '语音处理失败' });
      } finally {
        req.signal.removeEventListener('abort', onAbort);
        try {
          controller.close();
        } catch {
          // already closed
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    },
  });
}
