import { NextResponse } from 'next/server';
import { synthesize } from '@/lib/tts';
import { getPhoneFromRequest } from '@/lib/auth';
import { PREVIEW_TEXT } from '@/lib/voices';

// 音色试听:给定 voiceId,返回固定样本句的 mp3(base64)
export async function POST(req: Request) {
  const phone = getPhoneFromRequest(req);
  if (!phone) return NextResponse.json({ error: '未登录' }, { status: 401 });

  let voiceId: string;
  try {
    const body = await req.json();
    voiceId = body.voiceId ?? 'female-shaonv';
  } catch {
    return NextResponse.json({ error: '请求体格式错误' }, { status: 400 });
  }

  try {
    const audioBuf = await synthesize(PREVIEW_TEXT, voiceId);
    return NextResponse.json({ audio: audioBuf.toString('base64') });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || '预览失败' }, { status: 500 });
  }
}
