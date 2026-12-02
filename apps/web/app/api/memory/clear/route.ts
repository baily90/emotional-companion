import { NextResponse } from 'next/server';
import { getPhoneFromRequest } from '@/lib/auth';

// 清除记忆:画像(workingMemory)+ 长期记忆向量
export async function POST(req: Request) {
  const phone = getPhoneFromRequest(req);
  if (!phone) return NextResponse.json({ error: '未登录' }, { status: 401 });

  const agentBase = process.env.MASTRA_API_URL || 'http://localhost:4112';
  try {
    const res = await fetch(`${agentBase}/api/memory/clear`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ resourceId: phone }),
    });
    const data = await res.json();
    return NextResponse.json(data);
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || '清除失败' }, { status: 500 });
  }
}
