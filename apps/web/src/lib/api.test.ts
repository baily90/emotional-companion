import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiFetch } from './api';

function stubFetch(res: Response) {
  const mock = vi.fn().mockResolvedValue(res);
  vi.stubGlobal('fetch', mock);
  return mock;
}

describe('apiFetch', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('401 响应原样返回,不抛异常(跳转由全局处理负责)', async () => {
    const res = new Response(JSON.stringify({ error: '未登录' }), { status: 401 });
    stubFetch(res);

    await expect(apiFetch('/api/threads')).resolves.toBe(res);
  });

  it('保留调用方传入的 method / headers', async () => {
    const fetchMock = stubFetch(new Response('{}', { status: 200 }));

    await apiFetch('/api/voice', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/voice');
    expect(init.method).toBe('POST');
    expect(init.body).toBe('{}');
    expect((init.headers as Headers).get('Content-Type')).toBe('application/json');
  });

  it('非 401 响应不触发跳转逻辑', async () => {
    const res = new Response('{}', { status: 500 });
    stubFetch(res);

    await expect(apiFetch('/api/voice')).resolves.toBe(res);
  });
});
