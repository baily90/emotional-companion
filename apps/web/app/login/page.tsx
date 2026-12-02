'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Zhi_Mang_Xing } from 'next/font/google';
import { NEU, neuRaised, neuInset, neuCircle, neuAccentButton } from '@/lib/neu';
import { IconEye, IconEyeOff } from '@/components/icons';

const zhiMangXing = Zhi_Mang_Xing({ weight: '400', subsets: ['latin'], display: 'swap' });

export default function Login() {
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const router = useRouter();

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    if (loading) return;
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone, password }),
      });
      const data = await res.json();
      if (res.ok && data.token) {
        localStorage.setItem('token', data.token);
        localStorage.setItem('phone', data.phone);
        router.push('/');
      } else {
        setError(data.error || '登录失败');
      }
    } catch {
      setError('登录失败,请稍后再试');
    } finally {
      setLoading(false);
    }
  }

  const inputBase = {
    width: '100%',
    padding: '13px 16px',
    borderRadius: 14,
    border: 'none',
    fontSize: 15,
    outline: 'none',
    boxSizing: 'border-box' as const,
    color: NEU.text,
    ...neuInset,
  };

  return (
    <div style={{ width: '100%',minHeight: '100dvh', display: 'flex', flexDirection: 'column', alignItems: 'center', background: NEU.bg, padding: '20vh 20px 0', boxSizing: 'border-box' }}>
      <div style={{ width: '100%', maxWidth: 500, padding: '34px 30px', borderRadius: 26, boxSizing: 'border-box' , ...neuRaised }}>
        <div style={{ textAlign: 'center', marginBottom: 26 }}>
          <div style={{ width: 64, height: 64, margin: '0 auto 12px', fontSize: 32, ...neuCircle }}>🌸</div>
          <h1 style={{ margin: 0, fontSize: 22, color: NEU.text }}>小暖</h1>
          <div style={{ fontSize: 13, color: NEU.textSub, marginTop: 6 }}>温柔的情感陪伴</div>
        </div>

        <form onSubmit={handleLogin}>
          <div style={{ marginBottom: 14 }}>
            <input
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="手机号"
              inputMode="numeric"
              maxLength={11}
              style={inputBase}
            />
          </div>
          <div style={{ position: 'relative', marginBottom: 18 }}>
            <input
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              type={showPw ? 'text' : 'password'}
              placeholder="密码是123"
              style={{ ...inputBase, paddingRight: 48 }}
            />
            <button
              type="button"
              onClick={() => setShowPw(!showPw)}
              title={showPw ? '隐藏密码' : '显示密码'}
              style={{ position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)', border: 'none', background: 'none', fontSize: 16, cursor: 'pointer', color: NEU.textSub, padding: 4 }}
            >
              {showPw ? <IconEyeOff size={18} /> : <IconEye size={18} />}
            </button>
          </div>

          {error && <div style={{ color: NEU.error, fontSize: 13, marginBottom: 12, padding: '0 4px' }}>{error}</div>}

          <button
            type="submit"
            disabled={loading}
            style={{
              width: '100%',
              padding: '14px',
              borderRadius: 14,
              border: 'none',
              fontSize: 15,
              fontWeight: 600,
              cursor: loading ? 'default' : 'pointer',
              ...(loading
                ? { background: NEU.accentSoft, color: NEU.accentDeep, boxShadow: `inset 5px 5px 10px ${NEU.dark}, inset -5px -5px 10px ${NEU.light}` }
                : neuAccentButton),
            }}
          >
            {loading ? '登录中…' : '进入'}
          </button>
        </form>

        <div style={{ textAlign: 'center', fontSize: 12, color: NEU.textSub, marginTop: 18 }}>
          输入手机号 + 密码 123 即可进入
        </div>
      </div>
      <div className={zhiMangXing.className} style={{ textAlign: 'center', marginTop: 'auto', marginBottom: 'auto', color: NEU.accent, fontSize: 28, lineHeight: 1.6, transform: 'rotate(-3deg)', letterSpacing: 2, textShadow: '2px 2px 3px rgba(163, 177, 198, 0.6), -2px -2px 3px rgba(255, 255, 255, 0.85)' }}>
        所有的温柔<br />都为你而来
      </div>
    </div>
  );
}
