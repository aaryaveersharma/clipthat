import type { Metadata } from 'next';
import {
  Anton,
  Archivo_Black,
  Bangers,
  Barlow_Condensed,
  Bebas_Neue,
  DM_Sans,
  JetBrains_Mono,
  Plus_Jakarta_Sans,
  Poppins,
} from 'next/font/google';
import { AuthProvider } from '@/src/components/AuthProvider';
import { BrandLogoProvider } from '@/src/components/BrandLogoProvider';
import { DownloadToastProvider } from '@/src/components/DownloadToastProvider';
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

const bebasNeue = Bebas_Neue({
  subsets: ['latin'],
  weight: ['400'],
  variable: '--font-bebas-neue',
  display: 'swap',
});

const anton = Anton({
  subsets: ['latin'],
  weight: ['400'],
  variable: '--font-anton',
  display: 'swap',
});

const poppins = Poppins({
  subsets: ['latin'],
  weight: ['700'],
  variable: '--font-poppins',
  display: 'swap',
});

const barlowCondensed = Barlow_Condensed({
  subsets: ['latin'],
  weight: ['800'],
  variable: '--font-barlow-condensed',
  display: 'swap',
});

const archivoBlack = Archivo_Black({
  subsets: ['latin'],
  weight: ['400'],
  variable: '--font-archivo-black',
  display: 'swap',
});

const bangers = Bangers({
  subsets: ['latin'],
  weight: ['400'],
  variable: '--font-bangers',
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
      className={`${plusJakarta.variable} ${dmSans.variable} ${jetbrainsMono.variable} ${bebasNeue.variable} ${anton.variable} ${poppins.variable} ${barlowCondensed.variable} ${archivoBlack.variable} ${bangers.variable}`}
    >
      <body className="min-h-screen bg-[#3378E6] text-[#141A12] antialiased selection:bg-[#0D62EB]/20 selection:text-[#141A12]">
        <BrandLogoProvider>
          <AuthProvider>
            <DownloadToastProvider>{children}</DownloadToastProvider>
          </AuthProvider>
        </BrandLogoProvider>
      </body>
    </html>
  );
}
