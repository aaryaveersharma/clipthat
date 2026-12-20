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
  metadataBase: new URL('https://clipthat.in'),
  title: {
    default: 'ClipThat — Turn Long Videos into Viral Shorts Automatically',
    template: '%s | ClipThat',
  },
  description:
    'Turn long-form YouTube videos, podcasts, and streams into captioned 9:16 vertical Shorts, Reels, and TikToks with AI hook detection and 60-second pacing.',
  applicationName: 'ClipThat',
  authors: [{ name: 'ClipThat Studio' }],
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: 'any' },
      { url: '/favicon-16x16.png', sizes: '16x16', type: 'image/png' },
      { url: '/favicon-32x32.png', sizes: '32x32', type: 'image/png' },
      { url: '/favicon-48x48.png', sizes: '48x48', type: 'image/png' },
    ],
    apple: [
      { url: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' },
    ],
  },
  manifest: '/site.webmanifest',
  openGraph: {
    type: 'website',
    locale: 'en_US',
    url: 'https://clipthat.in',
    siteName: 'ClipThat',
    title: 'ClipThat — Turn Long Videos into Viral Shorts Automatically',
    description:
      'Turn long-form YouTube videos, podcasts, and recordings into captioned vertical Shorts with AI hook detection and automatic 9:16 subject tracking.',
    images: [
      {
        url: '/og-image.png',
        width: 1200,
        height: 630,
        alt: 'ClipThat — AI Video Clipping Platform',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'ClipThat — Turn Long Videos into Viral Shorts Automatically',
    description:
      'AI-powered video clipping software. Turn long YouTube videos into 60-second vertical Shorts, Reels, and TikToks with dynamic captions.',
    images: ['/og-image.png'],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      'max-video-preview': -1,
      'max-image-preview': 'large',
      'max-snippet': -1,
    },
  },
};

const structuredData = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'Organization',
      '@id': 'https://clipthat.in/#organization',
      name: 'ClipThat',
      url: 'https://clipthat.in',
      logo: 'https://clipthat.in/assets/clipthat-icon.png',
    },
    {
      '@type': 'WebSite',
      '@id': 'https://clipthat.in/#website',
      url: 'https://clipthat.in',
      name: 'ClipThat',
      publisher: { '@id': 'https://clipthat.in/#organization' },
    },
    {
      '@type': 'SoftwareApplication',
      '@id': 'https://clipthat.in/#software',
      name: 'ClipThat',
      applicationCategory: 'MultimediaApplication',
      operatingSystem: 'Web, Cloud',
      url: 'https://clipthat.in',
      description:
        'AI video clipping tool to convert long-form YouTube videos, podcasts, and streams into captioned 9:16 vertical Shorts.',
      offers: {
        '@type': 'Offer',
        price: '249',
        priceCurrency: 'INR',
        description: '10 tokens (~50 Shorts), no monthly subscription lock-in',
      },
    },
  ],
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
      <head>
        <script
          async
          src="https://www.googletagmanager.com/gtm.js?id=GTM-KMHKTWVW"
        />
        <script
          dangerouslySetInnerHTML={{
            __html: `window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}
gtag('js', new Date());`,
          }}
        />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }}
        />
      </head>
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
