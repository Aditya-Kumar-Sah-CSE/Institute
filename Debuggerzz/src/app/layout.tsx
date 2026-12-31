import type { Metadata, Viewport } from 'next';
import { Outfit, JetBrains_Mono } from 'next/font/google';
import './globals.css';

const outfit = Outfit({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-display',
  preload: true,
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-mono',
  preload: true,
});

import { ThemeProvider } from '@/components/ThemeProvider';
import AuthChangeHandler from '@/components/AuthChangeHandler';
import GlobalButtonLoadingHandler from '@/components/GlobalButtonLoadingHandler';

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#F3F4F1' },
    { media: '(prefers-color-scheme: dark)', color: '#101211' },
  ],
  colorScheme: 'light dark',
};
 
export const metadata: Metadata = {
  title: 'Debuggerzz | Official Coding Club of BCE Bhagalpur',
  description:
    'Debuggerzz is the official coding club of Bhagalpur College of Engineering (BCE Bhagalpur) — learn DSA, SQL, competitive programming, courses, live battles, and track contests.',
  keywords: [
    'Debuggerzz',
    'BCE Bhagalpur',
    'Bhagalpur College of Engineering',
    'Coding Club BCE Bhagalpur',
    'DSA',
    'competitive programming',
  ],
  manifest: '/manifest.json',
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: '32x32', type: 'image/png' },
      { url: '/favicon-16x16.png', sizes: '16x16', type: 'image/png' },
      { url: '/favicon-32x32.png', sizes: '32x32', type: 'image/png' },
      { url: '/icon-192x192.png', sizes: '192x192', type: 'image/png' },
    ],
    apple: '/icon-192x192.png',
    shortcut: '/favicon.ico',
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'Debuggerzz',
  },
  formatDetection: {
    telephone: false,
  },
};

import PwaRegister from '@/components/PwaRegister';
import {
  DynamicPWAInstallPrompt,
  DynamicPwaUpdateToast,
  DynamicWinterWonderland,
} from '@/components/DynamicWrappers';
import GlobalAgentProvider from '@/components/GlobalAgentProvider';

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" data-scroll-behavior="smooth" suppressHydrationWarning className={`${outfit.variable} ${jetbrainsMono.variable}`}>
      <body suppressHydrationWarning>
        <ThemeProvider attribute="data-theme" defaultTheme="dark" enableSystem={false} disableTransitionOnChange={false}>
          <GlobalAgentProvider>
            <AuthChangeHandler />
            <GlobalButtonLoadingHandler />
            <PwaRegister />
            <DynamicPwaUpdateToast />
            <DynamicPWAInstallPrompt />
            <DynamicWinterWonderland />
            {children}
          </GlobalAgentProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
