import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight, Check, CheckCircle2, Coins, HelpCircle, ShieldCheck, Zap } from 'lucide-react';
import { WorkspaceShell } from '@/src/components/WorkspaceShell';

export const metadata: Metadata = {
  title: 'Affordable AI Video Clipping Tool — Pay-As-You-Go, No Subscriptions',
  description:
    'Generate 60-second captioned vertical Shorts for just 0.2 tokens per clip. ₹249 for 10 tokens (~50 Shorts). No monthly subscriptions or expiring credits. Transparent pay-as-you-go AI video repurposing.',
  alternates: {
    canonical: '/pricing',
  },
  openGraph: {
    title: 'Affordable AI Video Clipping Pricing | ClipThat',
    description:
      'Turn long YouTube videos into viral Shorts with zero monthly subscription lock-in. 0.2 tokens per Short. Automatic refunds if jobs fail.',
    url: 'https://clipthat.in/pricing',
  },
};

const pricingSchema = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'Product',
      name: 'ClipThat Video Clipping Tokens',
      description:
        'Pay-as-you-go AI video clipping tool to convert YouTube videos into captioned vertical Shorts, Reels, and TikToks.',
      brand: {
        '@type': 'Brand',
        name: 'ClipThat',
      },
      offers: {
        '@type': 'Offer',
        url: 'https://clipthat.in/pricing',
        priceCurrency: 'INR',
        price: '249',
        availability: 'https://schema.org/InStock',
        description: '10 tokens bundle (~50 vertical Shorts), no monthly recurring subscription',
      },
    },
    {
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://clipthat.in/' },
        { '@type': 'ListItem', position: 2, name: 'Pricing', item: 'https://clipthat.in/pricing' },
      ],
    },
  ],
};

