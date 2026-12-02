import { NextResponse } from 'next/server';
import { getPhoneFromRequest } from '@/lib/auth';

// 读取小暖记住的用户画像(workingMemory)
export async function GET(req: Request) {
  const phone = getPhoneFromRequest(req);
  if (!phone) return NextResponse.json({ error: '未登录' }, { status: 401 });

  const agentBase = process.env.MASTRA_API_URL || 'http://localhost:4112';
  try {
    const res = await fetch(`${agentBase}/api/memory/profile?resourceId=${encodeURIComponent(phone)}`);
    const data = await res.json();
    return NextResponse.json(data);
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || '读取失败' }, { status: 500 });
  }
}
