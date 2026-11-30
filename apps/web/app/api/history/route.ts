import { NextResponse } from 'next/server';
import { MastraClient } from '@mastra/client-js';
import { getPhoneFromRequest } from '@/lib/auth';

const client = new MastraClient({
  baseUrl: process.env.MASTRA_API_URL || 'http://localhost:4112',
});

// 从消息对象里提取纯文本
function extractText(m: any): string {
  if (typeof m.content === 'string') return m.content;
  const c = m.content;
  if (c?.content && typeof c.content === 'string') return c.content;
  if (Array.isArray(c?.parts)) {
    return c.parts
      .filter((p: any) => p.type === 'text')
      .map((p: any) => p.text)
      .join('');
  }
  return '';
}

// 拉取对话历史(agent 的 memory 已持久化)
export async function GET(req: Request) {
  // 认证:从 token 解析手机号作为 resource
  const phone = getPhoneFromRequest(req);
  if (!phone) {
    return NextResponse.json({ messages: [], error: '未登录' }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const resource = phone; // 用户隔离:resource = 手机号
  const thread = searchParams.get('thread') || 'local-thread';

  try {
    const res = await client.listThreadMessages(thread, {
      agentId: 'companion',
      resourceId: resource,
      perPage: 200,
    });

    // 提取 user/assistant 的文本消息(接口默认升序,旧在前)
    const messages = (res.messages ?? [])
      .filter((m: any) => m.role === 'user' || m.role === 'assistant')
      .map((m: any) => ({ role: m.role, content: extractText(m) }))
      .filter((m: any) => m.content.trim().length > 0);

    return NextResponse.json({ messages });
  } catch (e: any) {
    return NextResponse.json({ messages: [], error: e?.message });
  }
}
