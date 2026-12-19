import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Creator Referral Program — Invite Friends, Earn Tokens',
  description:
    'Share ClipThat with fellow editors, creators, and streamers. Earn video clipping tokens when friends join and generate viral Shorts.',
  alternates: {
    canonical: '/referral',
  },
  openGraph: {
    title: 'Creator Referral Program — Invite Friends, Earn Tokens | ClipThat',
    description:
      'Share ClipThat with creators and editors. Earn video clipping tokens for referral signups and top-ups.',
    url: 'https://clipthat.in/referral',
  },
};

export default function ReferralLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
