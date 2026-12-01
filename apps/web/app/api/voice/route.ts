import { NextResponse } from 'next/server';
import { MastraClient } from '@mastra/client-js';
import { synthesize } from '@/lib/tts';
import { getPhoneFromRequest } from '@/lib/auth';

const client = new MastraClient({
  baseUrl: process.env.MASTRA_API_URL || 'http://localhost:4112',
});

const SENTENCE_ENDERS = '。！？!?；;\n';
const MIN_SENTENCE_LEN = 4; // 少于 4 字的短句不单独合成,避免「嗯」「好」碎片

// 从累积文本里切出已完整结束的句子,返回 { done, rest }
function extractSentences(buffer: string): { done: string[]; rest: string } {
  let lastEnd = -1;
  for (let i = 0; i < buffer.length; i++) {
    if (SENTENCE_ENDERS.includes(buffer[i])) lastEnd = i;
  }
  if (lastEnd < 0) return { done: [], rest: buffer };

  const complete = buffer.slice(0, lastEnd + 1);
  let rest = buffer.slice(lastEnd + 1);

  const done: string[] = [];
  const parts = complete.split(/(?<=[。！？!?；;\n])/).filter(Boolean);
  for (const p of parts) {
    const t = p.trim();
    if (t.length >= MIN_SENTENCE_LEN) done.push(t);
    else rest = t + rest; // 太短的片段留到下一轮凑够再切
  }
  return { done, rest };
}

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

// 语音接口(流式 SSE):输入文字(前端流式 ASR 已识别好)→ agent 流式 → 按句 MiniMax TTS → 逐句推音频
export async function POST(req: Request) {
  // 认证:从 token 解析手机号作为 resource
  const phone = getPhoneFromRequest(req);
  if (!phone) {
    return NextResponse.json({ error: '未登录' }, { status: 401 });
  }

  let text: string, thread: string, nickname: string, tone: string, voiceId: string;
  try {
    const body = await req.json();
    text = body.text ?? '';
    thread = body.thread || 'local-thread';
    nickname = body.nickname ?? '';
    tone = body.tone ?? 'gentle';
    voiceId = body.voiceId ?? 'female-shaonv';
  } catch {
    return NextResponse.json({ error: '请求体格式错误' }, { status: 400 });
  }
  const resource = phone; // 用户隔离:resource = 手机号

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      // 安全发送:客户端断开后 enqueue 会抛错,这里静默吞掉
      const send = (obj: Record<string, unknown>) => {
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(obj)}\n\n`));
        } catch {}
      };

      try {
        // 1. 拿到识别文字(前端流式 ASR 已识别好)
        if (!text) {
          send({ type: 'error', error: '缺少文字' });
          controller.close();
          return;
        }
        send({ type: 'recognized', text });

        // 2. agent 流式 + 按句分段 TTS(动态人设:昵称 + 语气)
        const agent = client.getAgent('companion');
        const persona = buildPersona(nickname, tone);
        const agentStream = await agent.stream([
          { role: 'system', content: persona },
          { role: 'user', content: text },
        ], {
          memory: { resource, thread },
        });

        // 自己解析 SSE 流(而非 processDataStream),以便客户端断开时能 cancel 上游、停止 LLM 生成
        const reader = agentStream.body!.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let buf = '';
        let stopped = false;

        const onAbort = () => {
          stopped = true;
          try { reader.cancel(); } catch {}
        };
        req.signal.addEventListener('abort', onAbort);

        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buf += decoder.decode(value, { stream: true });
            const events = buf.split('\n\n');
            buf = events.pop() ?? '';
            for (const ev of events) {
              const line = ev.trim();
              if (!line.startsWith('data:')) continue;
              let chunk: any;
              try { chunk = JSON.parse(line.slice(5).trim()); } catch { continue; }
              if (chunk.type === 'text-delta') {
                const delta = chunk.payload?.text ?? '';
                buffer += delta;
                send({ type: 'textDelta', text: delta });
                const { done: sentences, rest } = extractSentences(buffer);
                buffer = rest;
                for (const s of sentences) {
                  const audioBuf = await synthesize(s, voiceId);
                  send({ type: 'sentence', text: s, audio: audioBuf.toString('base64') });
                }
              }
              // 其他 chunk(start / step-start / reasoning-* / finish 等)忽略
            }
          }
        } finally {
          req.signal.removeEventListener('abort', onAbort);
        }

        // 新会话自动设置标题(第一条消息前 15 字)
        if (!stopped) {
          try {
            const memThread = client.getMemoryThread({ threadId: thread, agentId: 'companion' });
            const info: any = await memThread.get();
            if (!info?.title) {
              await memThread.update({ title: text.slice(0, 15), agentId: 'companion' } as any);
            }
          } catch {}
        }

        // 3. flush 剩余文本(客户端已断开则跳过)
        if (!stopped) {
          const remaining = buffer.trim();
          if (remaining) {
            const audioBuf = await synthesize(remaining, voiceId);
            send({ type: 'sentence', text: remaining, audio: audioBuf.toString('base64') });
          }
          send({ type: 'done' });
        }
      } catch (e: any) {
        send({ type: 'error', error: e?.message || '语音处理失败' });
      } finally {
        try { controller.close(); } catch {}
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
