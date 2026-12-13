// 音色(TTS voice)与语气(tone)配置
export type Tone = 'gentle' | 'playful' | 'tsundere';

export interface VoiceOption { id: string; name: string; tone: Tone; }
export interface VoiceGroup { id: string; label: string; voices: VoiceOption[]; }

// 音色分组(女声/男声/童声),每个音色默认配一个最搭的语气
export const VOICE_GROUPS: VoiceGroup[] = [
  {
    id: 'female', label: '女声', voices: [
      { id: 'female-shaonv', name: '少女音色', tone: 'gentle' },
      { id: 'female-yujie', name: '御姐音色', tone: 'gentle' },
      { id: 'female-chengshu', name: '成熟女性音色', tone: 'gentle' },
      { id: 'female-tianmei', name: '甜美女性音色', tone: 'playful' },
    ],
  },
  {
    id: 'male', label: '男声', voices: [
      { id: 'male-qn-qingse', name: '青涩青年音色', tone: 'gentle' },
      { id: 'male-qn-jingying', name: '精英青年音色', tone: 'gentle' },
      { id: 'male-qn-badao', name: '霸道青年音色', tone: 'tsundere' },
      { id: 'male-qn-daxuesheng', name: '青年大学生音色', tone: 'playful' },
    ],
  },
  {
    id: 'child', label: '童声', voices: [
      { id: 'clever_boy', name: '聪明男童', tone: 'playful' },
      { id: 'cute_boy', name: '可爱男童', tone: 'playful' },
      { id: 'lovely_girl', name: '萌萌女童', tone: 'playful' },
    ],
  },
];

// 试听固定样本句(所有音色念同一句,方便横向对比)
export const PREVIEW_TEXT = '你好呀，我是小暖，很高兴认识你。';
export const DEFAULT_VOICE_ID = 'female-shaonv';

// 系统音色 id 集合(克隆音色不在其中)
export const SYSTEM_VOICE_IDS = new Set(VOICE_GROUPS.flatMap((g) => g.voices.map((v) => v.id)));
export function isSystemVoiceId(id: string): boolean {
  return SYSTEM_VOICE_IDS.has(id);
}

// 音色复刻:朗读文本(约 25~35 秒,覆盖常见音素)
export const CLONE_SCRIPTS = [
  '你好呀，我是小暖，很高兴认识你。今天天气真不错，阳光透过窗户洒在桌子上，暖洋洋的。我想和你聊聊天，听听你今天遇到了什么有趣的事情，或者有什么小小的烦恼。开心的时候我们一起笑，难过的时候我也会一直陪着你。慢慢说，不着急，我在这里。',
  '嗨，你好，我是小暖。现在正是傍晚，窗外的天空慢慢暗了下来，楼下的路灯一盏一盏亮起。这样的时刻最适合聊聊天了。你今天过得怎么样呢？有没有什么想和我分享的？不管是开心的事，还是有点难过的事，都可以慢慢说给我听。',
];

// 复刻接口生成试听音频用的文本(不计入音色费用,只按字符计 TTS 费用)
export const CLONE_DEMO_TEXT = '你好呀，我是小暖，很高兴认识你。今天过得怎么样？';

// 根据音色取默认语气
export function getVoiceTone(voiceId: string): Tone {
  for (const g of VOICE_GROUPS) for (const v of g.voices) if (v.id === voiceId) return v.tone;
  return 'gentle';
}

// 语气选项(性格微调用)
export const TONE_OPTIONS: { id: Tone; label: string }[] = [
  { id: 'gentle', label: '温柔治愈' },
  { id: 'playful', label: '俏皮毒舌' },
  { id: 'tsundere', label: '高冷傲娇' },
];
