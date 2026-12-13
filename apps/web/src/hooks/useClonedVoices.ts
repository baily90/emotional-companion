'use client';

import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '@/lib/api';

export type ClonedVoice = {
  id: string;
  name: string;
  createdAt: string;
  activatedAt: string | null;
};

// 拉取当前用户(服务端按手机号隔离)的克隆音色列表,实现跨设备同步
export function useClonedVoices(enabled: boolean) {
  const [voices, setVoices] = useState<ClonedVoice[]>([]);
  const [limit, setLimit] = useState(3);
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/api/voice/clone');
      if (!res.ok) return;
      const data = await res.json();
      setVoices(Array.isArray(data.voices) ? data.voices : []);
      if (typeof data.limit === 'number' && data.limit > 0) setLimit(data.limit);
      setLoaded(true);
    } catch {
      // 网络异常时保留旧列表,不打断设置面板
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (enabled) void refresh();
  }, [enabled, refresh]);

  // 新建后先本地插入,避免刷新失败时选中音色被误判为"已删除"
  const add = useCallback((voice: ClonedVoice) => {
    setVoices((prev) => [voice, ...prev.filter((v) => v.id !== voice.id)]);
    setLoaded(true);
  }, []);

  const remove = useCallback(async (voiceId: string) => {
    const res = await apiFetch(`/api/voice/clone?voiceId=${encodeURIComponent(voiceId)}`, { method: 'DELETE' });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || '删除失败');
    }
    setVoices((prev) => prev.filter((v) => v.id !== voiceId));
  }, []);

  return { voices, limit, loading, loaded, refresh, add, remove };
}
