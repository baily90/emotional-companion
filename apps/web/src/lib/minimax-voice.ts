// MiniMax 音色快速复刻(仅服务端使用)
//
// 流程:上传样本 → 创建/克隆音色 → 返回 demo_audio。
// 克隆本身不扣费;首次用该 voice_id 做真实 T2A 时才扣音色费(约 ¥9.9/个)。

import { CLONE_DEMO_TEXT } from './voices';

const BASE = (process.env.MINIMAX_API_BASE || 'https://api.minimax.cn').replace(/\/+$/, '');
const MODEL = process.env.MINIMAX_TTS_MODEL || 'speech-2.8-turbo';
// voice_clone 的 model 只影响试听音频;个别账号/套餐对 2.8 的支持不同,可用环境变量覆盖
const CLONE_MODEL = process.env.MINIMAX_CLONE_MODEL || MODEL;

export const MAX_SAMPLE_BYTES = 20 * 1024 * 1024; // MiniMax 上限 20MB

function endpoint(pathname: string): string {
  const url = new URL(pathname, BASE);
  const groupId = process.env.MINIMAX_GROUP_ID;
  if (groupId) url.searchParams.set('GroupId', groupId);
  return url.toString();
}

function authHeaders(): Record<string, string> {
  const apiKey = process.env.MINIMAX_API_KEY;
  if (!apiKey) throw new Error('服务端未配置 MINIMAX_API_KEY');
  return { Authorization: `Bearer ${apiKey}` };
}

function baseError(data: any, action: string): Error | null {
  const resp = data?.base_resp;
  if (resp && resp.status_code !== 0) {
    const trace = data?.trace_id || resp.trace_id;
    const suffix = trace ? ` [trace_id: ${trace}]` : '';
    return new Error(`MiniMax ${action}失败(${resp.status_code}): ${resp.status_msg || '未知错误'}${suffix}`);
  }
  return null;
}

async function readJson(res: Response, action: string): Promise<any> {
  let data: any;
  try {
    data = await res.json();
  } catch {
    throw new Error(`MiniMax ${action}失败: 返回内容不是 JSON(HTTP ${res.status})`);
  }
  const err = baseError(data, action);
  if (err) throw err;
  if (!res.ok) throw new Error(`MiniMax ${action}失败(HTTP ${res.status})`);
  const unwrapped = data?.data ?? data?.output ?? data;
  const innerErr = baseError(unwrapped, action);
  if (innerErr) throw innerErr;
  return unwrapped;
}

// voice_clone 的 file_id 必须是数字,传字符串会报 2013 invalid params。
// 数字原样保留;数字字符串转成 number;其他形式的 ID 保持字符串。
export function normalizeFileId(raw: unknown): string | number {
  if (typeof raw === 'number') return raw;
  const s = String(raw).trim();
  if (!/^\d+$/.test(s)) return s;
  const n = Number(s);
  return Number.isSafeInteger(n) ? n : s;
}

// 上传复刻样本,返回 file_id
export async function uploadVoiceSample(buf: Buffer, mime: string): Promise<string | number> {
  if (buf.length > MAX_SAMPLE_BYTES) throw new Error('录音文件超过 20MB');

  const form = new FormData();
  form.append('purpose', 'voice_clone');
  const bytes = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
  form.append('file', new Blob([bytes], { type: mime || 'audio/wav' }), 'voice-sample.wav');

  const res = await fetch(endpoint('/v1/files/upload'), {
    method: 'POST',
    headers: authHeaders(),
    body: form,
    signal: AbortSignal.timeout(60_000),
  });
  const data = await readJson(res, '上传录音');
  const fileId = data?.file?.file_id ?? data?.file_id;
  if (fileId === undefined || fileId === null || fileId === '') {
    throw new Error('MiniMax 上传录音失败: 未返回 file_id');
  }
  return normalizeFileId(fileId);
}

// 创建克隆音色。demo_audio 为试听音频(url 或 hex),由调用方转换。
export async function cloneVoice(fileId: string | number, voiceId: string): Promise<{ voiceId: string; demoAudio: string }> {
  const res = await fetch(endpoint('/v1/voice_clone'), {
    method: 'POST',
    headers: { ...authHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({
      file_id: fileId,
      voice_id: voiceId,
      model: CLONE_MODEL,
      text: CLONE_DEMO_TEXT,
      output_format: 'url',
    }),
    signal: AbortSignal.timeout(120_000),
  });
  const data = await readJson(res, '复刻音色');
  const id = data?.voice_id || voiceId;
  return { voiceId: String(id), demoAudio: typeof data?.demo_audio === 'string' ? data.demo_audio : '' };
}

// 删除克隆音色(已过期/不存在时静默失败,不影响本地记录清理)
export async function deleteMiniMaxVoice(voiceId: string): Promise<void> {
  const res = await fetch(endpoint('/v1/delete_voice'), {
    method: 'POST',
    headers: { ...authHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ voice_id: voiceId, voice_type: 'voice_cloning' }),
    signal: AbortSignal.timeout(30_000),
  });
  const data = await res.json().catch(() => null);
  const err = baseError(data, '删除音色');
  if (err) throw err;
}

/**
 * 把 voice_clone 返回的 demo_audio 统一转成 base64,便于前端直接播放。
 * output_format=url 时是 https 链接;兜底兼容 hex / base64(部分代理会这样返回)。
 */
export async function demoAudioToBase64(demo: string): Promise<string> {
  if (!demo) return '';

  if (/^https?:\/\//i.test(demo)) {
    const res = await fetch(demo, { signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`下载试听音频失败(HTTP ${res.status})`);
    const buf = Buffer.from(await res.arrayBuffer());
    return buf.toString('base64');
  }

  if (/^[0-9a-f]+$/i.test(demo) && demo.length % 2 === 0) {
    return Buffer.from(demo, 'hex').toString('base64');
  }

  // 已经是 base64(data URI 或裸 base64)
  return demo.replace(/^data:[^,]+,/, '');
}
