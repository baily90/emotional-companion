'use client';

import { NEU, neuCircle, neuCircleSm } from '@/lib/neu';
import { IconLogout, IconMenu, IconSettings, IconSoundOff, IconSoundOn } from '@/components/icons';

type Props = {
  nickname: string;
  voiceOn: boolean;
  onMenu: () => void;
  onSettings: () => void;
  onLogout: () => void;
  onToggleVoice: () => void;
};

export function ChatHeader({ nickname, voiceOn, onMenu, onSettings, onLogout, onToggleVoice }: Props) {
  return (
    <header style={{ padding: 'calc(12px + env(safe-area-inset-top)) 16px 12px', display: 'flex', alignItems: 'center', gap: 10 }}>
      <button
        onClick={onMenu}
        title="会话列表"
        style={{ border: 'none', cursor: 'pointer', padding: 0, width: 40, height: 40, color: NEU.text, ...neuCircle }}
      >
        <IconMenu size={20} />
      </button>

      <div
        style={{
          width: 42,
          height: 42,
          borderRadius: '50%',
          background: NEU.accentSoft,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: 22,
        }}
      >
        🌸
      </div>

      <div style={{ flex: 1 }}>
        <h1 style={{ margin: 0, fontSize: 17, color: NEU.text }}>{nickname || '小暖'}</h1>
        <div style={{ fontSize: 12, color: NEU.textSub }}>温柔的情感陪伴</div>
      </div>

      <button
        onClick={onSettings}
        title="设置"
        style={{ border: 'none', cursor: 'pointer', padding: 0, width: 34, height: 34, color: NEU.text, ...neuCircleSm }}
      >
        <IconSettings size={16} />
      </button>
      <button
        onClick={onLogout}
        title="退出登录"
        style={{ border: 'none', cursor: 'pointer', padding: 0, width: 34, height: 34, opacity: 0.7, color: NEU.text, ...neuCircleSm }}
      >
        <IconLogout size={15} />
      </button>
      <button
        onClick={onToggleVoice}
        title={voiceOn ? '关闭语音播报' : '开启语音播报'}
        style={{ border: 'none', cursor: 'pointer', padding: 0, width: 34, height: 34, color: NEU.text, ...neuCircleSm }}
      >
        {voiceOn ? <IconSoundOn size={15} /> : <IconSoundOff size={15} />}
      </button>
    </header>
  );
}
