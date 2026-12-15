'use client';

import React from 'react';
import Link from 'next/link';
import { ArrowRight, Coins, Gift, UserPlus } from 'lucide-react';
import { useAuth } from '@/src/components/AuthProvider';

export function LandingReferSection() {
  const { user } = useAuth();

  return (
    <section
      id="refer-and-earn"
      className="relative mx-auto max-w-[1120px] px-4 sm:px-6 pt-10 sm:pt-16 pb-20 sm:pb-28"
    >
      <div className="mx-auto max-w-2xl text-center mb-10 sm:mb-12">
        <h2 className="font-display font-medium tracking-[-0.028em] leading-[1.1] text-white text-[clamp(2rem,4.2vw,3.25rem)] text-balance">
          Refer &amp; Earn
        </h2>
        <p className="mt-3.5 text-sm sm:text-base text-white/88 leading-relaxed">
          Share ClipThat with fellow creators and unlock up to 10 bonus tokens—enough for 50 captioned vertical Shorts.
        </p>
      </div>

      <div className="rounded-[24px] bg-[#F7F8F5] text-[#141A12] border border-white/60 p-6 sm:p-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
        <div className="lg:col-span-7 space-y-5">
          <div className="inline-flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-[#2B74E4] font-semibold">
            <Gift className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Creator Referral Program</span>
          </div>

          <h3 className="font-display text-2xl sm:text-3xl font-semibold tracking-[-0.02em] text-[#141A12] leading-tight">
            Invite friends. Earn tokens on every verified milestone.
          </h3>

          <p className="text-sm sm:text-base text-[#141A12]/72 leading-relaxed">
            Every account gets a personal invite link tied straight to your token ledger. Send your link to creators who want faster 9:16 vertical Shorts without manual editing.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-1">
            <div className="rounded-xl border border-black/[0.08] bg-white p-4 flex items-start gap-3">
              <div className="h-9 w-9 rounded-lg bg-[#141A12] text-white flex items-center justify-center shrink-0">
                <UserPlus className="w-4 h-4" aria-hidden="true" />
              </div>
              <div>
                <p className="font-display text-sm font-semibold text-[#141A12]">
                  5 Tokens on Signup
                </p>
                <p className="mt-0.5 text-xs text-[#141A12]/68 leading-relaxed">
                  Tracked when a friend registers and verifies with your invite link.
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-black/[0.08] bg-white p-4 flex items-start gap-3">
              <div className="h-9 w-9 rounded-lg bg-[#2B74E4] text-white flex items-center justify-center shrink-0">
                <Coins className="w-4 h-4" aria-hidden="true" />
              </div>
              <div>
                <p className="font-display text-sm font-semibold text-[#141A12]">
                  +5 Tokens on First Top-Up
                </p>
                <p className="mt-0.5 text-xs text-[#141A12]/68 leading-relaxed">
                  Earned when your invited creator completes their first token bundle.
                </p>
              </div>
            </div>
          </div>
        </div>

        <div className="lg:col-span-5 rounded-2xl bg-white border border-black/[0.08] p-6 sm:p-7 space-y-5">
          <div className="space-y-1">
            <p className="text-xs font-mono uppercase tracking-wider text-[#141A12]/55">
              Maximum Reward
            </p>
            <p className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-[#141A12] tabular-nums">
              10 Tokens
            </p>
            <p className="text-xs text-[#141A12]/65">
              Up to 50 exported 1080×1920 vertical Shorts (0.2 tokens per Short)
            </p>
          </div>

          <div className="h-px bg-black/[0.08]" />

          <div className="space-y-2.5">
            <Link
              href={user ? '/referral' : '/auth?next=/referral'}
              className="btn-clipthat-black w-full text-sm justify-center"
            >
              <span>{user ? 'Open My Referral Link' : 'Get Your Referral Link'}</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Link>
            <Link
              href={user ? '/dashboard' : '/auth?next=/dashboard'}
              className="btn-clipthat-secondary w-full text-xs sm:text-sm justify-center"
            >
              <span>Start Creating Shorts</span>
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
