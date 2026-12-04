'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { authHeaders, formatTime, genId, newTitle } from '@/lib/storage';
import type { Session } from '@/lib/chat-types';

// 会话列表:初始化从后端按用户加载,新建/切换/删除在本地同步 + 后端尽力清理
export function useSessions(onBeforeSwitch?: () => void) {
  const [sessions, setSessions] = useState<Session[]>([]);
  const [currentThreadId, setCurrentThreadId] = useState('');

  const sessionsRef = useRef<Session[]>([]);
  sessionsRef.current = sessions;
  const currentRef = useRef('');
  currentRef.current = currentThreadId;
  const onBeforeRef = useRef(onBeforeSwitch);
  onBeforeRef.current = onBeforeSwitch;

  useEffect(() => {
    let cancelled = false;

    fetch('/api/conversations', { headers: { ...authHeaders() } })
      .then((r) => r.json())
      .then((data) => {
        if (cancelled) return;
        const threads = (data.threads ?? []) as { id: string; title: string; createdAt: string }[];
        if (threads.length > 0) {
          const list: Session[] = threads.map((t) => ({
            id: t.id,
            title: t.title || formatTime(t.createdAt),
            createdAt: new Date(t.createdAt).getTime(),
          }));
          setSessions(list);
          setCurrentThreadId(list[0].id);
        } else {
          const s: Session = { id: genId(), title: newTitle(), createdAt: Date.now() };
          setSessions([s]);
          setCurrentThreadId(s.id);
        }
      })
      .catch(() => {
        if (cancelled) return;
        const s: Session = { id: genId(), title: newTitle(), createdAt: Date.now() };
        setSessions([s]);
        setCurrentThreadId(s.id);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const newSession = useCallback(() => {
    const s: Session = { id: genId(), title: newTitle(), createdAt: Date.now() };
    setSessions([s, ...sessionsRef.current]);
    setCurrentThreadId(s.id);
  }, []);

  const switchSession = useCallback((id: string) => {
    if (id === currentRef.current) return;
    onBeforeRef.current?.();
    setCurrentThreadId(id);
  }, []);

  const deleteSession = useCallback(
    (id: string) => {
      if (!window.confirm('确定删除这个会话吗?')) return;

      let next = sessionsRef.current.filter((s) => s.id !== id);
      if (next.length === 0) {
        next = [{ id: genId(), title: newTitle(), createdAt: Date.now() }];
      }
      setSessions(next);
      if (id === currentRef.current) setCurrentThreadId(next[0].id);

      fetch('/api/threads', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ threadId: id }),
      }).catch(() => {});
    },
    [],
  );

  return {
    sessions,
    currentThreadId,
    currentThreadIdRef: currentRef,
    newSession,
    switchSession,
    deleteSession,
  };
}
