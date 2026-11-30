import { NextResponse } from 'next/server';
import { MastraClient } from '@mastra/client-js';
import { getPhoneFromRequest } from '@/lib/auth';

const client = new MastraClient({
  baseUrl: process.env.MASTRA_API_URL || 'http://localhost:4112',
});

// 会话列表:按当前用户(resource=手机号)列出 thread
export async function GET(req: Request) {
  const phone = getPhoneFromRequest(req);
  if (!phone) {
    return NextResponse.json({ threads: [], error: '未登录' }, { status: 401 });
  }

  try {
    const res = await client.listMemoryThreads({ resourceId: phone, agentId: 'companion' });
    const threads = (res.threads ?? []).map((t: any) => ({
      id: t.id,
      title: t.title || '',
      createdAt: t.createdAt,
    }));
    return NextResponse.json({ threads });
  } catch (e: any) {
    return NextResponse.json({ threads: [], error: e?.message });
  }
}
