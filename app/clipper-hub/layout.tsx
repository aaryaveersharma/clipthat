import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Clipper Hub Waitlist — Creator Channel Community',
  description:
    'Join the Clipper Hub waitlist for independent clipping channels across YouTube Shorts, Instagram Reels, and TikTok. Register your page handle for upcoming cohort intake.',
  alternates: {
    canonical: '/clipper-hub',
  },
  openGraph: {
    title: 'Clipper Hub Waitlist — Creator Channel Community | ClipThat',
    description:
      'Dedicated community cohort for clipping channels across YouTube Shorts, Instagram Reels, and TikTok. Register your channel today.',
    url: 'https://clipthat.in/clipper-hub',
  },
};

const clipperHubSchema = {
  '@context': 'https://schema.org',
  '@type': 'BreadcrumbList',
  itemListElement: [
    { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://clipthat.in/' },
    { '@type': 'ListItem', position: 2, name: 'Clipper Hub', item: 'https://clipthat.in/clipper-hub' },
  ],
};

export default function ClipperHubLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(clipperHubSchema) }}
      />
      {children}
    </>
  );
}
