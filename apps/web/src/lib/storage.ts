// 浏览器 localStorage 与会话展示工具

export function loadJSON<T>(key: string, fallback: T): T {
  try {
    if (typeof localStorage === 'undefined') return fallback;
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function saveJSON(key: string, value: unknown) {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // 隐私模式/配额溢出时静默
  }
}

// 请求头:附带登录 token(若有)
export function authHeaders(): Record<string, string> {
  if (typeof localStorage === 'undefined') return {};
  const token = localStorage.getItem('token');
  return token ? { Authorization: 'Bearer ' + token } : {};
}

export function genId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return 't-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
  }
}

export function newTitle(): string {
  const d = new Date();
  return `对话 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

// 从 ISO 时间生成会话标题
export function formatTime(iso: string): string {
  const d = new Date(iso);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `对话 ${mm}-${dd} ${hh}:${mi}`;
}
