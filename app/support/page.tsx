'use client';

import React from 'react';
import Link from 'next/link';
import { ArrowRight, HelpCircle } from 'lucide-react';
import { ConnectedNumberedSteps } from '@/src/components/ConnectedNumberedSteps';
import { WorkspaceShell } from '@/src/components/WorkspaceShell';

const SUPPORT_STEPS = [
  {
    number: 1,
    title: 'How Token Pricing Works',
    description:
      'ClipThat has zero monthly subscriptions. Tokens cost ₹249 per 10 tokens (custom top-ups ₹99–₹10,000), and each exported vertical Short uses 0.2 tokens — 1 token produces 5 Shorts.',
    actionLabel: 'Open Token Calculator',
    actionHref: '/buy-tokens',
  },
  {
    number: 2,
    title: 'Paste a Public YouTube URL & Customize',
    description:
      'Paste any public YouTube link up to 30 minutes on the Dashboard. Pick 1–5 Shorts, customize subtitle font, color, size, and placement with live 9:16 preview before starting.',
    actionLabel: 'Open Dashboard',
    actionHref: '/dashboard',
  },
  {
    number: 3,
    title: '5-Minute Download Window & Ephemeral Storage',
    description:
      'Once your Shorts finish rendering, individual MP4 files and the combined ZIP download stay available for 5 minutes. When the countdown ends, temporary worker storage is wiped and shut down.',
    actionLabel: 'Open Dashboard',
    actionHref: '/dashboard',
  },
  {
    number: 4,
    title: 'Automatic Refunds on Cancel or Failure',
    description:
      'If you cancel an active generation or the cloud worker stops before delivering clips, unused tokens are returned automatically and logged in your immutable token ledger.',
    actionLabel: 'Check Token Ledger',
    actionHref: '/settings',
  },
  {
    number: 5,
    title: 'Clipper Hub Waitlist & Friend Referrals',
    description:
      'Join the waitlist on Clipper Hub for upcoming clipping-page cohorts, or visit the Referral page to grab your unique invite link.',
    actionLabel: 'Go to Clipper Hub',
    actionHref: '/clipper-hub',
  },
];

export default function SupportPage() {
  return (
    <WorkspaceShell>
      <main className="mx-auto w-full max-w-[880px] px-4 sm:px-6 py-10 sm:py-14 space-y-8">
        <div className="text-white space-y-2">
          <div className="inline-flex items-center gap-2 text-xs font-mono text-white/85 uppercase tracking-wider">
            <HelpCircle className="w-4 h-4" />
            <span>Creator Support Guide</span>
          </div>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-[-0.025em]">
            Everything you need in 5 steps
          </h1>
          <p className="text-sm sm:text-base text-white/88 max-w-2xl leading-relaxed">
            Token rates, temporary 5-minute downloads, burned captions with automatic subject tracking, and refund rules.
          </p>
        </div>

        <section className="rounded-[26px] border border-black/[0.08] bg-white p-6 sm:p-9 shadow-[0_18px_50px_rgba(16,32,68,0.1)]">
          <ConnectedNumberedSteps
            animateStepsOnScroll={true}
            steps={SUPPORT_STEPS.map((item) => ({
              number: item.number,
              title: item.title,
              description: item.description,
              active: item.number === 1,
              content: (
                <Link
                  href={item.actionHref}
                  className="btn-clipthat-secondary text-xs sm:text-sm"
                >
                  <span>{item.actionLabel}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              ),
            }))}
          />
        </section>
      </main>
    </WorkspaceShell>
  );
}
