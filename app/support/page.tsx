'use client';

import React from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Clock,
  Coins,
  HelpCircle,
  RotateCcw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { WorkspaceHeader } from '@/src/components/WorkspaceHeader';

const SUPPORT_TOPICS = [
  {
    icon: Coins,
    title: 'How Token Pricing Works',
    body: 'ClipThat has zero monthly subscriptions or locked plans. Tokens cost ₹249 per 10 tokens (computed proportionally for custom amounts between ₹99 and ₹10,000), and generating 1 vertical Short costs 0.2 tokens — so 1 token gives you 5 Shorts.',
    actionLabel: 'Open Token Calculator',
    actionHref: '/buy-tokens',
  },
  {
    icon: Clock,
    title: '5-Minute Download Window & Storage Policy',
    body: 'Once your Shorts finish rendering, individual MP4 downloads and the combined ZIP archive stay available for 5 minutes. After 5 minutes, temporary worker storage is deleted automatically and the ephemeral cloud worker shuts down.',
    actionLabel: 'View Your Generations',
    actionHref: '/generations',
  },
  {
    icon: RotateCcw,
    title: 'Automatic Refunds on Cancel or Failure',
    body: 'If you cancel an active generation or the cloud worker stops before delivering Shorts, unused tokens are returned automatically and logged in your account token ledger.',
    actionLabel: 'Check Token Ledger',
    actionHref: '/settings',
  },
  {
    icon: Sparkles,
    title: 'Subject Tracking & Custom Subtitles',
    body: 'Enable Subject Tracking in Select Captions to track speakers horizontally within 9:16 vertical framing without distorting aspect ratio. Choose verified system fonts, colors, sizes, outlines, and placement with live preview before generating.',
    actionLabel: 'Open Dashboard',
    actionHref: '/dashboard',
  },
  {
    icon: ShieldCheck,
    title: 'Clipper Hub Rules & Manual Review',
    body: 'Registering your dedicated clipping page in Clipper Hub awards 1 starting credit (max 50 promo credits). Submit public clip links containing the required ClipThat promotional ending for manual verification. Deleting verified clips revokes awarded promo credits.',
    actionLabel: 'Go to Clipper Hub',
    actionHref: '/clipper-hub',
  },
];

export default function SupportPage() {
  return (
    <div className="min-h-screen bg-black text-white">
      <WorkspaceHeader tone="dark" />

      <main className="mx-auto max-w-[920px] px-4 sm:px-6 py-10 sm:py-14 space-y-8">
        <div className="border-b border-white/[0.08] pb-6 space-y-2">
          <div className="inline-flex items-center gap-2 text-xs text-neutral-400">
            <HelpCircle className="w-4 h-4" />
            Help & Support
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-white">
            Creator Support Guide
          </h1>
          <p className="text-sm text-neutral-400 max-w-2xl">
            Everything you need to know about token billing, temporary 5-minute downloads, subtitle styling, and automatic refunds.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4">
          {SUPPORT_TOPICS.map((topic) => {
            const Icon = topic.icon;
            return (
              <section
                key={topic.title}
                className="rounded-2xl border border-white/[0.08] bg-[#0B0B0C] p-6 flex flex-col sm:flex-row sm:items-start justify-between gap-5"
              >
                <div className="flex items-start gap-4">
                  <div className="w-10 h-10 rounded-xl border border-white/10 bg-white/[0.04] flex items-center justify-center text-neutral-200 shrink-0">
                    <Icon className="w-4 h-4" />
                  </div>
                  <div className="space-y-1.5">
                    <h2 className="font-display text-base font-semibold text-white">
                      {topic.title}
                    </h2>
                    <p className="text-sm text-neutral-400 leading-relaxed max-w-2xl">
                      {topic.body}
                    </p>
                  </div>
                </div>

                <Link
                  href={topic.actionHref}
                  className="h-10 rounded-xl border border-white/15 bg-white/[0.04] hover:bg-white/[0.1] text-white px-4 inline-flex items-center justify-center gap-2 text-xs font-medium transition-colors shrink-0"
                >
                  {topic.actionLabel}
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </section>
            );
          })}
        </div>
      </main>
    </div>
  );
}
