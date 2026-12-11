import type { Metadata } from 'next';
import { DM_Sans, JetBrains_Mono, Plus_Jakarta_Sans } from 'next/font/google';
import './globals.css';

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['500', '600', '700'],
  variable: '--font-display',
  display: 'swap',
});

const dmSans = DM_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-sans',
  display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'ClipForge — Turn long form videos into viral shorts',
  description:
    'Live-only YouTube Shorts generator running Next.js on Render and ARM64 AWS Fargate with faster-whisper, Amazon Bedrock Nova Lite, and FFmpeg.',
  openGraph: {
    title: 'ClipForge — Turn long form videos into viral shorts',
    description:
      'Live-only YouTube Shorts generator running Next.js on Render and ARM64 AWS Fargate with faster-whisper, Amazon Bedrock Nova Lite, and FFmpeg.',
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${plusJakarta.variable} ${dmSans.variable} ${jetbrainsMono.variable} dark`}
    >
      <body className="min-h-screen bg-black text-white antialiased selection:bg-[#9EFF00]/25 selection:text-white">
        {children}
      </body>
    </html>
  );
}
