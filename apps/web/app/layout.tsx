import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: '小暖 · 情感陪伴',
  description: '一个温柔的情感陪伴智能体',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body style={{ margin: 0, fontFamily: 'system-ui, -apple-system, sans-serif' }}>{children}</body>
    </html>
  );
}
