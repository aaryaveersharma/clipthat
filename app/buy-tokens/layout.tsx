import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Buy Tokens — Pay-As-You-Go Video Clipping',
  description:
    'Transparent pay-per-short video clipping tokens. Rs. 249 for 10 tokens (~50 Shorts). 0.2 tokens per Short. No monthly subscriptions or hidden fees. Secured by Razorpay and PayPal.',
  alternates: {
    canonical: '/buy-tokens',
  },
  openGraph: {
    title: 'Buy Tokens — Pay-As-You-Go Video Clipping | ClipThat',
    description:
      'Transparent pay-per-short video clipping tokens. Rs. 249 for 10 tokens (~50 Shorts). 0.2 tokens per Short. No subscriptions.',
    url: 'https://clipthat.in/buy-tokens',
  },
};

export default function BuyTokensLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
