import { NextResponse } from 'next/server';
import { synthesize } from '@/lib/tts';
import { getPhoneFromRequest } from '@/lib/auth';
import { isSystemVoiceId, PREVIEW_TEXT } from '@/lib/voices';
import { markActivated, ownsVoice } from '@/lib/voice-store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// 试听会真实调用 T2A(克隆音色还会触发首次使用计费),做一层轻量节流
const PREVIEW_COOLDOWN_MS = 1200;
const lastPreviewAt = new Map<string, number>();

// 音色试听:给定 voiceId,返回固定样本句的 mp3(base64)
export async function POST(req: Request) {
  const phone = getPhoneFromRequest(req);
  if (!phone) return NextResponse.json({ error: '未登录' }, { status: 401 });

  let voiceId: string;
  try {
    const body = await req.json();
    voiceId = String(body.voiceId ?? 'female-shaonv');
  } catch {
    return NextResponse.json({ error: '请求体格式错误' }, { status: 400 });
  }

  if (!/^[A-Za-z0-9_-]{1,256}$/.test(voiceId)) {
    return NextResponse.json({ error: '音色 ID 不合法' }, { status: 400 });
  }

  // 非系统音色必须是当前用户创建的克隆音色,避免共用 API Key 下互相盗用
  const system = isSystemVoiceId(voiceId);
  if (!system) {
    const owned = await ownsVoice(phone, voiceId).catch(() => false);
    if (!owned) return NextResponse.json({ error: '音色不存在' }, { status: 403 });
  }

  const now = Date.now();
  if (now - (lastPreviewAt.get(phone) || 0) < PREVIEW_COOLDOWN_MS) {
    return NextResponse.json({ error: '操作太频繁，请稍后再试' }, { status: 429 });
  }
  lastPreviewAt.set(phone, now);

  try {
    const audioBuf = await synthesize(PREVIEW_TEXT, voiceId);
    // 真实 T2A 成功 = 克隆音色已被激活(MiniMax 7 天不活跃会删除)
    if (!system) await markActivated(voiceId).catch((e) => console.error('[voice-preview] mark activated failed:', e));
    return NextResponse.json({ audio: audioBuf.toString('base64') });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || '预览失败' }, { status: 500 });
  }
}
