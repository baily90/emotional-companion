import { describe, expect, it } from 'vitest';
import { parseSSE } from './sse';

function streamOf(chunks: string[]) {
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
}

async function collect(chunks: string[]) {
  const out: unknown[] = [];
  for await (const event of parseSSE(streamOf(chunks))) out.push(event);
  return out;
}

describe('parseSSE', () => {
  it('跨 chunk 拼接同一个事件', async () => {
    expect(await collect(['data: {"type":"text-', 'delta","x":1}\n\n'])).toEqual([
      { type: 'text-delta', x: 1 },
    ]);
  });

  it('忽略心跳、非法 JSON 和 [DONE]', async () => {
    expect(
      await collect([': ping\n\ndata: not-json\n\ndata: {"ok":true}\n\ndata: [DONE]\n\n']),
    ).toEqual([{ ok: true }]);
  });

  it('兼容 CRLF 换行', async () => {
    expect(await collect(['data: {"a":1}\r\n\r\n'])).toEqual([{ a: 1 }]);
  });

  it('多个事件按顺序产出', async () => {
    expect(await collect(['data: {"n":1}\n\ndata: {"n":2}\n\n'])).toEqual([{ n: 1 }, { n: 2 }]);
  });
});
