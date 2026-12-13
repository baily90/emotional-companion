'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { NEU } from '@/lib/neu';
import { loadJSON, saveJSON } from '@/lib/storage';
import { apiFetch } from '@/lib/api';
import { DEFAULT_SETTINGS, WELCOME_MESSAGE, type Msg, type Settings } from '@/lib/chat-types';
import { DEFAULT_VOICE_ID } from '@/lib/voices';
import { useAuthGuard } from '@/hooks/useAuthGuard';
import { useSessions } from '@/hooks/useSessions';
import { useVoiceSession } from '@/hooks/useVoiceSession';
import { ChatHeader } from '@/components/chat/ChatHeader';
import { MessageList } from '@/components/chat/MessageList';
import { CompanionToggle } from '@/components/chat/CompanionToggle';
import { SessionSidebar } from '@/components/chat/SessionSidebar';
import { SettingsDrawer } from '@/components/chat/SettingsDrawer';
import { MemorySheet } from '@/components/chat/MemorySheet';

export default function Home() {
  const router = useRouter();
  useAuthGuard();

  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [voiceOn, setVoiceOn] = useState(true);

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [memoryOpen, setMemoryOpen] = useState(false);
  const [profile, setProfile] = useState<string | null>(null);
  const [memoryLoading, setMemoryLoading] = useState(false);

  const bottomRef = useRef<HTMLDivElement>(null);
  const voiceRef = useRef<ReturnType<typeof useVoiceSession> | null>(null);

  const sessions = useSessions(() => voiceRef.current?.stopListening());
  const voice = useVoiceSession({
    voiceOn,
    getThreadId: () => sessions.currentThreadIdRef.current,
    getSettings: () => settings,
    onVoiceInvalid: () =>
      setSettings((s) => (s.voiceId === DEFAULT_VOICE_ID ? s : { ...s, voiceId: DEFAULT_VOICE_ID })),
  });
  voiceRef.current = voice;

  // 初始化:加载设置
  useEffect(() => {
    const saved = loadJSON<Settings | null>('companion.settings', null);
    if (saved?.nickname) setSettings({ ...DEFAULT_SETTINGS, ...saved });
  }, []);

  // 设置变化时持久化
  useEffect(() => {
    saveJSON('companion.settings', settings);
  }, [settings]);

  // 会话切换时加载历史消息
  useEffect(() => {
    const threadId = sessions.currentThreadId;
    if (!threadId) return;

    let cancelled = false;
    apiFetch('/api/history?thread=' + encodeURIComponent(threadId))
      .then((r) => r.json())
      .then((data) => {
        if (cancelled) return;
        const msgs = (data.messages ?? []) as Msg[];
        const v = voiceRef.current;
        if (msgs.length > 0) {
          v?.replaceMessages(msgs);
          v?.setNewThread(false);
        } else {
          v?.replaceMessages([WELCOME_MESSAGE]);
          v?.setNewThread(true); // 新会话:首条消息到达时设置后端标题
        }
      })
      .catch(() => {
        if (cancelled) return;
        voiceRef.current?.replaceMessages([WELCOME_MESSAGE]);
        voiceRef.current?.setNewThread(true);
      });

    return () => {
      cancelled = true;
    };
  }, [sessions.currentThreadId]);

  // 新消息/状态变化时滚到底部
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [voice.messages, voice.mode, voice.streamingReply, voice.liveTranscript]);

  function logout() {
    if (!window.confirm('确定退出登录吗?')) return;
    localStorage.removeItem('token');
    localStorage.removeItem('phone');
    router.push('/login');
  }

  function newSession() {
    sessions.newSession();
    setSidebarOpen(false);
  }

  function switchSession(id: string) {
    sessions.switchSession(id);
    setSidebarOpen(false);
  }

  function deleteSession(id: string) {
    sessions.deleteSession(id);
  }

  // 打开记忆面板:读取画像
  async function openMemory() {
    setMemoryOpen(true);
    setMemoryLoading(true);
    setProfile(null);
    try {
      const res = await apiFetch('/api/memory/profile');
      const data = await res.json();
      setProfile(data.memory ?? '');
    } catch {
      setProfile('');
    } finally {
      setMemoryLoading(false);
    }
  }

  // 清除记忆(二次确认)
  async function clearMemory() {
    if (!window.confirm('确定要让小暖忘记关于你的一切吗?此操作不可恢复')) return;
    setMemoryLoading(true);
    try {
      await apiFetch('/api/memory/clear', { method: 'POST' });
      setProfile('');
    } catch {
      // 清除失败静默,保留原画像
    } finally {
      setMemoryLoading(false);
    }
  }

  return (
    <div style={{ display: 'flex', height: '100dvh', background: NEU.bg, color: NEU.text }}>
      <SessionSidebar
        open={sidebarOpen}
        sessions={sessions.sessions}
        currentThreadId={sessions.currentThreadId}
        onClose={() => setSidebarOpen(false)}
        onNew={newSession}
        onSwitch={switchSession}
        onDelete={deleteSession}
      />

      <SettingsDrawer
        open={settingsOpen}
        settings={settings}
        onChange={setSettings}
        onClose={() => setSettingsOpen(false)}
        onOpenMemory={() => {
          setSettingsOpen(false);
          void openMemory();
        }}
        onBeforeRecord={() => voiceRef.current?.stopListening()}
      />

      <MemorySheet
        open={memoryOpen}
        profile={profile}
        loading={memoryLoading}
        onClose={() => setMemoryOpen(false)}
        onClear={() => void clearMemory()}
      />

      {/* 主聊天界面 */}
      <div style={{ flex: 1, maxWidth: 640, margin: '0 auto', display: 'flex', flexDirection: 'column', width: '100%' }}>
        <ChatHeader
          nickname={settings.nickname}
          voiceOn={voiceOn}
          onMenu={() => setSidebarOpen(true)}
          onSettings={() => {
            // 打开设置时停掉陪伴麦克风,避免后续克隆录音抢占麦克风
            voiceRef.current?.stopListening();
            setSettingsOpen(true);
          }}
          onLogout={logout}
          onToggleVoice={() => setVoiceOn((v) => !v)}
        />

        <MessageList
          messages={voice.messages}
          liveTranscript={voice.liveTranscript}
          streamingReply={voice.streamingReply}
          mode={voice.mode}
          bottomRef={bottomRef}
        />

        <CompanionToggle mode={voice.mode} onToggle={voice.toggleMic} />
      </div>
    </div>
  );
}