export default function PricingPage() {
  return (
    <WorkspaceShell>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(pricingSchema) }}
      />
      {/* Hero Section */}
      <section className="mx-auto w-full max-w-[1080px] px-4 sm:px-6 pt-10 pb-12 text-white">
        <div className="inline-flex items-center gap-2 rounded-full bg-white/12 backdrop-blur-xs border border-white/20 px-3.5 py-1.5 text-xs font-mono uppercase tracking-wider">
          <Coins className="w-3.5 h-3.5 text-white" />
          <span>Transparent Creator Economics</span>
        </div>
        <h1 className="mt-4 font-display text-3xl sm:text-5xl font-semibold tracking-[-0.03em] max-w-3xl leading-[1.12]">
          Affordable video clipping with zero recurring subscriptions.
        </h1>
        <p className="mt-4 max-w-2xl text-sm sm:text-base text-white/90 leading-relaxed">
          ClipThat eliminates predatory monthly SaaS subscriptions. Buy tokens whenever you need them, enjoy automatic 9:16 subject tracking, and pay only for the clips you export.
        </p>
      </section>

      {/* Main Content Area */}
      <main className="flex-1 mx-auto w-full max-w-[1080px] px-4 sm:px-6 pb-20 space-y-12">
        {/* Core Pricing Card Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          {/* Featured Pay-As-You-Go Plan */}
          <div className="lg:col-span-7 rounded-[28px] border border-black/[0.08] bg-white p-7 sm:p-9 shadow-[0_18px_50px_rgba(16,32,68,0.08)] flex flex-col justify-between">
            <div className="space-y-6">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <span className="text-xs font-semibold text-[#2B74E4] uppercase tracking-wider">
                    Core Starter Bundle
                  </span>
                  <h2 className="mt-1 font-display text-2xl sm:text-3xl font-semibold text-[#141A12]">
                    10 Video Tokens
                  </h2>
                </div>
                <div className="text-right">
                  <div className="text-3xl sm:text-4xl font-display font-semibold text-[#141A12]">
                    ₹249
                  </div>
                  <span className="text-xs text-[#141A12]/60 font-medium">One-time payment</span>
                </div>
              </div>

              <p className="text-sm text-[#141A12]/75 leading-relaxed">
                Enough tokens to generate up to <strong>50 full-length 60-second Shorts</strong>. Every Short costs exactly 0.2 tokens (1 token = 5 Shorts).
              </p>

              <div className="space-y-3 pt-2">
                {[
                  'Target 60-second vertical Shorts with natural conversational hooks',
                  'Automatic 9:16 subject tracking (no manual keyframing)',
                  'Dynamic animated subtitles with Creator font styles',
                  'Multilingual support: Hinglish, Roman-Urdu, Arabic, Telugu & English',
                  'Gaming facecam Picture-in-Picture layout detection',
                  'Permanent cloud library storage in Your Videos',
                  'Automated token refunds if worker ever stops or fails',
                ].map((feature) => (
                  <div key={feature} className="flex items-start gap-3 text-xs sm:text-sm text-[#141A12]/85">
                    <CheckCircle2 className="w-4 h-4 text-[#2B74E4] shrink-0 mt-0.5" />
                    <span>{feature}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="pt-8 border-t border-black/[0.08] mt-8 flex flex-col sm:flex-row items-center gap-4">
              <Link href="/buy-tokens" className="btn-clipthat-black w-full sm:w-auto text-sm sm:text-base justify-center">
                <span>Buy Tokens</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
              <Link href="/dashboard" className="btn-clipthat-secondary w-full sm:w-auto text-sm sm:text-base justify-center">
                <span>Try with YouTube URL</span>
              </Link>
            </div>
          </div>

          {/* Comparison Card */}
          <div className="lg:col-span-5 rounded-[28px] border border-black/[0.08] bg-[#F7F9FC] p-7 sm:p-8 flex flex-col justify-between space-y-6">
            <div>
              <div className="flex items-center gap-2 text-xs font-semibold text-[#141A12]/60 uppercase tracking-wider">
                <Zap className="w-4 h-4 text-[#2B74E4]" />
                <span>The ClipThat Advantage</span>
              </div>
              <h3 className="mt-2 font-display text-xl font-semibold text-[#141A12]">
                ClipThat vs. Monthly Subscriptions
              </h3>
              <p className="mt-2 text-xs sm:text-sm text-[#141A12]/70 leading-relaxed">
                Most video clipping tools charge $29–$49 every month and expire your unused minutes. ClipThat is built specifically for creators who value simplicity and honest billing.
              </p>

              <div className="mt-6 space-y-4 text-xs sm:text-sm">
                <div className="rounded-xl bg-white p-3.5 border border-black/[0.06] shadow-xs">
                  <div className="font-semibold text-emerald-800 flex items-center gap-1.5">
                    <Check className="w-4 h-4 text-emerald-600" />
                    ClipThat: Zero Monthly Lock-In
                  </div>
                  <p className="mt-1 text-[#141A12]/70 text-xs">
                    Buy ₹249 whenever you have videos to clip. Your tokens never expire, and top-ups range from ₹99 to ₹10,000.
                  </p>
                </div>

                <div className="rounded-xl bg-white/70 p-3.5 border border-red-100">
                  <div className="font-semibold text-red-800">
                    Traditional SaaS: $348/year Subscriptions
                  </div>
                  <p className="mt-1 text-[#141A12]/65 text-xs">
                    Recurring monthly fees drain your budget even during months when you take a break from posting.
                  </p>
                </div>
              </div>
            </div>

            <div className="pt-4 border-t border-black/[0.08] flex items-center gap-3 text-xs text-[#141A12]/65">
              <ShieldCheck className="w-4 h-4 text-[#2B74E4] shrink-0" />
              <span>Secured payments by Razorpay and PayPal. Instant token credit.</span>
            </div>
          </div>
        </div>

        {/* Informational Callout Linking to Guides */}
        <section className="rounded-2xl border border-black/[0.08] bg-white p-6 sm:p-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
          <div className="space-y-1 max-w-2xl">
            <h4 className="font-display text-lg font-semibold text-[#141A12]">
              Need help deciding which clips to generate?
            </h4>
            <p className="text-xs sm:text-sm text-[#141A12]/70 leading-relaxed">
              Explore our specialized guides for <Link href="/gaming" className="text-[#2B74E4] font-medium underline">Gaming Videos &amp; Streams</Link> or <Link href="/podcast" className="text-[#2B74E4] font-medium underline">Podcasts &amp; Interviews</Link>.
            </p>
          </div>
          <Link href="/support" className="btn-clipthat-secondary text-xs sm:text-sm shrink-0">
            <HelpCircle className="w-4 h-4" />
            <span>Read FAQs</span>
          </Link>
        </section>
      </main>
    </WorkspaceShell>
  );
}
