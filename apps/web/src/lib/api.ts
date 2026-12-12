// 前端统一的带鉴权请求封装。
// 所有需要登录态的 /api/* 调用都应走 apiFetch:
// 一旦拿到 401(未登录 / token 过期),统一 toast 提示并跳转登录页,
// 避免每个调用点各自处理、或静默失败没有任何反馈。

import { authHeaders } from '@/lib/storage';
import { toast } from '@/lib/toast';

// 多个并发请求同时 401 时,只提示/跳转一次
let redirecting = false;

export function handleUnauthorized(message = '登录已失效,请重新登录'): void {
  if (typeof window === 'undefined') return;
  if (redirecting) return;
  // 已经在登录页就不再跳转,避免循环
  if (window.location.pathname === '/login') return;

  redirecting = true;
  try {
    localStorage.removeItem('token');
    localStorage.removeItem('phone');
  } catch {
    // 隐私模式等场景忽略
  }

  // 先让 toast 显示一会儿,再整页跳转(用 replace,避免返回键回到失效页面)
  toast(message, 1600);
  window.setTimeout(() => {
    window.location.replace('/login');
  }, 1200);
}

/** 带登录 token 的 fetch;401 时触发全局未登录处理,响应仍原样返回给调用方 */
export async function apiFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  for (const [key, value] of Object.entries(authHeaders())) {
    headers.set(key, value);
  }

  const res = await fetch(input, { ...init, headers });
  if (res.status === 401) handleUnauthorized();
  return res;
}
