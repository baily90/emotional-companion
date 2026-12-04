'use client';

import type { RefObject } from 'react';
import { MODE_HINT, type Mode, type Msg } from '@/lib/chat-types';
import { NEU, neuAccentBubble, neuInsetSm, neuRaisedSm } from '@/lib/neu';
import { AvatarUser } from '@/components/icons';

type Props = {
  messages: Msg[];
  liveTranscript: string;
  streamingReply: string;
  mode: Mode;
  bottomRef: RefObject<HTMLDivElement>;
};

export function MessageList({ messages, liveTranscript, streamingReply, mode, bottomRef }: Props) {
  return (
    <div style={{ flex: 1, overflowY: 'auto', padding: '16px 16px 8px' }}>
      {messages.map((m, i) => (
        <div
          key={i}
          style={{
            marginBottom: 14,
            display: 'flex',
            gap: 8,
            alignItems: 'flex-end',
            flexDirection: m.role === 'user' ? 'row-reverse' : 'row',
          }}
        >
          <div
            style={{
              width: 34,
              height: 34,
              borderRadius: '50%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: 16,
              flexShrink: 0,
              ...(m.role === 'user' ? { background: NEU.accent, color: '#fff' } : { background: NEU.accentSoft }),
            }}
          >
            {m.role === 'user' ? <AvatarUser size={22} /> : '🌸'}
          </div>
          <div
            style={{
              maxWidth: '78%',
              padding: '11px 15px',
              borderRadius: 16,
              whiteSpace: 'pre-wrap',
              lineHeight: 1.6,
              ...(m.role === 'user' ? neuAccentBubble : neuRaisedSm),
            }}
          >
            {m.content}
          </div>
        </div>
      ))}

      {liveTranscript && (
        <div style={{ marginBottom: 14, display: 'flex', gap: 8, alignItems: 'flex-end', flexDirection: 'row-reverse' }}>
          <div
            style={{
              width: 34,
              height: 34,
              borderRadius: '50%',
              background: NEU.accent,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <AvatarUser size={22} />
          </div>
          <div
            style={{
              maxWidth: '78%',
              padding: '11px 15px',
              borderRadius: 16,
              background: NEU.accentSoft,
              color: NEU.accentDeep,
              whiteSpace: 'pre-wrap',
              lineHeight: 1.6,
              boxShadow: neuInsetSm.boxShadow,
            }}
          >
            {liveTranscript}▌
          </div>
        </div>
      )}

      {streamingReply && (
        <div style={{ marginBottom: 14, display: 'flex', gap: 8, alignItems: 'flex-end' }}>
          <div
            style={{
              width: 34,
              height: 34,
              borderRadius: '50%',
              background: NEU.accentSoft,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: 16,
              flexShrink: 0,
            }}
          >
            🌸
          </div>
          <div
            style={{
              maxWidth: '78%',
              padding: '11px 15px',
              borderRadius: 16,
              whiteSpace: 'pre-wrap',
              lineHeight: 1.6,
              color: NEU.text,
              ...neuRaisedSm,
            }}
          >
            {streamingReply}
          </div>
        </div>
      )}

      {MODE_HINT[mode] && (
        <div
          style={{
            color: mode === 'speaking' ? NEU.error : NEU.textSub,
            fontSize: 13,
            padding: '2px 0 6px',
            textAlign: 'center',
          }}
        >
          {MODE_HINT[mode]}
        </div>
      )}

      <div ref={bottomRef} />
    </div>
  );
}
