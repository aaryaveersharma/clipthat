import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight, CheckCircle2, Globe, Mic2, MessageSquare, Sparkles } from 'lucide-react';
import { WorkspaceShell } from '@/src/components/WorkspaceShell';

export const metadata: Metadata = {
  title: 'AI Clipping Tool for Podcasts & Interviews — Turn Long Talks into Viral Shorts',
  description:
    'Convert podcast episodes, long interviews, and webinars into captioned 60-second vertical Shorts. AI conversational hook detection, multi-speaker framing, and multilingual subtitles in Hinglish, Telugu, Arabic, and English.',
  alternates: {
    canonical: '/podcast',
  },
  openGraph: {
    title: 'Podcast to YouTube Shorts & Reels AI Clipper | ClipThat',
    description:
      'Turn full-length podcast recordings into captioned vertical Shorts with AI hook detection and multilingual captions.',
    url: 'https://clipthat.in/podcast',
  },
};

const podcastSchema = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'WebApplication',
      name: 'ClipThat Podcast Video Clipper',
      applicationCategory: 'MultimediaApplication',
      operatingSystem: 'Web, Cloud',
      url: 'https://clipthat.in/podcast',
      description:
        'AI video repurposing software to turn long-form podcast recordings, interviews, and talk shows into captioned 9:16 vertical Shorts and Reels.',
    },
    {
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://clipthat.in/' },
        { '@type': 'ListItem', position: 2, name: 'Podcast Clipper', item: 'https://clipthat.in/podcast' },
      ],
    },
  ],
};

export default function PodcastClippingPage() {
  return (
    <WorkspaceShell>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(podcastSchema) }}
      />
      {/* Hero Section */}
      <section className="mx-auto w-full max-w-[1080px] px-4 sm:px-6 pt-10 pb-12 text-white">
        <div className="inline-flex items-center gap-2 rounded-full bg-white/12 backdrop-blur-xs border border-white/20 px-3.5 py-1.5 text-xs font-mono uppercase tracking-wider">
          <Mic2 className="w-3.5 h-3.5 text-white" />
          <span>Podcasters, Talk Shows &amp; Interviewers</span>
        </div>
        <h1 className="mt-4 font-display text-3xl sm:text-5xl font-semibold tracking-[-0.03em] max-w-3xl leading-[1.12]">
          Turn long interviews and podcasts into viral 60-second soundbites.
        </h1>
        <p className="mt-4 max-w-2xl text-sm sm:text-base text-white/90 leading-relaxed">
          ClipThat scans your full-length episodes, detects high-impact conversational hooks, reframes widescreen video with stabilized subject tracking, and burns word-synced captions with full multilingual support.
        </p>
      </section>

      {/* Main Content Area */}
      <main className="flex-1 mx-auto w-full max-w-[1080px] px-4 sm:px-6 pb-20 space-y-12">
        {/* Core Podcast Features Grid */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="rounded-2xl border border-black/[0.08] bg-white p-6 shadow-xs space-y-3">
            <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-100 flex items-center justify-center text-[#2B74E4]">
              <Sparkles className="w-5 h-5" />
            </div>
            <h2 className="font-display text-lg font-semibold text-[#141A12]">
              60s Conversational Hooks
            </h2>
            <p className="text-xs sm:text-sm text-[#141A12]/70 leading-relaxed">
              Every Short targets an approximate 60-second window that starts at natural sentence beginnings, intriguing questions, or memorable stories — never abruptly cut off mid-thought.
            </p>
          </div>

          <div className="rounded-2xl border border-black/[0.08] bg-white p-6 shadow-xs space-y-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-100 flex items-center justify-center text-emerald-600">
              <Globe className="w-5 h-5" />
            </div>
            <h2 className="font-display text-lg font-semibold text-[#141A12]">
              Multilingual Subtitles
            </h2>
            <p className="text-xs sm:text-sm text-[#141A12]/70 leading-relaxed">
              Native script support for Telugu, Arabic, and Urdu, with automatic Romanized Hinglish transliteration for Hindi conversations. Zero missing tofu boxes.
            </p>
          </div>

          <div className="rounded-2xl border border-black/[0.08] bg-white p-6 shadow-xs space-y-3">
            <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-100 flex items-center justify-center text-amber-600">
              <MessageSquare className="w-5 h-5" />
            </div>
            <h2 className="font-display text-lg font-semibold text-[#141A12]">
              Stabilized Speaker Tracking
            </h2>
            <p className="text-xs sm:text-sm text-[#141A12]/70 leading-relaxed">
              Adaptive framing locks onto the active speaker during dialogue shifts and applies clean, proportional letterboxing to wide studio shots without awkward hyper-zoom crops.
            </p>
          </div>
        </div>

        {/* Workflow Showcase */}
        <section className="rounded-[28px] border border-black/[0.08] bg-white p-7 sm:p-10 shadow-[0_18px_50px_rgba(16,32,68,0.08)] space-y-6">
          <div className="max-w-2xl space-y-2">
            <span className="text-xs font-semibold text-[#2B74E4] uppercase tracking-wider">
              Podcast Automation
            </span>
            <h3 className="font-display text-2xl sm:text-3xl font-semibold text-[#141A12]">
              Repurpose 1-Hour Episodes with Just a URL
            </h3>
            <p className="text-sm text-[#141A12]/75 leading-relaxed">
              Paste your YouTube link up to 30 minutes (or extended up to 3 hours with extended caps), choose between 1 to 5 Shorts, select your favorite font, and download ready-to-post clips.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
            {[
              'Word-synced animated captions styled with Creator Mono or Viral Impact fonts',
              'Exports MP4s directly formatted for YouTube Shorts, Instagram Reels, and TikTok',
              'Non-watermarked, commercial-ready video exports',
              'Keep generated Shorts permanently stored in your cloud library',
              'No monthly recurring fees: ₹249 for 10 tokens (~50 Shorts)',
              'Automatic refund safeguards if processing ever fails',
            ].map((pt) => (
              <div key={pt} className="flex items-start gap-2.5 text-xs sm:text-sm text-[#141A12]/80">
                <CheckCircle2 className="w-4 h-4 text-[#2B74E4] shrink-0 mt-0.5" />
                <span>{pt}</span>
              </div>
            ))}
          </div>

          <div className="pt-6 border-t border-black/[0.08] flex flex-wrap items-center gap-4">
            <Link href="/dashboard" className="btn-clipthat-black text-sm sm:text-base">
              <span>Clip a Podcast Video Now</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
            <Link href="/pricing" className="btn-clipthat-secondary text-sm sm:text-base">
              <span>See Pay-As-You-Go Pricing</span>
            </Link>
            <Link href="/gaming" className="text-xs sm:text-sm font-medium text-[#141A12]/70 hover:text-[#141A12] ml-auto">
              Looking for gaming clips? See gaming features →
            </Link>
          </div>
        </section>
      </main>
    </WorkspaceShell>
  );
}
