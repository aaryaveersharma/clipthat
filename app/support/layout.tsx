import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Support & FAQs — Frequently Asked Questions',
  description:
    'Answers about ClipThat token pricing, YouTube video duration limits, permanent cloud library, automatic refunds, and 9:16 vertical subject tracking.',
  alternates: {
    canonical: '/support',
  },
  openGraph: {
    title: 'Support & FAQs — Frequently Asked Questions | ClipThat',
    description:
      'Everything you need to know about ClipThat token rates, 60-second hook detection, permanent cloud storage, and automatic refunds.',
    url: 'https://clipthat.in/support',
  },
};

const supportSchema = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'FAQPage',
      mainEntity: [
        {
          '@type': 'Question',
          name: 'How does ClipThat token pricing work?',
          acceptedAnswer: {
            '@type': 'Answer',
            text: 'ClipThat has zero monthly subscriptions. Tokens cost ₹249 per 10 tokens (custom top-ups ₹99–₹10,000), and each exported vertical Short uses 0.2 tokens — 1 token produces 5 Shorts.',
          },
        },
        {
          '@type': 'Question',
          name: 'How do I generate Shorts from YouTube videos?',
          acceptedAnswer: {
            '@type': 'Answer',
            text: 'Paste any public YouTube link up to 30 minutes on the Dashboard. Pick 1–5 Shorts, customize subtitle font, color, size, and placement with live 9:16 preview before starting.',
          },
        },
        {
          '@type': 'Question',
          name: 'Are my generated Shorts stored permanently?',
          acceptedAnswer: {
            '@type': 'Answer',
            text: 'Once your Shorts finish rendering, all individual MP4 files are stored in Your Videos so you can preview or download anytime.',
          },
        },
        {
          '@type': 'Question',
          name: 'What happens if a video generation fails?',
          acceptedAnswer: {
            '@type': 'Answer',
            text: 'If the cloud worker stops or fails before delivering your requested clips, unused tokens are returned automatically and logged in your immutable token ledger.',
          },
        },
        {
          '@type': 'Question',
          name: 'How do I join the Clipper Hub waitlist or refer friends?',
          acceptedAnswer: {
            '@type': 'Answer',
            text: 'Join the waitlist on Clipper Hub for upcoming clipping-page cohorts, or visit the Referral page to grab your unique invite link and earn reward tokens.',
          },
        },
      ],
    },
    {
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://clipthat.in/' },
        { '@type': 'ListItem', position: 2, name: 'Support & FAQs', item: 'https://clipthat.in/support' },
      ],
    },
  ],
};

export default function SupportLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(supportSchema) }}
      />
      {children}
    </>
  );
}
