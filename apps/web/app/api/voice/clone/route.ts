import { createHash } from 'node:crypto';
import { NextResponse } from 'next/server';
import { getPhoneFromRequest } from '@/lib/auth';
import {
  addVoice,
  countAllVoices,
  countVoices,
  listVoices,
  maxClonedVoices,
  maxClonedVoicesTotal,
  ownsVoice,
  removeVoice,
} from '@/lib/voice-store';
import { cloneVoice, deleteMiniMaxVoice, demoAudioToBase64, MAX_SAMPLE_BYTES, uploadVoiceSample } from '@/lib/minimax-voice';
import { parseWavInfo } from '@/lib/wav-info';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MIN_SAMPLE_SECONDS = 10; // MiniMax 下限
const MAX_SAMPLE_SECONDS = 300; // MiniMax 上限(前端最多录 45s)
const CLONE_COOLDOWN_MS = 15_000;

// 同一实例内的简单节流:防连点/并发创建。多实例部署时每个实例独立。
const inFlight = new Set<string>();
const lastSuccessAt = new Map<string, number>();

function jsonError(error: string, status: number) {
  return NextResponse.json({ error }, { status });
}

function cleanName(raw: unknown): string {
  const s = typeof raw === 'string' ? raw.trim().replace(/\s+/g, ' ') : '';
  // 按 Unicode 码点截断,避免 emoji 被切坏
  return Array.from(s).slice(0, 20).join('') || '我的声音';
}

function genVoiceId(phone: string): string {
  // 8~256 字符、字母开头、仅 [A-Za-z0-9_-],且不暴露手机号
  const hash = createHash('sha256')
    .update(`${phone}:${Date.now()}:${Math.random()}`)
    .digest('hex')
    .slice(0, 24);
  return `v${hash}`;
}

export async function GET(req: Request) {
  const phone = getPhoneFromRequest(req);
  if (!phone) return jsonError('未登录', 401);

  try {
    const voices = await listVoices(phone);
    return NextResponse.json({ voices, used: voices.length, limit: maxClonedVoices() });
  } catch (e: any) {
    console.error('[voice-clone] list failed:', e);
    return jsonError('读取我的音色失败', 500);
  }
}

export async function POST(req: Request) {
  const phone = getPhoneFromRequest(req);
  if (!phone) return jsonError('未登录', 401);

  const now = Date.now();
  const last = lastSuccessAt.get(phone) || 0;
  if (now - last < CLONE_COOLDOWN_MS) return jsonError('操作太频繁，请稍后再试', 429);
  if (inFlight.has(phone)) return jsonError('正在生成音色，请稍候', 409);

  inFlight.add(phone);
  let voiceCreated = false;
  let voiceId = '';

  try {
    let form: FormData;
    try {
      form = await req.formData();
    } catch {
      return jsonError('请求格式错误', 400);
    }

    if (form.get('consent') !== '1') {
      return jsonError('请先确认已获得声音授权', 400);
    }

    const file = form.get('audio');
    if (!file || typeof file === 'string' || typeof (file as Blob).arrayBuffer !== 'function') {
      return jsonError('缺少录音文件', 400);
    }
    const upload = file as File;
    if (upload.size > MAX_SAMPLE_BYTES) return jsonError('录音文件不能超过 20MB', 413);
    if (upload.size === 0) return jsonError('录音文件为空', 400);

    const buf = Buffer.from(await upload.arrayBuffer());
    const mime = upload.type || 'audio/wav';
    const filename = (upload.name || 'voice-sample.wav').toLowerCase();
    const ext = filename.split('.').pop() || '';

    if (!['wav', 'mp3', 'm4a'].includes(ext) && !/audio\/(wav|x-wav|mpeg|mp3|mp4|x-m4a)/.test(mime)) {
      return jsonError('仅支持 wav / mp3 / m4a 格式', 400);
    }

    if (ext === 'wav' || mime.includes('wav')) {
      const info = parseWavInfo(buf);
      if (!info) return jsonError('无法解析录音文件，请重新录制', 400);
      if (info.duration < MIN_SAMPLE_SECONDS) {
        return jsonError(`录音太短，请至少录制 ${MIN_SAMPLE_SECONDS} 秒`, 400);
      }
      if (info.duration > MAX_SAMPLE_SECONDS) {
        return jsonError('录音太长，请控制在 5 分钟以内', 400);
      }
    }

    const limit = maxClonedVoices();
    const count = await countVoices(phone);
    if (count >= limit) {
      return jsonError(`最多只能创建 ${limit} 个克隆音色，请先删除不用的`, 409);
    }
    const totalLimit = maxClonedVoicesTotal();
    if (totalLimit !== null && (await countAllVoices()) >= totalLimit) {
      return jsonError('音色槽位已满，请稍后再试或联系管理员', 409);
    }

    const name = cleanName(form.get('name'));
    voiceId = genVoiceId(phone);

    const fileId = await uploadVoiceSample(buf, mime);
    const cloned = await cloneVoice(fileId, voiceId);
    voiceCreated = true;
    voiceId = cloned.voiceId;

    const voice = await addVoice(phone, { id: voiceId, name });

    let demoAudio = '';
    try {
      demoAudio = await demoAudioToBase64(cloned.demoAudio);
    } catch (e) {
      // 试听音频拿不到不影响音色创建,前端仍可用真实 TTS 试听
      console.error('[voice-clone] demo audio failed:', e);
    }

    lastSuccessAt.set(phone, Date.now());
    return NextResponse.json({ voice, demoAudio, used: count + 1, limit });
  } catch (e: any) {
    console.error('[voice-clone] create failed:', e);
    // MiniMax 侧已创建但本地落库失败:尽量回收,避免占槽位
    if (voiceCreated) {
      try {
        await deleteMiniMaxVoice(voiceId);
      } catch (cleanupErr) {
        console.error('[voice-clone] cleanup failed:', cleanupErr);
      }
    }
    const msg: string = e?.message || '音色复刻失败';
    return jsonError(msg, 502);
  } finally {
    inFlight.delete(phone);
  }
}

export async function DELETE(req: Request) {
  const phone = getPhoneFromRequest(req);
  if (!phone) return jsonError('未登录', 401);

  const { searchParams } = new URL(req.url);
  const voiceId = searchParams.get('voiceId') || '';
  if (!voiceId) return jsonError('缺少 voiceId', 400);

  try {
    const owned = await ownsVoice(phone, voiceId);
    if (!owned) return jsonError('音色不存在', 404);

    // MiniMax 侧删除失败(例如已过期)不阻塞本地清理
    try {
      await deleteMiniMaxVoice(voiceId);
    } catch (e) {
      console.error('[voice-clone] minimax delete failed:', e);
    }

    await removeVoice(phone, voiceId);
    return NextResponse.json({ ok: true });
  } catch (e: any) {
    console.error('[voice-clone] delete failed:', e);
    return jsonError('删除失败，请稍后再试', 500);
  }
}
