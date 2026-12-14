'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, CheckCircle2, Coins, Info, ShieldCheck } from 'lucide-react';
import {
  formatTokenCount,
  INR_PER_TEN_TOKENS,
  inrToMillitokens,
  MAX_PURCHASE_INR,
  MILLITOKENS_PER_SHORT,
  MIN_PURCHASE_INR,
  TOKENS_PER_BUNDLE,
} from '@/src/shared/clipthat-config';
import { useAuth } from '@/src/components/AuthProvider';
import { WorkspaceShell } from '@/src/components/WorkspaceShell';

const QUICK_AMOUNTS = [99, 249, 498, 999, 2490];

export default function BuyTokensPage() {
  const { user } = useAuth();
  const [amountInput, setAmountInput] = useState('249');
  const [razorpayConfigured, setRazorpayConfigured] = useState(false);
  const [checkoutNoticeOpen, setCheckoutNoticeOpen] = useState(false);

  const parsedAmount = Number(amountInput);
  const isValid =
    Number.isFinite(parsedAmount) &&
    parsedAmount >= MIN_PURCHASE_INR &&
    parsedAmount <= MAX_PURCHASE_INR;

  const calculatedMillitokens = isValid ? inrToMillitokens(parsedAmount) : 0;
  const formattedTokens = formatTokenCount(calculatedMillitokens);
  const exactDisplay = isValid
    ? ((parsedAmount * TOKENS_PER_BUNDLE) / INR_PER_TEN_TOKENS).toFixed(2)
    : '0.00';
  const shortsCapacity = Math.floor(calculatedMillitokens / MILLITOKENS_PER_SHORT);

  useEffect(() => {
    if (!isValid) return;
    fetch(`/api/tokens/quote?amount=${encodeURIComponent(String(parsedAmount))}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { razorpayConfigured?: boolean } | null) => {
        if (data && typeof data.razorpayConfigured === 'boolean') {
          setRazorpayConfigured(data.razorpayConfigured);
        }
      })
      .catch(() => {});
  }, [parsedAmount, isValid]);

  const handleBuyClick = () => {
    if (!isValid) return;
    setCheckoutNoticeOpen(true);
  };

  return (
    <WorkspaceShell>
      <main className="flex-1 mx-auto w-full max-w-[800px] px-4 sm:px-6 py-10 sm:py-14">
        <div className="text-center text-white mb-8 sm:mb-10">
          <h1 className="font-display text-3xl sm:text-5xl font-medium tracking-[-0.028em] text-balance drop-shadow-[0_2px_14px_rgba(12,24,60,0.2)]">
            Top up tokens as you go
          </h1>
          <p className="mt-3 text-sm sm:text-base text-white/90 max-w-xl mx-auto leading-relaxed">
            No subscriptions. ₹249 equals 10 tokens (up to 50 vertical Shorts at 0.2 tokens per Short).
          </p>
        </div>

        <div className="rounded-[28px] bg-white border border-black/[0.08] p-6 sm:p-9 text-[#141A12] shadow-[0_24px_70px_rgba(16,36,78,0.12)]">
          {user && (
            <div className="mb-6 flex flex-wrap items-center justify-between gap-3 pb-5 border-b border-black/[0.07] text-xs">
              <span className="text-[#141A12]/65">Current Account Balance</span>
              <span className="font-mono text-sm font-semibold text-[#141A12] tabular-nums">
                {formatTokenCount(user.totalMillitokens)} tokens available
              </span>
            </div>
          )}

          {/* Clean open amount input — large unnecessary dark box removed */}
          <div>
            <label
              htmlFor="token-amount-inr"
              className="block font-display text-base sm:text-lg font-medium text-[#141A12] mb-2"
            >
              Enter Amount
            </label>

            <div className="flex items-baseline gap-2 border-b-2 border-black/15 focus-within:border-[#2B74E4] pb-3 transition-colors">
              <span className="font-display text-3xl sm:text-4xl font-semibold text-[#141A12]/50 select-none">
                ₹
              </span>
              <input
                id="token-amount-inr"
                type="number"
                inputMode="numeric"
                min={MIN_PURCHASE_INR}
                max={MAX_PURCHASE_INR}
                step="1"
                value={amountInput}
                onChange={(e) => {
                  setAmountInput(e.target.value);
                  setCheckoutNoticeOpen(false);
                }}
                placeholder="249"
                className="w-full bg-transparent font-display text-4xl sm:text-5xl font-semibold tracking-tight text-[#141A12] tabular-nums placeholder:text-black/20 focus:outline-none"
              />
              <span className="text-xs font-mono text-[#141A12]/55 shrink-0 ml-2">INR</span>
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[#141A12]/60">
              <span>Min ₹{MIN_PURCHASE_INR} · Max ₹{MAX_PURCHASE_INR.toLocaleString('en-IN')}</span>
              <span>Rate: ₹249 = 10 tokens</span>
            </div>

            {/* Quick rupee amount selectors */}
            <div className="mt-4 flex flex-wrap gap-2">
              {QUICK_AMOUNTS.map((amt) => (
                <button
                  key={amt}
                  type="button"
                  onClick={() => {
                    setAmountInput(String(amt));
                    setCheckoutNoticeOpen(false);
                  }}
                  className={`min-h-[38px] rounded-xl px-4 py-1.5 text-xs font-mono font-medium transition-colors cursor-pointer tabular-nums ${
                    Number(amountInput) === amt
                      ? 'bg-[#141A12] text-white'
                      : 'border border-black/12 bg-[#F6F8FC] text-[#141A12] hover:bg-[#EDF2FA]'
                  }`}
                >
                  ₹{amt}
                </button>
              ))}
            </div>
          </div>

          {/* Dynamic Live Token Calculation */}
          <div className="mt-7 rounded-2xl border border-black/[0.07] bg-[#F7F9FC] p-5 sm:p-6">
            {isValid ? (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <p className="text-xs text-[#141A12]/60">You will receive</p>
                  <div className="mt-1 flex items-baseline gap-2.5">
                    <span className="font-display text-4xl sm:text-5xl font-semibold text-[#141A12] tabular-nums">
                      {formattedTokens}
                    </span>
                    <span className="text-base text-[#141A12]/70 font-medium">tokens</span>
                  </div>
                  <p className="mt-1 font-mono text-xs text-[#141A12]/55 tabular-nums">
                    ({parsedAmount} × 10) / 249 = {exactDisplay} tokens
                  </p>
                </div>

                <div className="sm:text-right border-t sm:border-t-0 pt-3 sm:pt-0 border-black/[0.08]">
                  <p className="text-xs text-[#141A12]/60">Estimated Shorts capacity</p>
                  <p className="mt-1 font-display text-2xl font-medium text-[#2B74E4] tabular-nums">
                    Up to {shortsCapacity} Shorts
                  </p>
                  <p className="text-[11px] text-[#141A12]/55">0.2 tokens per Short</p>
                </div>
              </div>
            ) : (
              <div className="text-sm text-red-600">
                Please enter a rupee amount between ₹{MIN_PURCHASE_INR} and ₹{MAX_PURCHASE_INR.toLocaleString('en-IN')}.
              </div>
            )}
          </div>

          {/* Global Black Button Style */}
          <div className="mt-7">
            <button
              type="button"
              disabled={!isValid}
              onClick={handleBuyClick}
              className="btn-clipthat-black w-full text-sm sm:text-base"
            >
              <Coins className="w-5 h-5" aria-hidden="true" />
              <span>Buy Now · ₹{isValid ? parsedAmount : '—'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          {checkoutNoticeOpen && (
            <div
              role="status"
              className="mt-5 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs sm:text-sm text-amber-900 leading-relaxed"
            >
              <div className="flex items-start gap-3">
                <Info className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold text-[#141A12]">
                    {razorpayConfigured
                      ? 'Razorpay gateway keys detected — checkout wiring pending merchant verification.'
                      : 'Razorpay Checkout On Hold'}
                  </p>
                  <p className="mt-1 text-amber-900/85">
                    Online payments via Razorpay are currently on hold until webhook verification is activated. No charge was made and no tokens were added.
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Pricing Guarantees */}
          <div className="mt-7 pt-6 border-t border-black/[0.08] grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs text-[#141A12]/75">
            <div className="flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-[#2B74E4] shrink-0 mt-0.5" />
              <span>No subscriptions or recurring fees</span>
            </div>
            <div className="flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-[#2B74E4] shrink-0 mt-0.5" />
              <span>Exact 0.2 tokens per exported Short</span>
            </div>
            <div className="flex items-start gap-2">
              <ShieldCheck className="w-4 h-4 text-[#2B74E4] shrink-0 mt-0.5" />
              <span>Automatic refunds if jobs fail or cancel</span>
            </div>
          </div>
        </div>

        <div className="mt-6 text-center">
          <Link
            href="/dashboard"
            className="text-xs font-medium text-[#141A12]/70 hover:text-[#141A12] underline underline-offset-4"
          >
            Return to Dashboard
          </Link>
        </div>
      </main>
    </WorkspaceShell>
  );
}
