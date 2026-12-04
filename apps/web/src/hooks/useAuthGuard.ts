'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

// 路由守卫:未登录则跳转登录页
export function useAuthGuard() {
  const router = useRouter();
  useEffect(() => {
    if (typeof localStorage === 'undefined') return;
    if (!localStorage.getItem('token')) router.push('/login');
  }, [router]);
}
