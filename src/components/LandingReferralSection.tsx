'use client';

import React from 'react';
import Link from 'next/link';
import { ArrowUpRight, Gift } from 'lucide-react';

export function LandingReferralSection() {
  return (
    <section
      id="referral"
      className="relative mx-auto max-w-[1120px] px-4 py-20 sm:px-6 sm:py-28"
    >
      <div className="mx-auto max-w-3xl rounded-[28px] border border-white/20 bg-[#141812]/70 px-6 py-10 text-center text-white shadow-[0_16px_42px_rgba(18,26,18,0.12)] backdrop-blur-sm sm:px-10 sm:py-14">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-white text-[#141A12]">
          <Gift className="h-5 w-5" aria-hidden="true" />
        </div>
        <p className="mt-5 text-xs font-mono uppercase tracking-[0.16em] text-white/70">
          ClipThat referrals
        </p>
        <h2 className="mt-2 font-display text-[clamp(2rem,4.2vw,3.25rem)] font-medium tracking-[-0.028em] leading-[1.1]">
          Refer and Earn
        </h2>
        <p className="mx-auto mt-3.5 max-w-xl text-sm leading-relaxed text-white/85 sm:text-base">
          Share your personal ClipThat invite link and track friend signups and first top-ups from one place.
        </p>
        <Link
          href="/referral"
          className="mt-7 inline-flex min-h-11 items-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-[#141A12] transition-colors hover:bg-neutral-200"
        >
          Explore Refer and Earn
          <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </div>
    </section>
  );
}
