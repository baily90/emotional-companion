'use client';

import type { Session } from '@/lib/chat-types';
import { NEU, neuAccentButton, neuCircleSm, neuInsetSm } from '@/lib/neu';
import { IconClose, IconPlus, IconTrash } from '@/components/icons';

type Props = {
  open: boolean;
  sessions: Session[];
  currentThreadId: string;
  onClose: () => void;
  onNew: () => void;
  onSwitch: (id: string) => void;
  onDelete: (id: string) => void;
};

// 会话列表 sidebar(覆盖式 + 遮罩)
export function SessionSidebar({
  open,
  sessions,
  currentThreadId,
  onClose,
  onNew,
  onSwitch,
  onDelete,
}: Props) {
  if (!open) return null;

  return (
    <>
      <div
        style={{ position: 'fixed', inset: 0, background: 'rgba(60,70,85,0.35)', zIndex: 90 }}
        onClick={onClose}
      />
      <aside
        style={{
          position: 'fixed',
          left: 0,
          top: 0,
          bottom: 0,
          width: 280,
          display: 'flex',
          flexDirection: 'column',
          zIndex: 91,
          padding: 16,
          borderRadius: '0 22px 22px 0',
          background: NEU.bg,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '4px 6px 14px' }}>
          <span style={{ fontSize: 16, fontWeight: 600 }}>会话列表</span>
          <button
            onClick={onClose}
            style={{ border: 'none', cursor: 'pointer', color: NEU.textSub, width: 30, height: 30, ...neuCircleSm }}
          >
            <IconClose size={14} />
          </button>
        </div>

        <button
          onClick={onNew}
          style={{
            marginBottom: 14,
            padding: '12px',
            borderRadius: 14,
            border: 'none',
            fontSize: 14,
            cursor: 'pointer',
            fontWeight: 600,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 6,
            ...neuAccentButton,
          }}
        >
          <IconPlus size={16} />
          新建对话
        </button>

        <div style={{ flex: 1, overflowY: 'auto', padding: '2px 4px' }}>
          {sessions.map((s) => (
            <div
              key={s.id}
              onClick={() => onSwitch(s.id)}
              style={{
                padding: '11px 12px',
                borderRadius: 12,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 6,
                marginBottom: 8,
                ...(s.id === currentThreadId
                  ? { background: NEU.accentSoft, color: NEU.accentDeep, boxShadow: neuInsetSm.boxShadow }
                  : { color: NEU.text }),
              }}
            >
              <span style={{ fontSize: 14, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {s.title}
              </span>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onDelete(s.id);
                }}
                title="删除会话"
                style={{
                  border: 'none',
                  background: 'none',
                  cursor: 'pointer',
                  opacity: 0.5,
                  flexShrink: 0,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <IconTrash size={15} />
              </button>
            </div>
          ))}
        </div>
      </aside>
    </>
  );
}
