// SSE 解析(前后端共用)
// - 按 `\n\n` 分事件,兼容 `\r\n`;
// - 只取 `data:` 行,JSON 解析失败的 chunk 静默跳过;
// - 支持 AbortSignal:中断时 cancel 上游 reader,真正停止 LLM 生成。

export async function* parseSSE(
  stream: ReadableStream<Uint8Array>,
  signal?: AbortSignal,
): AsyncGenerator<any> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  let finished = false;

  const onAbort = () => {
    try {
      void reader.cancel();
    } catch {
      // ignore
    }
  };
  signal?.addEventListener('abort', onAbort, { once: true });

  try {
    while (!finished) {
      let result: ReadableStreamReadResult<Uint8Array>;
      try {
        result = await reader.read();
      } catch (e) {
        if (signal?.aborted) return;
        throw e;
      }
      if (result.done) break;

      buf += decoder.decode(result.value, { stream: true });
      buf = buf.replace(/\r\n/g, '\n');

      let idx: number;
      while ((idx = buf.indexOf('\n\n')) >= 0) {
        const raw = buf.slice(0, idx);
        buf = buf.slice(idx + 2);

        const data = raw
          .split('\n')
          .filter((line) => line.startsWith('data:'))
          .map((line) => line.slice(5).trimStart())
          .join('\n');

        if (!data) continue;
        if (data === '[DONE]') {
          finished = true;
          break;
        }
        try {
          yield JSON.parse(data);
        } catch {
          // 非 JSON 事件(心跳等)忽略
        }
      }
    }
  } finally {
    signal?.removeEventListener('abort', onAbort);
    try {
      await reader.cancel();
    } catch {
      // ignore
    }
  }
}
