'use client';

import { useSyncExternalStore } from 'react';
import { getServerToasts, getToasts, subscribeToasts } from '@/lib/toast';
import { NEU, neuRaisedSm } from '@/lib/neu';

// 全局 toast 容器:挂在根布局,订阅 lib/toast 的模块级 store
export function Toaster() {
  const items = useSyncExternalStore(subscribeToasts, getToasts, getServerToasts);
  if (items.length === 0) return null;

  return (
    <div
      style={{
        position: 'fixed',
        top: 'calc(16px + env(safe-area-inset-top))',
        left: 0,
        right: 0,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 8,
        zIndex: 1000,
        pointerEvents: 'none',
        padding: '0 16px',
      }}
    >
      {items.map((t) => (
        <div
          key={t.id}
          className="toast-item"
          role="status"
          style={{
            maxWidth: 360,
            padding: '10px 18px',
            borderRadius: 999,
            fontSize: 14,
            color: NEU.text,
            textAlign: 'center',
            wordBreak: 'break-word',
            ...neuRaisedSm,
          }}
        >
          {t.message}
        </div>
      ))}
    </div>
  );
}
