import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight, CheckCircle2, Gamepad2, Layers, Sparkles, Tv } from 'lucide-react';
import { WorkspaceShell } from '@/src/components/WorkspaceShell';

export const metadata: Metadata = {
  title: 'AI Clipping Tool for Gaming Videos & Streamers — Convert Gameplay to Shorts',
  description:
    'Turn Twitch VODs, YouTube gaming videos, and gameplay walkthroughs into 9:16 vertical Shorts and TikToks. Intelligent corner facecam PiP detection, auto-captions, and clutch highlight tracking.',
  alternates: {
    canonical: '/gaming',
  },
  openGraph: {
    title: 'Gaming Video to Shorts Converter & Highlight Clipper | ClipThat',
    description:
      'Turn long gameplay and stream recordings into viral TikToks and YouTube Shorts with corner-facecam split layout and burned captions.',
    url: 'https://clipthat.in/gaming',
  },
};

const gamingSchema = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'WebApplication',
      name: 'ClipThat Gaming Video Clipper',
      applicationCategory: 'MultimediaApplication',
      operatingSystem: 'Web, Cloud',
      url: 'https://clipthat.in/gaming',
      description:
        'AI-powered gaming highlight clipper and stream-to-Shorts converter with automatic corner facecam detection and 9:16 vertical video reframing.',
    },
    {
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://clipthat.in/' },
        { '@type': 'ListItem', position: 2, name: 'Gaming Clipper', item: 'https://clipthat.in/gaming' },
      ],
    },
  ],
};

export default function GamingClippingPage() {
  return (
    <WorkspaceShell>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(gamingSchema) }}
      />
      {/* Hero Section */}
      <section className="mx-auto w-full max-w-[1080px] px-4 sm:px-6 pt-10 pb-12 text-white">
        <div className="inline-flex items-center gap-2 rounded-full bg-white/12 backdrop-blur-xs border border-white/20 px-3.5 py-1.5 text-xs font-mono uppercase tracking-wider">
          <Gamepad2 className="w-3.5 h-3.5 text-white" />
          <span>Streamers &amp; Esports Creators</span>
        </div>
        <h1 className="mt-4 font-display text-3xl sm:text-5xl font-semibold tracking-[-0.03em] max-w-3xl leading-[1.12]">
          Turn long gameplay and streams into viral vertical clips.
        </h1>
        <p className="mt-4 max-w-2xl text-sm sm:text-base text-white/90 leading-relaxed">
          ClipThat automatically scans your gaming videos, captures clutch plays and funny reactions, reframes action into 9:16 vertical format, and preserves your corner webcam with automated split-screen composition.
        </p>
      </section>

      {/* Main Content Area */}
      <main className="flex-1 mx-auto w-full max-w-[1080px] px-4 sm:px-6 pb-20 space-y-12">
        {/* Gaming Feature Highlights */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="rounded-2xl border border-black/[0.08] bg-white p-6 shadow-xs space-y-3">
            <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-100 flex items-center justify-center text-[#2B74E4]">
              <Layers className="w-5 h-5" />
            </div>
            <h2 className="font-display text-lg font-semibold text-[#141A12]">
              Corner Facecam PiP Split
            </h2>
            <p className="text-xs sm:text-sm text-[#141A12]/70 leading-relaxed">
              Detects streamer webcams in any corner of the video and generates a clean split layout: your facecam up top and live gameplay in the center, perfectly framed for TikTok and Shorts.
            </p>
          </div>

          <div className="rounded-2xl border border-black/[0.08] bg-white p-6 shadow-xs space-y-3">
            <div className="w-10 h-10 rounded-xl bg-purple-50 border border-purple-100 flex items-center justify-center text-purple-600">
              <Sparkles className="w-5 h-5" />
            </div>
            <h2 className="font-display text-lg font-semibold text-[#141A12]">
              Clutch &amp; Reaction Highlights
            </h2>
            <p className="text-xs sm:text-sm text-[#141A12]/70 leading-relaxed">
              Finds the most engaging 60-second moments across long streams. Never chops sentences in half or starts in the middle of a scream, shout, or story.
            </p>
          </div>

          <div className="rounded-2xl border border-black/[0.08] bg-white p-6 shadow-xs space-y-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-100 flex items-center justify-center text-emerald-600">
              <Tv className="w-5 h-5" />
            </div>
            <h2 className="font-display text-lg font-semibold text-[#141A12]">
              Gaming Animated Captions
            </h2>
            <p className="text-xs sm:text-sm text-[#141A12]/70 leading-relaxed">
              Add bold comic-style text styles like Bangers and Archivo Black with high-contrast outlines and backdrop boxes that pop on mobile screens.
            </p>
          </div>
        </div>

        {/* Detailed Deep Dive Section */}
        <section className="rounded-[28px] border border-black/[0.08] bg-white p-7 sm:p-10 shadow-[0_18px_50px_rgba(16,32,68,0.08)] space-y-6">
          <div className="max-w-2xl space-y-2">
            <span className="text-xs font-semibold text-[#2B74E4] uppercase tracking-wider">
              Streamer Workflow
            </span>
            <h3 className="font-display text-2xl sm:text-3xl font-semibold text-[#141A12]">
              From YouTube VOD to TikTok in 3 Minutes
            </h3>
            <p className="text-sm text-[#141A12]/75 leading-relaxed">
              No manual cropping, keyframing, or subtitle timing. Just paste your video link and let ClipThat handle the heavy lifting.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
            {[
              'Works with Minecraft, Valorant, Call of Duty, Fortnite, Apex, and GTA VODs',
              'Exports in crisp 1080x1920 Full HD with burned-in subtitles',
              'Zero watermarks on your generated Shorts',
              'Keep clips permanently in Your Videos library for easy downloads',
              'Pay only ₹249 for ~50 Shorts — no recurring monthly subscriptions',
              'Automatic refunds if a processing job ever encounters an issue',
            ].map((pt) => (
              <div key={pt} className="flex items-start gap-2.5 text-xs sm:text-sm text-[#141A12]/80">
                <CheckCircle2 className="w-4 h-4 text-[#2B74E4] shrink-0 mt-0.5" />
                <span>{pt}</span>
              </div>
            ))}
          </div>

          <div className="pt-6 border-t border-black/[0.08] flex flex-wrap items-center gap-4">
            <Link href="/dashboard" className="btn-clipthat-black text-sm sm:text-base">
              <span>Clip a Gaming Video Now</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
            <Link href="/pricing" className="btn-clipthat-secondary text-sm sm:text-base">
              <span>View Token Pricing</span>
            </Link>
            <Link href="/podcast" className="text-xs sm:text-sm font-medium text-[#141A12]/70 hover:text-[#141A12] ml-auto">
              Also clipping podcasts? See podcast features →
            </Link>
          </div>
        </section>
      </main>
    </WorkspaceShell>
  );
}
