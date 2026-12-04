'use client';

import { NEU, neuCircleSm, neuInset, neuRaised } from '@/lib/neu';
import { IconClose } from '@/components/icons';

type Props = {
  open: boolean;
  profile: string | null;
  loading: boolean;
  onClose: () => void;
  onClear: () => void;
};

// 记忆面板(底部 actionsheet)
export function MemorySheet({ open, profile, loading, onClose, onClear }: Props) {
  if (!open) return null;

  return (
    <div className="sheet-overlay" onClick={onClose}>
      <div className="sheet-panel" style={{ ...neuRaised }} onClick={(e) => e.stopPropagation()}>
        <div style={{ padding: '18px 20px 14px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexShrink: 0 }}>
          <span style={{ fontSize: 17, fontWeight: 600 }}>记忆</span>
          <button
            onClick={onClose}
            style={{ border: 'none', cursor: 'pointer', color: NEU.textSub, width: 30, height: 30, ...neuCircleSm }}
          >
            <IconClose size={14} />
          </button>
        </div>

        <div className="panel-body" style={{ padding: '0 20px' }}>
          <label style={{ fontSize: 13, color: NEU.textSub, display: 'block', marginBottom: 8 }}>小暖记住的你</label>
          <div
            style={{
              padding: '14px 16px',
              borderRadius: 14,
              minHeight: 120,
              whiteSpace: 'pre-wrap',
              fontSize: 14,
              lineHeight: 1.7,
              color: NEU.text,
              wordBreak: 'break-word',
              ...neuInset,
            }}
          >
            {loading ? '加载中…' : profile && profile.trim() ? profile : '小暖还没记住关于你的任何事。'}
          </div>
        </div>

        <div style={{ padding: '12px 20px calc(20px + env(safe-area-inset-bottom))', flexShrink: 0 }}>
          <button
            type="button"
            onClick={onClear}
            style={{
              width: '100%',
              padding: '12px',
              borderRadius: 14,
              border: 'none',
              fontSize: 15,
              cursor: 'pointer',
              fontWeight: 600,
              background: NEU.error,
              color: '#fff',
              boxShadow:
                '5px 5px 12px rgba(163, 177, 198, 0.6), -5px -5px 12px rgba(255, 255, 255, 0.85)',
            }}
          >
            清除全部记忆
          </button>
        </div>
      </div>
    </div>
  );
}
