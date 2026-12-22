import type { Metadata, Viewport } from 'next';
import { Geist, Geist_Mono } from 'next/font/google';
import './globals.css';
import { NavBar } from '@/components/NavBar';

const geistSans = Geist({ variable: '--font-geist-sans', subsets: ['latin'] });
const geistMono = Geist_Mono({ variable: '--font-geist-mono', subsets: ['latin'] });

export const metadata: Metadata = {
  title: 'Fake Currency Detector',
  description: 'Pakistani Currency Note Screening System: check a banknote from photos of both sides.',
};

export const viewport: Viewport = { themeColor: '#070a0f', width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="cyber-bg min-h-full flex flex-col">
        <NavBar />
        <main className="flex-1 w-full max-w-3xl mx-auto px-4 sm:px-6 pb-16">{children}</main>
      </body>
    </html>
  );
}
