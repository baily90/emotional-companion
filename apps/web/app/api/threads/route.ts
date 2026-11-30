import { NextResponse } from 'next/server';
import { MastraClient } from '@mastra/client-js';
import { getPhoneFromRequest } from '@/lib/auth';

const client = new MastraClient({
  baseUrl: process.env.MASTRA_API_URL || 'http://localhost:4112',
});

// 删除会话(清理后端 memory)
export async function DELETE(req: Request) {
  // 认证:从 token 解析手机号
  const phone = getPhoneFromRequest(req);
  if (!phone) {
    return NextResponse.json({ error: '未登录' }, { status: 401 });
  }

  try {
    const { threadId } = await req.json();
    if (!threadId) return NextResponse.json({ error: '缺少 threadId' }, { status: 400 });
    await client.deleteThread(threadId, { agentId: 'companion' });
    return NextResponse.json({ ok: true });
  } catch (e: any) {
    // 删除失败不阻塞前端(会话从本地列表移除即可)
    return NextResponse.json({ ok: false, error: e?.message });
  }
}
