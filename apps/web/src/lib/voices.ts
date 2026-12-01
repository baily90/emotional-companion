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
