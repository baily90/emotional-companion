'use client';

import { useEffect, useRef, useState } from 'react';
import type { Settings } from '@/lib/chat-types';
import { NEU, neuAccentButton, neuCircleSm, neuInset, neuInsetSm } from '@/lib/neu';
import { VOICE_GROUPS, TONE_OPTIONS } from '@/lib/voices';
import { authHeaders } from '@/lib/storage';
import { IconClose, IconPlay, IconStop } from '@/components/icons';

type Props = {
  open: boolean;
  settings: Settings;
  onChange: (next: Settings) => void;
  onClose: () => void;
  onOpenMemory: () => void;
};

// 设置面板(右侧抽屉):昵称 / 性格 / 音色试听 / 记忆入口
export function SettingsDrawer({ open, settings, onChange, onClose, onOpenMemory }: Props) {
  const [activeVoiceGroup, setActiveVoiceGroup] = useState('female');
  const [previewingId, setPreviewingId] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const previewSeqRef = useRef(0);

  // 试听音色:调用预览接口,播放固定样本句(用序号取消过期请求,保证只播最后一次)
  async function previewVoice(voiceId: string) {
    const cur = previewAudioRef.current;
    if (cur) {
      cur.onended = null;
      cur.pause();
      previewAudioRef.current = null;
    }
    if (previewingId === voiceId && !previewLoading) {
      setPreviewingId(null);
      return;
    }

    const seq = ++previewSeqRef.current;
    setPreviewingId(voiceId);
    setPreviewLoading(true);
    try {
      const res = await fetch('/api/voice/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ voiceId }),
      });
      const data = await res.json();
      if (!data.audio) throw new Error(data.error || '预览失败');
      if (seq !== previewSeqRef.current) return; // 已有更新的预览请求,丢弃本次

      const audio = new Audio('data:audio/mp3;base64,' + data.audio);
      previewAudioRef.current = audio;
      audio.onended = () => {
        if (seq === previewSeqRef.current) setPreviewingId(null);
      };
      await audio.play();
      if (seq === previewSeqRef.current) setPreviewLoading(false);
    } catch {
      if (seq === previewSeqRef.current) {
        setPreviewLoading(false);
        setPreviewingId(null);
      }
    }
  }

  // 关闭设置弹窗时停止试听
  useEffect(() => {
    if (open) return;
    previewSeqRef.current++;
    const cur = previewAudioRef.current;
    if (cur) {
      cur.onended = null;
      cur.pause();
      previewAudioRef.current = null;
    }
    setPreviewingId(null);
    setPreviewLoading(false);
  }, [open]);

  if (!open) return null;

  const chip = (selected: boolean) =>
    selected
      ? { background: NEU.accentSoft, color: NEU.accentDeep, boxShadow: neuInsetSm.boxShadow }
      : { background: 'transparent', color: NEU.textSub };

  return (
    <div className="drawer-overlay" onClick={onClose}>
      <div className="drawer-panel" style={{ background: NEU.bg }} onClick={(e) => e.stopPropagation()}>
        {/* 头部 */}
        <div style={{ padding: '16px 16px 12px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexShrink: 0 }}>
          <span style={{ fontSize: 16, fontWeight: 600 }}>设置</span>
          <button
            onClick={onClose}
            style={{ border: 'none', cursor: 'pointer', color: NEU.textSub, width: 30, height: 30, ...neuCircleSm }}
          >
            <IconClose size={14} />
          </button>
        </div>

        {/* 滚动主体 */}
        <div className="panel-body" style={{ padding: '0 20px' }}>
          {/* 智能体昵称 */}
          <div style={{ marginBottom: 16 }}>
            <label style={{ fontSize: 13, color: NEU.textSub, display: 'block', marginBottom: 8 }}>智能体昵称</label>
            <input
              value={settings.nickname}
              onChange={(e) => onChange({ ...settings, nickname: e.target.value })}
              placeholder="给 TA 起个名字"
              style={{
                width: '100%',
                padding: '12px 14px',
                borderRadius: 14,
                border: 'none',
                fontSize: 15,
                outline: 'none',
                boxSizing: 'border-box',
                color: NEU.text,
                ...neuInset,
              }}
            />
          </div>

          {/* 性格微调 */}
          <div style={{ marginBottom: 16 }}>
            <label style={{ fontSize: 13, color: NEU.textSub, display: 'block', marginBottom: 8 }}>性格</label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <button
                type="button"
                onClick={() => onChange({ ...settings, tone: 'auto' })}
                style={{ padding: '8px 14px', borderRadius: 20, border: 'none', fontSize: 13, cursor: 'pointer', ...chip(settings.tone === 'auto') }}
              >
                跟随音色
              </button>
              {TONE_OPTIONS.map((t) => (
                <button
                  type="button"
                  key={t.id}
                  onClick={() => onChange({ ...settings, tone: t.id })}
                  style={{ padding: '8px 14px', borderRadius: 20, border: 'none', fontSize: 13, cursor: 'pointer', ...chip(settings.tone === t.id) }}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          {/* 声音(横向 tab 分组 + 试听) */}
          <div style={{ marginBottom: 8 }}>
            <label style={{ fontSize: 13, color: NEU.textSub, display: 'block', marginBottom: 8 }}>声音</label>
            <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
              {VOICE_GROUPS.map((group) => (
                <button
                  type="button"
                  key={group.id}
                  onClick={() => setActiveVoiceGroup(group.id)}
                  style={{ flex: 1, padding: '10px 0', borderRadius: 12, border: 'none', fontSize: 14, cursor: 'pointer', fontWeight: 600, ...chip(activeVoiceGroup === group.id) }}
                >
                  {group.label}
                </button>
              ))}
            </div>

            {VOICE_GROUPS.filter((g) => g.id === activeVoiceGroup).map((group) => (
              <div key={group.id}>
                {group.voices.map((v) => {
                  const selected = settings.voiceId === v.id;
                  const previewing = previewingId === v.id;
                  return (
                    <div
                      key={v.id}
                      onClick={() => onChange({ ...settings, voiceId: v.id })}
                      style={{
                        margin: '0 2px 4px',
                        padding: '10px 12px',
                        borderRadius: 12,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                        ...(selected ? { background: NEU.accentSoft, boxShadow: neuInsetSm.boxShadow } : {}),
                      }}
                    >
                      <span style={{ flex: 1, fontSize: 14, color: selected ? NEU.accentDeep : NEU.text }}>{v.name}</span>
                      {selected && <span style={{ fontSize: 14, color: NEU.accent }}>✓</span>}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void previewVoice(v.id);
                        }}
                        title={previewing ? '停止' : '试听'}
                        style={{
                          border: 'none',
                          cursor: 'pointer',
                          padding: 0,
                          width: 26,
                          height: 26,
                          color: previewing ? NEU.accent : NEU.textSub,
                          ...neuCircleSm,
                        }}
                      >
                        {previewing ? <IconStop size={11} /> : <IconPlay size={12} />}
                      </button>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>

          {/* 记忆入口 */}
          <button
            type="button"
            onClick={onOpenMemory}
            style={{
              width: '100%',
              padding: '12px 14px',
              borderRadius: 12,
              border: 'none',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              background: 'transparent',
              color: NEU.text,
              fontSize: 14,
              fontWeight: 600,
            }}
          >
            <span>记忆</span>
            <span style={{ color: NEU.textSub, fontSize: 13 }}>小暖记住的你 ›</span>
          </button>
        </div>

        {/* 底部 */}
        <div style={{ padding: '12px 20px calc(20px + env(safe-area-inset-bottom))', flexShrink: 0 }}>
          <button
            onClick={onClose}
            style={{ width: '100%', padding: '12px', borderRadius: 14, border: 'none', fontSize: 15, cursor: 'pointer', fontWeight: 600, ...neuAccentButton }}
          >
            完成
          </button>
        </div>
      </div>
    </div>
  );
}
