// 新拟态(Neumorphism)设计 tokens —— 值统一在 globals.css 的 :root 变量里
export const NEU = {
  bg: 'var(--neu-bg)',              // 背景浅暖灰
  light: 'var(--neu-light)',        // 亮阴影
  dark: 'var(--neu-dark)',          // 暗阴影(暖调)
  text: 'var(--neu-text)',          // 主文字(暖深灰)
  textSub: 'var(--neu-text-sub)',   // 次要文字
  accent: 'var(--neu-accent)',      // 暖色点缀(珊瑚)
  accentDeep: 'var(--neu-accent-deep)', // 深一点的珊瑚(按压/选中)
  accentSoft: 'var(--neu-accent-soft)', // 浅珊瑚(高亮/用户气泡底)
  coral: 'var(--neu-coral)',        // 珊瑚橙(关闭陪伴)
  coralDeep: 'var(--neu-coral-deep)', // 深珊瑚橙
  error: 'var(--neu-error)',        // 错误/录音红
} as const;

// 凸起(卡片)
export const neuRaised = { background: NEU.bg, boxShadow: `9px 9px 18px ${NEU.dark}, -9px -9px 18px ${NEU.light}` };
// 凸起(气泡/小卡片)
export const neuRaisedSm = { background: NEU.bg, boxShadow: `4px 4px 10px ${NEU.dark}, -4px -4px 10px ${NEU.light}` };
// 凹陷(输入框)
export const neuInset = { background: NEU.bg, boxShadow: `inset 5px 5px 10px ${NEU.dark}, inset -5px -5px 10px ${NEU.light}` };
// 凹陷(列表项/选项)
export const neuInsetSm = { background: NEU.bg, boxShadow: `inset 3px 3px 6px ${NEU.dark}, inset -3px -3px 6px ${NEU.light}` };
// 凸起圆钮(大)
export const neuCircle = { background: NEU.bg, boxShadow: `6px 6px 12px ${NEU.dark}, -6px -6px 12px ${NEU.light}`, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center' };
// 凸起圆钮(小,顶栏图标)
export const neuCircleSm = { background: NEU.bg, boxShadow: `3px 3px 7px ${NEU.dark}, -3px -3px 7px ${NEU.light}`, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center' };
// 主按钮(珊瑚凸起)
export const neuAccentButton = { background: NEU.accent, color: '#fff', boxShadow: `5px 5px 12px ${NEU.dark}, -5px -5px 12px ${NEU.light}` };
// 珊瑚橙按钮(关闭陪伴)
export const neuCoralButton = { background: NEU.coral, color: '#fff', boxShadow: `5px 5px 12px ${NEU.dark}, -5px -5px 12px ${NEU.light}` };
// 用户气泡(珊瑚凸起)
export const neuAccentBubble = { background: NEU.accent, color: '#fff', boxShadow: `4px 4px 10px ${NEU.dark}, -4px -4px 10px ${NEU.light}` };
// 录音中(红色凹陷)
export const neuRecording = { background: NEU.error, color: '#fff', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: `inset 4px 4px 8px rgba(0,0,0,0.25), inset -4px -4px 8px ${NEU.light}` };
