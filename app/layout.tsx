import type { Metadata } from 'next';
import { DM_Sans, JetBrains_Mono, Plus_Jakarta_Sans } from 'next/font/google';
import { AuthProvider } from '@/src/components/AuthProvider';
import { BrandLogoProvider } from '@/src/components/BrandLogoProvider';
import './globals.css';

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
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
  title: 'ClipThat — Turn long form videos into viral shorts',
  description:
    'Turn long-form YouTube videos and recordings into captioned vertical shorts automatically.',
  openGraph: {
    title: 'ClipThat — Turn long form videos into viral shorts',
    description:
      'Turn long-form YouTube videos and recordings into captioned vertical shorts automatically.',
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
      className={`${plusJakarta.variable} ${dmSans.variable} ${jetbrainsMono.variable}`}
    >
      <body className="min-h-screen bg-black text-[#141A12] antialiased selection:bg-white/20 selection:text-white">
        <BrandLogoProvider>
          <AuthProvider>{children}</AuthProvider>
        </BrandLogoProvider>
      </body>
    </html>
  );
}
