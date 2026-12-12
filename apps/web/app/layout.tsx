import type { Metadata, Viewport } from 'next';
import './globals.css';
import { Toaster } from '@/components/Toaster';

export const metadata: Metadata = {
  title: '小暖 · 情感陪伴',
  description: '一个温柔的情感陪伴智能体',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: 'cover',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>
        <script dangerouslySetInnerHTML={{ __html: "document.addEventListener('gesturestart', function(e){ e.preventDefault(); });" }} />
        {children}
        <Toaster />
      </body>
    </html>
  );
}
