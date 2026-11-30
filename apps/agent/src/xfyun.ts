import crypto from 'crypto';

// 讯飞 iat 鉴权 URL
export function buildAuthUrl(): string {
  const host = 'iat-api.xfyun.cn';
  const path = '/v2/iat';
  const date = new Date().toUTCString();
  const apiKey = process.env.XFYUN_API_KEY!;
  const apiSecret = process.env.XFYUN_API_SECRET!;
  const signatureOrigin = `host: ${host}\ndate: ${date}\nGET ${path} HTTP/1.1`;
  const signature = crypto.createHmac('sha256', apiSecret).update(signatureOrigin).digest('base64');
  const authorizationOrigin = `api_key="${apiKey}", algorithm="hmac-sha256", headers="host date request-line", signature="${signature}"`;
  const authorization = Buffer.from(authorizationOrigin).toString('base64');
  return `wss://${host}${path}?authorization=${encodeURIComponent(authorization)}&date=${encodeURIComponent(date)}&host=${host}`;
}

// 封装一帧音频数据
export function createFrame(appId: string, status: number, audio: string): string {
  return JSON.stringify({
    common: { app_id: appId },
    business: { language: 'zh_cn', domain: 'iat', accent: 'mandarin', dwa: 'wpgs' },
    data: { status, format: 'audio/L16;rate=16000', encoding: 'raw', audio },
  });
}

// 解析讯飞返回结果,返回 { text, pgs, rg, sn, status }
// rg:动态修正的替换范围(替换第 rg[0]~rg[1] 次返回的结果);sn:结果序号
export function parseResult(msg: any): { text: string; pgs?: string; rg?: number[]; sn?: number; status?: number } {
  const r = msg.data?.result ?? {};
  const wsArr = r.ws ?? [];
  let text = '';
  for (const w of wsArr) for (const cw of w.cw ?? []) text += cw.w ?? '';
  return { text, pgs: r.pgs, rg: r.rg, sn: r.sn, status: msg.data?.status };
}
