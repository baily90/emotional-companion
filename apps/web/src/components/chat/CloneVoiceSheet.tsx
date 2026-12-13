'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { NEU, neuAccentButton, neuCircle, neuCircleSm, neuInset, neuInsetSm, neuRaised, neuRecording } from '@/lib/neu';
import { apiFetch } from '@/lib/api';
import { toast } from '@/lib/toast';
import { CLONE_SCRIPTS } from '@/lib/voices';
import { MAX_RECORD_SECONDS, MIN_RECORD_SECONDS, useVoiceRecorder } from '@/hooks/useVoiceRecorder';
import type { ClonedVoice } from '@/hooks/useClonedVoices';
import { IconClose, IconMic, IconPlay, IconStop, IconTrash } from '@/components/icons';

type Props = {
  open: boolean;
  used: number;
  limit: number;
  onClose: () => void;
  onCreated: (voice: ClonedVoice) => void | Promise<void>;
};

type Step = 'prepare' | 'record' | 'upload' | 'preview';

function fmt(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `00:${String(s).padStart(2, '0')}`;
}

// 克隆音色向导:准备/授权 → 录音 → 上传复刻 → 试听保存
export function CloneVoiceSheet({ open, used, limit, onClose, onCreated }: Props) {
  const [step, setStep] = useState<Step>('prepare');
  const [consent, setConsent] = useState(false);
  const [name, setName] = useState('我的声音');
  const [scriptIndex, setScriptIndex] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [createdVoice, setCreatedVoice] = useState<ClonedVoice | null>(null);
  const [demoAudio, setDemoAudio] = useState('');
  const [playing, setPlaying] = useState(false);
  const [saving, setSaving] = useState(false);

  const createdRef = useRef<ClonedVoice | null>(null);
  const savedRef = useRef(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  createdRef.current = createdVoice;

  const stopAudio = useCallback(() => {
    const a = audioRef.current;
    if (a) {
      a.onended = null;
      a.pause();
      audioRef.current = null;
    }
    setPlaying(false);
  }, []);

  const discardCreated = useCallback(async () => {
    const voice = createdRef.current;
    if (!voice || savedRef.current) return;
    createdRef.current = null;
    try {
      await apiFetch(`/api/voice/clone?voiceId=${encodeURIComponent(voice.id)}`, { method: 'DELETE' });
    } catch {
      // 清理失败不提示:列表下次刷新仍可手动删除
    }
  }, []);

  const upload = useCallback(
    async (blob: Blob) => {
      setStep('upload');
      setError(null);
      try {
        const form = new FormData();
        form.append('audio', blob, 'voice-sample.wav');
        form.append('name', name.trim() || '我的声音');
        form.append('consent', '1');

        const res = await apiFetch('/api/voice/clone', { method: 'POST', body: form });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || '音色复刻失败');
        if (!data.voice?.id) throw new Error('音色复刻失败：服务端未返回音色');

        const voice = data.voice as ClonedVoice;
        createdRef.current = voice;
        setCreatedVoice(voice);
        setDemoAudio(typeof data.demoAudio === 'string' ? data.demoAudio : '');
        setStep('preview');
      } catch (e: any) {
        setError(e?.message || '音色复刻失败，请重试');
        setStep('prepare');
      }
    },
    [name],
  );

  const recorder = useVoiceRecorder({
    onComplete: (blob) => void upload(blob),
  });

  // 打开时重置;关闭时停止录音/播放,并回收未保存的克隆音色
  useEffect(() => {
    if (!open) {
      recorder.cancel();
      stopAudio();
      void discardCreated();
      return;
    }
    setStep('prepare');
    setConsent(false);
    setName('我的声音');
    setScriptIndex(0);
    setError(null);
    setCreatedVoice(null);
    createdRef.current = null;
    setDemoAudio('');
    setSaving(false);
    savedRef.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    return () => {
      stopAudio();
      recorder.cancel();
      void discardCreated();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function playDemo() {
    if (playing) {
      stopAudio();
      return;
    }
    setError(null);
    setPlaying(true);
    try {
      let base64 = demoAudio;
      if (!base64 && createdVoice) {
        // demo_audio 缺失时,用真实 T2A 试听(同时激活音色)
        const res = await apiFetch('/api/voice/preview', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ voiceId: createdVoice.id }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.audio) throw new Error(data.error || '试听失败');
        base64 = data.audio;
        setDemoAudio(base64);
      }
      if (!base64) throw new Error('没有可播放的试听音频');

      // MiniMax 试听音频一般是 mp3;兼容返回 WAV 的情况(base64 以 RIFF 头 UklGR 开头)
      const mime = base64.startsWith('UklGR') ? 'audio/wav' : 'audio/mpeg';
      const audio = new Audio(`data:${mime};base64,` + base64);
      audioRef.current = audio;
      audio.onended = () => setPlaying(false);
      await audio.play();
    } catch (e: any) {
      stopAudio();
      setError(e?.message || '试听失败');
    }
  }

  async function startRecording() {
    if (!consent) {
      setError('请先确认声音授权');
      return;
    }
    if (used >= limit) {
      setError(`最多只能创建 ${limit} 个克隆音色`);
      return;
    }
    setError(null);
    setStep('record');
    await recorder.start();
  }

  function pickFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!consent) {
      setError('请先确认声音授权');
      return;
    }
    if (used >= limit) {
      setError(`最多只能创建 ${limit} 个克隆音色`);
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      setError('音频文件不能超过 20MB');
      return;
    }
    void upload(file);
  }

  function restart() {
    stopAudio();
    void discardCreated();
    createdRef.current = null;
    setCreatedVoice(null);
    setDemoAudio('');
    setError(null);
    setStep('prepare');
  }

  async function save() {
    if (!createdVoice || saving) return;
    setSaving(true);
    setError(null);

    // 用真实 T2A 试听一次 = 激活音色(MiniMax 7 天不用会删除)。
    // 激活失败也允许保存,列表里再次试听时还能重试。
    try {
      const res = await apiFetch('/api/voice/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ voiceId: createdVoice.id }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || '激活失败');
      }
    } catch (e: any) {
      toast(`音色已保存，但激活失败：${e?.message || '请稍后试听重试'}`, 4000);
    }

    savedRef.current = true;
    try {
      await onCreated(createdVoice);
    } catch {
      toast('音色已保存，但列表刷新失败，请重新打开设置查看');
    } finally {
      setSaving(false);
      onClose();
    }
  }

  function handleClose() {
    if (step === 'upload') return; // 生成中不允许关闭,避免请求悬空
    recorder.cancel();
    stopAudio();
    void discardCreated();
    onClose();
  }

  if (!open) return null;

  const shownError = error || recorder.error;
  const atLimit = used >= limit;

  const primary = (disabled = false) => ({
    ...neuAccentButton,
    width: '100%',
    padding: '13px',
    borderRadius: 14,
    border: 'none',
    fontSize: 15,
    fontWeight: 600,
    cursor: disabled ? 'not-allowed' : 'pointer',
    opacity: disabled ? 0.5 : 1,
  });

  const secondary = {
    ...neuInsetSm,
    flex: 1,
    padding: '12px',
    borderRadius: 14,
    border: 'none',
    fontSize: 14,
    fontWeight: 600,
    color: NEU.textSub,
    cursor: 'pointer',
    background: 'transparent',
  };

  return (
    <div className="sheet-overlay" style={{ zIndex: 150 }} onClick={step === 'upload' ? undefined : handleClose}>
      <div className="sheet-panel" style={{ ...neuRaised, width: 380 }} onClick={(e) => e.stopPropagation()}>
        {/* 头部 */}
        <div style={{ padding: '16px 18px 10px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexShrink: 0 }}>
          <div>
            <div style={{ fontSize: 16, fontWeight: 600 }}>克隆我的声音</div>
            <div style={{ fontSize: 12, color: NEU.textSub, marginTop: 3 }}>
              {step === 'prepare' || step === 'record' ? '第 1 步 · 录制样本' : step === 'upload' ? '第 2 步 · 生成音色' : '第 3 步 · 试听保存'}
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            disabled={step === 'upload'}
            style={{
              border: 'none',
              cursor: step === 'upload' ? 'not-allowed' : 'pointer',
              color: NEU.textSub,
              width: 30,
              height: 30,
              opacity: step === 'upload' ? 0.4 : 1,
              ...neuCircleSm,
            }}
          >
            <IconClose size={14} />
          </button>
        </div>

        <div className="panel-body" style={{ padding: '4px 18px 12px' }}>
          {/* 第 1 步:准备 / 录音 */}
          {(step === 'prepare' || step === 'record') && (
            <>
              {step === 'prepare' && (
                <>
                  <div style={{ fontSize: 13, color: NEU.textSub, lineHeight: 1.7, marginBottom: 12 }}>
                    录一段 <b style={{ color: NEU.text }}>10~45 秒</b> 的语音。安静环境、正常语速、单人朗读，建议离麦克风 15cm 左右。
                  </div>

                  <div style={{ marginBottom: 12 }}>
                    <label style={{ fontSize: 13, color: NEU.textSub, display: 'block', marginBottom: 6 }}>音色名称</label>
                    <input
                      value={name}
                      maxLength={20}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="我的声音"
                      style={{
                        width: '100%',
                        padding: '11px 13px',
                        borderRadius: 12,
                        border: 'none',
                        fontSize: 14,
                        outline: 'none',
                        boxSizing: 'border-box',
                        color: NEU.text,
                        ...neuInset,
                      }}
                    />
                  </div>
                </>
              )}

              {step === 'prepare' ? (
                <>
                  <div style={{ marginBottom: 6, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <label style={{ fontSize: 13, color: NEU.textSub }}>朗读下面这段文字</label>
                    <button
                      type="button"
                      onClick={() => setScriptIndex((i) => (i + 1) % CLONE_SCRIPTS.length)}
                      style={{ border: 'none', background: 'transparent', color: NEU.accent, fontSize: 12, cursor: 'pointer', padding: 0 }}
                    >
                      换一段
                    </button>
                  </div>
                  <div
                    style={{
                      padding: '12px 14px',
                      borderRadius: 14,
                      fontSize: 14,
                      lineHeight: 1.8,
                      color: NEU.text,
                      maxHeight: 132,
                      overflowY: 'auto',
                      marginBottom: 14,
                      ...neuInset,
                    }}
                  >
                    {CLONE_SCRIPTS[scriptIndex]}
                  </div>

                  <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 12, color: NEU.textSub, lineHeight: 1.55, marginBottom: 14, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={consent}
                      onChange={(e) => setConsent(e.target.checked)}
                      style={{ marginTop: 2, accentColor: NEU.accent, flexShrink: 0 }}
                    />
                    <span>我确认这是本人声音，或已获得声音所有者的授权；不会用于冒充他人或违法用途。</span>
                  </label>

                  {atLimit && (
                    <div style={{ fontSize: 12, color: NEU.error, marginBottom: 10 }}>
                      已达到上限（{used}/{limit}），请先删除不用的音色。
                    </div>
                  )}

                  <button type="button" onClick={() => void startRecording()} disabled={atLimit} style={primary(atLimit)}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                      <IconMic size={17} /> 开始录音
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={atLimit}
                    style={{ ...secondary, marginTop: 10, width: '100%', opacity: atLimit ? 0.5 : 1 }}
                  >
                    或上传已有音频（wav / mp3 / m4a）
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="audio/wav,audio/x-wav,audio/mpeg,audio/mp4,audio/x-m4a,.wav,.mp3,.m4a"
                    onChange={pickFile}
                    style={{ display: 'none' }}
                  />
                </>
              ) : (
                <>
                  {/* 录音中:朗读文本保持可见,方便用户照着读 */}
                  <div style={{ width: '100%', marginBottom: 10 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                      <label style={{ fontSize: 13, color: NEU.textSub }}>照着读下面的文字</label>
                      <span style={{ fontSize: 11, color: NEU.textSub }}>可上下滑动</span>
                    </div>
                    <div
                      style={{
                        padding: '12px 14px',
                        borderRadius: 14,
                        fontSize: 14,
                        lineHeight: 1.8,
                        color: NEU.text,
                        maxHeight: 150,
                        overflowY: 'auto',
                        ...neuInset,
                      }}
                    >
                      {CLONE_SCRIPTS[scriptIndex]}
                    </div>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '2px 0 4px' }}>
                    <div style={{ fontSize: 32, fontWeight: 600, letterSpacing: 1, color: NEU.text, fontVariantNumeric: 'tabular-nums' }}>
                      {fmt(recorder.seconds)}
                    </div>
                    <div style={{ fontSize: 12, color: NEU.textSub, marginTop: 2 }}>
                      {recorder.recording ? `建议读满 ${MIN_RECORD_SECONDS} 秒，最长 ${MAX_RECORD_SECONDS} 秒` : '录音已停止'}
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 3, height: 52, margin: '14px 0 18px' }}>
                      {recorder.levels.map((level, i) => (
                        <div
                          key={i}
                          style={{
                            width: 4,
                            height: 6 + level * 42,
                            borderRadius: 2,
                            background: recorder.recording ? NEU.accent : NEU.textSub,
                            opacity: recorder.recording ? 0.35 + level * 0.65 : 0.2,
                            transition: 'height 80ms linear',
                          }}
                        />
                      ))}
                    </div>

                    {recorder.recording ? (
                      <button
                        type="button"
                        onClick={() => recorder.stop(true)}
                        title="停止录音"
                        style={{ width: 66, height: 66, border: 'none', cursor: 'pointer', ...neuRecording }}
                      >
                        <IconStop size={22} />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void recorder.start()}
                        title="重新录音"
                        style={{ width: 66, height: 66, border: 'none', cursor: 'pointer', fontSize: 13, fontWeight: 600, color: NEU.textSub, ...neuCircle }}
                      >
                        重录
                      </button>
                    )}
                    <div style={{ fontSize: 12, color: NEU.textSub, marginTop: 10 }}>读不完也没关系，读满 10 秒即可</div>

                    <button
                      type="button"
                      onClick={() => {
                        recorder.cancel();
                        setStep('prepare');
                      }}
                      style={{ ...secondary, width: '100%', marginTop: 16 }}
                    >
                      返回上一步
                    </button>
                  </div>
                </>
              )}
            </>
          )}

          {/* 第 2 步:上传 / 复刻中 */}
          {step === 'upload' && (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '28px 0 34px' }}>
              <div
                style={{
                  width: 54,
                  height: 54,
                  borderRadius: '50%',
                  border: `3px solid ${NEU.accentSoft}`,
                  borderTopColor: NEU.accent,
                  animation: 'clone-spin 900ms linear infinite',
                }}
              />
              <div style={{ fontSize: 15, fontWeight: 600, marginTop: 18 }}>正在复刻音色…</div>
              <div style={{ fontSize: 12, color: NEU.textSub, marginTop: 6, textAlign: 'center', lineHeight: 1.6 }}>
                正在上传录音并生成音色
                <br />
                通常需要 10~30 秒，请稍候
              </div>
            </div>
          )}

          {/* 第 3 步:试听 / 保存 */}
          {step === 'preview' && createdVoice && (
            <>
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '10px 0 6px' }}>
                <button
                  type="button"
                  onClick={() => void playDemo()}
                  style={{
                    width: 72,
                    height: 72,
                    border: 'none',
                    cursor: 'pointer',
                    color: playing ? NEU.accent : NEU.accentDeep,
                    ...neuCircle,
                  }}
                  title={playing ? '停止' : '试听'}
                >
                  {playing ? <IconStop size={22} /> : <IconPlay size={24} />}
                </button>
                <div style={{ fontSize: 12, color: NEU.textSub, marginTop: 10 }}>
                  {playing ? '正在播放试听…' : '听一下像不像你'}
                </div>
              </div>

              <div
                style={{
                  margin: '16px 0 14px',
                  padding: '12px 14px',
                  borderRadius: 14,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  ...neuInset,
                }}
              >
                <div>
                  <div style={{ fontSize: 14, fontWeight: 600 }}>{createdVoice.name}</div>
                  <div style={{ fontSize: 11, color: NEU.textSub, marginTop: 2 }}>保存后可在「我的」音色里随时切换</div>
                </div>
                <span style={{ fontSize: 12, color: NEU.accent }}>已创建</span>
              </div>

              <div style={{ display: 'flex', gap: 10 }}>
                <button type="button" onClick={() => void restart()} disabled={saving} style={{ ...secondary, opacity: saving ? 0.5 : 1 }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <IconTrash size={14} /> 重新录制
                  </span>
                </button>
                <button type="button" onClick={() => void save()} disabled={saving} style={{ ...primary(saving), flex: 1.4, width: 'auto' }}>
                  {saving ? '保存中…' : '保存并使用'}
                </button>
              </div>
            </>
          )}

          {shownError && (
            <div
              style={{
                marginTop: 14,
                padding: '10px 12px',
                borderRadius: 10,
                fontSize: 12,
                lineHeight: 1.55,
                color: NEU.error,
                background: 'rgba(214, 92, 92, 0.08)',
              }}
            >
              {shownError}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
