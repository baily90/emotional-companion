// MiniMax TTS:文字 → 音频 Buffer
export async function synthesize(text: string, voiceId: string = 'female-shaonv'): Promise<Buffer> {
  const groupId = process.env.MINIMAX_GROUP_ID;
  const apiKey = process.env.MINIMAX_API_KEY;
  const base = (process.env.MINIMAX_API_BASE || 'https://api.minimax.cn').replace(/\/+$/, '');
  const model = process.env.MINIMAX_TTS_MODEL || 'speech-2.8-turbo';
  const url = `${base}/v1/t2a_v2?GroupId=${groupId}`;

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model,
      text,
      stream: false,
      // speed/vol/pitch 用整数:部分 MiniMax 区域端点传浮点会返回 2013 invalid params
      voice_setting: { voice_id: voiceId, speed: 1, vol: 1, pitch: 0 },
      // 语音场景 24kHz 足够,体积/合成耗时都比 32kHz 低
      audio_setting: { sample_rate: 24000, format: 'mp3' },
    }),
  });

  const data = await res.json();
  if (data.base_resp && data.base_resp.status_code !== 0) {
    throw new Error(`MiniMax TTS 错误(${data.base_resp.status_code}): ${data.base_resp.status_msg}`);
  }
  const hex = data.data?.audio;
  if (!hex) throw new Error('MiniMax TTS: 无音频返回');
  return Buffer.from(hex, 'hex');  // hex → 音频 Buffer
}
