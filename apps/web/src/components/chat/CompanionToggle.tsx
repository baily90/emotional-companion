'use client';

import type { Mode } from '@/lib/chat-types';
import { neuAccentButton, neuCoralButton } from '@/lib/neu';
import { IconMic, IconStop } from '@/components/icons';

type Props = {
  mode: Mode;
  onToggle: () => void;
};

// 底部唯一的陪伴开关:开启(蓝色)/ 关闭(珊瑚橙)
export function CompanionToggle({ mode, onToggle }: Props) {
  const on = mode !== 'idle';

  return (
    <div style={{ padding: '14px 16px calc(14px + env(safe-area-inset-bottom))' }}>
      <button
        type="button"
        onClick={onToggle}
        aria-pressed={on}
        style={{
          width: '100%',
          height: 50,
          borderRadius: 25,
          border: 'none',
          fontSize: 16,
          fontWeight: 700,
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 8,
          ...(on ? neuCoralButton : neuAccentButton),
        }}
      >
        {on ? <IconStop size={18} /> : <IconMic size={18} />}
        {on ? '关闭陪伴' : '开启陪伴'}
      </button>
    </div>
  );
}
