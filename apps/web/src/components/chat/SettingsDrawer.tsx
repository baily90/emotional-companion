'use client';

import { useEffect, useRef, useState } from 'react';
import type { Settings } from '@/lib/chat-types';
import { NEU, neuAccentButton, neuCircleSm, neuInset, neuInsetSm } from '@/lib/neu';
import { DEFAULT_VOICE_ID, isSystemVoiceId, TONE_OPTIONS, VOICE_GROUPS } from '@/lib/voices';
import { apiFetch } from '@/lib/api';
import { toast } from '@/lib/toast';
import { useClonedVoices, type ClonedVoice } from '@/hooks/useClonedVoices';
import { CloneVoiceSheet } from '@/components/chat/CloneVoiceSheet';
import { IconClose, IconMic, IconPlay, IconStop, IconTrash } from '@/components/icons';

type Props = {
  open: boolean;
  settings: Settings;
  onChange: (next: Settings) => void;
  onClose: () => void;
  onOpenMemory: () => void;
  // 录音前停掉陪伴模式的麦克风,避免两个 getUserMedia 流冲突
  onBeforeRecord?: () => void;
};

// 设置面板(右侧抽屉):昵称 / 性格 / 音色试听 / 记忆入口
export function SettingsDrawer({ open, settings, onChange, onClose, onOpenMemory, onBeforeRecord }: Props) {
  const [activeVoiceGroup, setActiveVoiceGroup] = useState('female');
  const [previewingId, setPreviewingId] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [cloneOpen, setCloneOpen] = useState(false);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const previewSeqRef = useRef(0);
  const clones = useClonedVoices(open);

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
      const res = await apiFetch('/api/voice/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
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

  // 删除克隆音色
  async function deleteCloned(v: ClonedVoice) {
    if (!window.confirm(`删除「${v.name}」？删除后无法恢复。`)) return;
    try {
      await clones.remove(v.id);
      if (previewingId === v.id) {
        previewSeqRef.current++;
        previewAudioRef.current?.pause();
        previewAudioRef.current = null;
        setPreviewingId(null);
      }
      if (settings.voiceId === v.id) onChange({ ...settings, voiceId: DEFAULT_VOICE_ID });
      toast('已删除音色');
    } catch (e: any) {
      toast(e?.message || '删除失败');
    }
  }

  // 克隆完成:先本地插入(刷新失败也不影响),再与服务端对齐,然后切到新音色
  async function handleCloned(voice: ClonedVoice) {
    clones.add(voice);
    await clones.refresh();
    onChange({ ...settings, voiceId: voice.id });
    toast(`已切换到「${voice.name}」`);
  }

  function openClone() {
    onBeforeRecord?.();
    setCloneOpen(true);
  }

  // 在其他设备删除后,当前选中的克隆音色可能已不存在 → 回退默认音色
  useEffect(() => {
    if (!open || !clones.loaded) return;
    if (!isSystemVoiceId(settings.voiceId) && !clones.voices.some((v) => v.id === settings.voiceId)) {
      onChange({ ...settings, voiceId: DEFAULT_VOICE_ID });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, clones.loaded, clones.voices, settings.voiceId]);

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

  const clonedAtLimit = clones.voices.length >= clones.limit;

  return (
    <>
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
            <div style={{ display: 'flex', gap: 6, marginBottom: 10 }}>
              {[...VOICE_GROUPS.map((g) => ({ id: g.id, label: g.label })), { id: 'cloned', label: '我的' }].map((group) => (
                <button
                  type="button"
                  key={group.id}
                  onClick={() => setActiveVoiceGroup(group.id)}
                  style={{ flex: 1, padding: '10px 0', borderRadius: 12, border: 'none', fontSize: 13, cursor: 'pointer', fontWeight: 600, ...chip(activeVoiceGroup === group.id) }}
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

            {activeVoiceGroup === 'cloned' && (
              <div>
                {/* 克隆入口 */}
                <button
                  type="button"
                  onClick={openClone}
                  disabled={clonedAtLimit}
                  style={{
                    width: 'calc(100% - 4px)',
                    margin: '2px 2px 6px',
                    padding: '12px',
                    borderRadius: 14,
                    border: 'none',
                    cursor: clonedAtLimit ? 'not-allowed' : 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    textAlign: 'left',
                    background: clonedAtLimit ? 'transparent' : NEU.accentSoft,
                    color: clonedAtLimit ? NEU.textSub : NEU.accentDeep,
                    boxShadow: neuInsetSm.boxShadow,
                  }}
                >
                  <span
                    style={{
                      width: 34,
                      height: 34,
                      borderRadius: '50%',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                      background: clonedAtLimit ? 'transparent' : 'rgba(255,255,255,0.5)',
                      color: clonedAtLimit ? NEU.textSub : NEU.accentDeep,
                    }}
                  >
                    <IconMic size={16} />
                  </span>
                  <span style={{ flex: 1 }}>
                    <span style={{ display: 'block', fontSize: 14, fontWeight: 600 }}>克隆我的声音</span>
                    <span style={{ display: 'block', fontSize: 11, color: clonedAtLimit ? NEU.textSub : NEU.accentDeep, opacity: 0.8, marginTop: 2 }}>
                      {clonedAtLimit ? '已达上限，请先删除不用的音色' : '录 10~45 秒，生成专属音色'}
                    </span>
                  </span>
                  {!clonedAtLimit && <span style={{ fontSize: 12, fontWeight: 600 }}>开始</span>}
                </button>

                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', margin: '0 4px 6px', fontSize: 11, color: NEU.textSub }}>
                  <span>{clones.loading && !clones.loaded ? '加载中…' : `已用 ${clones.voices.length}/${clones.limit}`}</span>
                  <span>仅自己可见</span>
                </div>

                {clones.voices.map((v) => {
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
                        gap: 6,
                        ...(selected ? { background: NEU.accentSoft, boxShadow: neuInsetSm.boxShadow } : {}),
                      }}
                    >
                      <span style={{ flex: 1, minWidth: 0 }}>
                        <span
                          style={{
                            display: 'block',
                            fontSize: 14,
                            color: selected ? NEU.accentDeep : NEU.text,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {v.name}
                        </span>
                        <span style={{ display: 'block', fontSize: 10, color: NEU.textSub, marginTop: 1 }}>
                          {v.activatedAt ? '已激活' : '首次使用时激活'}
                        </span>
                      </span>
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
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void deleteCloned(v);
                        }}
                        title="删除"
                        style={{
                          border: 'none',
                          cursor: 'pointer',
                          padding: 0,
                          width: 26,
                          height: 26,
                          color: NEU.textSub,
                          ...neuCircleSm,
                        }}
                      >
                        <IconTrash size={12} />
                      </button>
                    </div>
                  );
                })}

                {clones.loaded && !clones.loading && clones.voices.length === 0 && (
                  <div style={{ padding: '14px 8px', textAlign: 'center', fontSize: 12, color: NEU.textSub }}>
                    还没有克隆音色，点上面「克隆我的声音」试试
                  </div>
                )}
              </div>
            )}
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

    <CloneVoiceSheet
      open={cloneOpen}
      used={clones.voices.length}
      limit={clones.limit}
      onClose={() => setCloneOpen(false)}
      onCreated={handleCloned}
    />
    </>
  );
}
