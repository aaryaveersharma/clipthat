'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Check,
  Coins,
  Copy,
  Gift,
  Info,
  Loader2,
  Share2,
  UserPlus,
  Wallet,
} from 'lucide-react';
import {
  formatTokenCount,
  MILLITOKENS_PER_TOKEN,
  REFERRAL_FIRST_TOPUP_TOKENS,
  REFERRAL_MAX_TOKENS,
  REFERRAL_SIGNUP_TOKENS,
} from '@/src/shared/clipthat-config';
import { useAuth } from '@/src/components/AuthProvider';
import { WorkspaceShell } from '@/src/components/WorkspaceShell';
import type { ReferralActivityItem } from '@/src/shared/types';

interface ReferralApiPayload {
  referralCode: string;
  referralUrl: string;
  earnedMillitokens: number;
  maxTokens: number;
  rewardsEnabled: boolean;
  activity: ReferralActivityItem[];
}

export default function ReferralPage() {
  const { user, loading, supabaseConfigured } = useAuth();
  const [data, setData] = useState<ReferralApiPayload | null>(null);
  const [fetching, setFetching] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [shareNote, setShareNote] = useState<string | null>(null);

  useEffect(() => {
    if (loading) return;
    if (!user) {
      setFetching(false);
      return;
    }

    setFetching(true);
    fetch('/api/referrals', { cache: 'no-store' })
      .then(async (res) => {
        const payload = (await res.json()) as ReferralApiPayload & { detail?: string };
        if (!res.ok) {
          throw new Error(payload.detail || 'Could not load referral details.');
        }
        setData(payload);
        setError(null);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Unable to load referrals.');
      })
      .finally(() => setFetching(false));
  }, [loading, user]);

  const fallbackOrigin =
    typeof window !== 'undefined' ? window.location.origin : 'https://clipthat.in';
  const referralUrl =
    data?.referralUrl ||
    (user ? `${fallbackOrigin}/signup?ref=${encodeURIComponent(user.referralCode)}` : '');

  const earnedTokens = data
    ? Number((data.earnedMillitokens / MILLITOKENS_PER_TOKEN).toFixed(2))
    : 0;
  const maxTokens = data?.maxTokens || REFERRAL_MAX_TOKENS;
  const progressPercent = Math.min(100, Math.max(0, (earnedTokens / maxTokens) * 100));

  const handleCopy = async () => {
    if (!referralUrl) return;
    try {
      await navigator.clipboard.writeText(referralUrl);
      setCopied(true);
      setShareNote(null);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setShareNote('Copy unavailable in this browser; please select and copy the link manually.');
    }
  };

  const handleShare = async () => {
    if (!referralUrl) return;
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: 'Join ClipThat',
          text: 'Turn long-form YouTube videos into captioned vertical Shorts on ClipThat.',
          url: referralUrl,
        });
        return;
      } catch {
        // User dismissed or native share unsupported; fall back to copying
      }
    }
    await handleCopy();
    setShareNote('Referral link copied to clipboard for sharing.');
    setTimeout(() => setShareNote(null), 2200);
  };

  return (
    <WorkspaceShell>
      <main className="mx-auto w-full max-w-[780px] px-4 sm:px-6 pt-8 sm:pt-12 pb-20 space-y-6">
        {/* Top Reference-3 Hero */}
        <section className="text-white space-y-2">
          <p className="text-xs font-mono text-white/85 uppercase tracking-wider">
            Referral Rewards
          </p>
          <h1 className="font-display text-3xl sm:text-[40px] font-semibold tracking-[-0.028em] leading-[1.12] text-balance drop-shadow-[0_2px_12px_rgba(12,24,60,0.18)]">
            Refer your friend &amp; earn up to 10 tokens
          </h1>
          <p className="text-sm sm:text-base text-white/90 max-w-xl leading-relaxed">
            Share your personal ClipThat invite link. Track friend signups and first top-ups cleanly from one place.
          </p>
        </section>

        {!loading && !user ? (
          <section className="rounded-[26px] border border-black/[0.08] bg-white p-7 sm:p-9 shadow-[0_18px_50px_rgba(16,32,68,0.1)] text-center space-y-4">
            <div className="mx-auto h-12 w-12 rounded-full bg-[#2B74E4]/10 text-[#2B74E4] flex items-center justify-center">
              <Gift className="w-5 h-5" />
            </div>
            <h2 className="font-display text-xl sm:text-2xl font-semibold text-[#141A12]">
              Sign in to get your referral link
            </h2>
            <p className="text-sm text-[#141A12]/70 max-w-md mx-auto">
              Every ClipThat account receives a unique invite link tied directly to your account ledger.
            </p>
            <div className="pt-1">
              <Link href="/auth?next=/referral" className="btn-clipthat-black text-sm">
                Sign in to Refer &amp; Earn
              </Link>
            </div>
          </section>
        ) : fetching ? (
          <section className="rounded-[26px] border border-black/[0.08] bg-white p-10 flex items-center justify-center gap-3 text-sm text-[#141A12]/70 shadow-[0_18px_50px_rgba(16,32,68,0.08)]">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Loading your referral dashboard...</span>
          </section>
        ) : (
          <>
            {error && (
              <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
                {error}
              </div>
            )}

            {/* Reference 3 Card 1: Rectangular Link Box + Copy + Full-width Black Share */}
            <section className="rounded-[24px] border border-black/[0.08] bg-white p-5 sm:p-6 shadow-[0_16px_46px_rgba(16,32,68,0.09)] space-y-3.5">
              <div className="flex items-center justify-between gap-3 rounded-xl border border-black/10 bg-[#F5F7FA] px-4 py-3">
                <span className="font-mono text-xs sm:text-sm text-[#141A12] truncate select-all">
                  {referralUrl || 'Referral link pending server configuration'}
                </span>
                <button
                  type="button"
                  onClick={handleCopy}
                  disabled={!referralUrl}
                  className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-[#141A12] hover:text-[#2B74E4] transition-colors shrink-0 cursor-pointer disabled:opacity-45"
                >
                  {copied ? (
                    <>
                      <Check className="w-4 h-4 text-emerald-600" />
                      <span className="text-emerald-700">Copied</span>
                    </>
                  ) : (
                    <>
                      <span>Copy</span>
                      <Copy className="w-4 h-4" />
                    </>
                  )}
                </button>
              </div>

              <button
                type="button"
                onClick={handleShare}
                disabled={!referralUrl}
                className="btn-clipthat-black w-full text-sm sm:text-base"
              >
                <Share2 className="w-4 h-4" />
                <span>Share</span>
              </button>

              {shareNote && (
                <p className="text-xs text-[#2B74E4] font-medium text-center">{shareNote}</p>
              )}
            </section>

            {/* Reference 3 Card 2: Reward Tokens Progress Indicator (0/10) */}
            <section className="rounded-[24px] border border-black/[0.08] bg-white p-5 sm:p-6 shadow-[0_14px_40px_rgba(16,32,68,0.07)] space-y-4">
              <div className="flex items-center gap-4">
                <div className="h-12 w-12 rounded-full bg-[#EEF4FF] border border-[#2B74E4]/20 flex items-center justify-center text-[#2B74E4] shrink-0">
                  <Coins className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-medium text-[#141A12]/65">Reward Tokens</p>
                  <p className="mt-0.5 font-display text-2xl sm:text-3xl font-semibold tabular-nums text-[#141A12]">
                    {earnedTokens}
                    <span className="text-[#141A12]/38 font-medium">/{maxTokens}</span>
                  </p>
                </div>
              </div>

              <div
                className="h-2.5 w-full rounded-full bg-[#EEF2F7] overflow-hidden"
                role="progressbar"
                aria-valuenow={earnedTokens}
                aria-valuemin={0}
                aria-valuemax={maxTokens}
                aria-label="Referral tokens earned"
              >
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#2B74E4] to-[#4E8BF4] transition-all duration-300"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>

              {(!data?.rewardsEnabled || !supabaseConfigured) && (
                <div className="rounded-xl border border-amber-200 bg-amber-50/90 px-4 py-3 text-xs text-amber-900 flex items-start gap-2.5 leading-relaxed">
                  <Info className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <span>
                    Referral relationships are actively recorded, while automated token payouts are paused pending final reward policy confirmation ({REFERRAL_SIGNUP_TOKENS}+{REFERRAL_FIRST_TOPUP_TOKENS} token cap vs. purchase-match rule).
                  </span>
                </div>
              )}
            </section>

            {/* Reference 3 Section: Rewards (2 concise cards) */}
            <section className="space-y-3.5">
              <h2 className="font-display text-lg font-semibold text-[#141A12]">Rewards</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="rounded-[22px] border border-black/[0.08] bg-white p-5 shadow-[0_10px_30px_rgba(16,32,68,0.06)] flex items-start gap-3.5">
                  <div className="h-10 w-10 rounded-full bg-[#EEF4FF] text-[#2B74E4] flex items-center justify-center shrink-0">
                    <UserPlus className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-display text-sm sm:text-base font-semibold text-[#141A12]">
                        Friend signs up
                      </h3>
                      <span className="font-mono text-xs font-semibold text-[#2B74E4] whitespace-nowrap tabular-nums">
                        {REFERRAL_SIGNUP_TOKENS} tokens
                      </span>
                    </div>
                    <p className="text-xs text-[#141A12]/68 leading-relaxed">
                      Invite a new creator with your link and associate their verified signup.
                    </p>
                  </div>
                </div>

                <div className="rounded-[22px] border border-black/[0.08] bg-white p-5 shadow-[0_10px_30px_rgba(16,32,68,0.06)] flex items-start gap-3.5">
                  <div className="h-10 w-10 rounded-full bg-[#EEF4FF] text-[#2B74E4] flex items-center justify-center shrink-0">
                    <Wallet className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-display text-sm sm:text-base font-semibold text-[#141A12]">
                        First top-up completed
                      </h3>
                      <span className="font-mono text-xs font-semibold text-[#2B74E4] whitespace-nowrap tabular-nums">
                        {REFERRAL_FIRST_TOPUP_TOKENS} tokens
                      </span>
                    </div>
                    <p className="text-xs text-[#141A12]/68 leading-relaxed">
                      Friend completes their first successful token purchase on ClipThat.
                    </p>
                  </div>
                </div>
              </div>
            </section>

            {/* Referral Activity Table */}
            <section className="rounded-[24px] border border-black/[0.08] bg-white p-5 sm:p-6 shadow-[0_12px_34px_rgba(16,32,68,0.06)] space-y-4">
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-display text-lg font-semibold text-[#141A12]">
                  Referral Activity
                </h2>
                <span className="font-mono text-xs text-[#141A12]/55 tabular-nums">
                  {data?.activity.length || 0} invited
                </span>
              </div>

              {!data || data.activity.length === 0 ? (
                <div className="rounded-xl border border-dashed border-black/12 bg-[#F8FAFD] px-4 py-7 text-center text-xs sm:text-sm text-[#141A12]/60">
                  No referred friends recorded yet. Copy or share your invite link above to start tracking signups.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs sm:text-sm border-collapse">
                    <thead>
                      <tr className="border-b border-black/[0.08] text-[#141A12]/55 text-xs">
                        <th className="py-2.5 pr-3 font-medium">Referred Friend</th>
                        <th className="py-2.5 px-3 font-medium">Signup</th>
                        <th className="py-2.5 px-3 font-medium">First Top-Up</th>
                        <th className="py-2.5 px-3 font-medium">Earned</th>
                        <th className="py-2.5 pl-3 font-medium text-right">Date</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-black/[0.06]">
                      {data.activity.map((item) => (
                        <tr key={item.id}>
                          <td className="py-3 pr-3 font-medium text-[#141A12]">
                            {item.referredDisplayName}
                          </td>
                          <td className="py-3 px-3 capitalize text-[#141A12]/75">
                            {item.signupStatus.replace('_', ' ')}
                          </td>
                          <td className="py-3 px-3 capitalize text-[#141A12]/75">
                            {item.firstTopupStatus.replace('_', ' ')}
                          </td>
                          <td className="py-3 px-3 font-mono tabular-nums font-semibold text-[#141A12]">
                            {formatTokenCount(item.tokensEarnedMillitokens)}
                          </td>
                          <td className="py-3 pl-3 text-right text-xs text-[#141A12]/60 tabular-nums whitespace-nowrap">
                            {new Date(item.createdAt).toLocaleDateString()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        )}
      </main>
    </WorkspaceShell>
  );
}
