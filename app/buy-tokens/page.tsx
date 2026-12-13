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
import { WorkspaceHeader } from '@/src/components/WorkspaceHeader';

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
    <div className="sandy-green-only-canvas relative min-h-screen text-[#141A12] overflow-x-clip">
      <div aria-hidden="true" className="grain-texture pointer-events-none absolute inset-0 opacity-32" />

      <div className="relative z-10 min-h-screen flex flex-col">
        <WorkspaceHeader tone="green" />

        <main className="flex-1 mx-auto w-full max-w-[820px] px-4 sm:px-6 py-10 sm:py-16">
          <div className="text-center text-white mb-8 sm:mb-10">
            <h1 className="font-display text-3xl sm:text-5xl font-medium tracking-[-0.028em] text-balance drop-shadow-[0_2px_14px_rgba(14,22,12,0.22)]">
              Top up tokens as you go
            </h1>
            <p className="mt-3 text-sm sm:text-base text-white/88 max-w-xl mx-auto leading-relaxed">
              No subscriptions. ₹249 equals 10 tokens (up to 50 vertical Shorts at 0.2 tokens per Short).
            </p>
          </div>

          <div className="rounded-[28px] bg-[#151814]/94 border border-white/16 p-6 sm:p-9 text-white shadow-[0_28px_70px_rgba(14,22,12,0.34)]">
            {user && (
              <div className="mb-6 flex flex-wrap items-center justify-between gap-3 pb-5 border-b border-white/10 text-xs">
                <span className="text-neutral-400">Current Account Balance</span>
                <span className="font-mono text-sm font-semibold text-white tabular-nums">
                  {formatTokenCount(user.totalMillitokens)} tokens available
                </span>
              </div>
            )}

            {/* Large Prominent "Enter Amount" Field */}
            <div>
              <label
                htmlFor="token-amount-inr"
                className="block font-display text-base sm:text-lg font-medium text-white mb-3"
              >
                Enter Amount
              </label>

              <div className="relative flex items-center rounded-2xl border border-white/20 bg-black/75 focus-within:border-white/55 px-5 py-4 transition-colors">
                <span className="font-display text-2xl sm:text-4xl font-semibold text-neutral-400 mr-3 select-none">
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
                  className="w-full bg-transparent font-display text-3xl sm:text-5xl font-semibold tracking-tight text-white tabular-nums placeholder:text-neutral-700 focus:outline-none"
                />
                <span className="text-xs font-mono text-neutral-400 shrink-0 ml-3">INR</span>
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-neutral-400">
                <span>Min ₹{MIN_PURCHASE_INR} · Max ₹{MAX_PURCHASE_INR.toLocaleString('en-IN')}</span>
                <span>Rate: ₹249 = 10 tokens</span>
              </div>

              {/* Quick rupee amount buttons */}
              <div className="mt-4 flex flex-wrap gap-2">
                {QUICK_AMOUNTS.map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => {
                      setAmountInput(String(amt));
                      setCheckoutNoticeOpen(false);
                    }}
                    className={`min-h-[38px] rounded-full px-4 py-1.5 text-xs font-mono font-medium transition-colors cursor-pointer tabular-nums ${
                      Number(amountInput) === amt
                        ? 'bg-white text-black'
                        : 'border border-white/15 bg-white/[0.05] text-white/85 hover:bg-white/[0.12]'
                    }`}
                  >
                    ₹{amt}
                  </button>
                ))}
              </div>
            </div>

            {/* Dynamic Live Token Calculation */}
            <div className="mt-7 rounded-2xl border border-white/12 bg-white/[0.04] p-5 sm:p-6">
              {isValid ? (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <p className="text-xs text-neutral-400">You will receive</p>
                    <div className="mt-1 flex items-baseline gap-2.5">
                      <span className="font-display text-4xl sm:text-5xl font-semibold text-white tabular-nums">
                        {formattedTokens}
                      </span>
                      <span className="text-base text-neutral-300 font-medium">tokens</span>
                    </div>
                    <p className="mt-1 font-mono text-xs text-neutral-400 tabular-nums">
                      Exact calculation: ({parsedAmount} × 10) / 249 = {exactDisplay} tokens
                    </p>
                  </div>

                  <div className="sm:text-right border-t sm:border-t-0 pt-3 sm:pt-0 border-white/10">
                    <p className="text-xs text-neutral-400">Estimated Shorts capacity</p>
                    <p className="mt-1 font-display text-2xl font-medium text-[#DDEEA8] tabular-nums">
                      Up to {shortsCapacity} Shorts
                    </p>
                    <p className="text-[11px] text-neutral-500">0.2 tokens per Short</p>
                  </div>
                </div>
              ) : (
                <div className="text-sm text-red-300">
                  Please enter a rupee amount between ₹{MIN_PURCHASE_INR} and ₹{MAX_PURCHASE_INR.toLocaleString('en-IN')}.
                </div>
              )}
            </div>

            {/* Prominent Buy Now Action (Razorpay integration clearly separated) */}
            <div className="mt-7">
              <button
                type="button"
                disabled={!isValid}
                onClick={handleBuyClick}
                className="w-full min-h-[54px] rounded-2xl bg-white text-black hover:bg-neutral-200 disabled:bg-white/15 disabled:text-white/40 font-display text-base font-semibold flex items-center justify-center gap-2.5 transition-colors cursor-pointer disabled:cursor-not-allowed"
              >
                <Coins className="w-5 h-5" aria-hidden="true" />
                <span>Buy Now · ₹{isValid ? parsedAmount : '—'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>

            {/* Separated Razorpay Readiness Notice (Zero Fake Payment / Zero False Balance Credit) */}
            {checkoutNoticeOpen && (
              <div
                role="status"
                className="mt-5 rounded-2xl border border-amber-400/30 bg-amber-500/10 p-4 text-xs sm:text-sm text-amber-100 leading-relaxed"
              >
                <div className="flex items-start gap-3">
                  <Info className="w-5 h-5 text-amber-300 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-medium text-white">
                      {razorpayConfigured
                        ? 'Razorpay gateway keys detected — checkout wiring pending merchant verification.'
                        : 'Razorpay Checkout Integration Pending'}
                    </p>
                    <p className="mt-1 text-amber-100/85">
                      Online payment processing via Razorpay will be enabled in the billing release. No payment was collected and no tokens were added from this test button.
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* Pricing Guarantees */}
            <div className="mt-7 pt-6 border-t border-white/10 grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs text-neutral-300">
              <div className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#DDEEA8] shrink-0 mt-0.5" />
                <span>No subscriptions or recurring fees</span>
              </div>
              <div className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#DDEEA8] shrink-0 mt-0.5" />
                <span>Exact 0.2 tokens per exported Short</span>
              </div>
              <div className="flex items-start gap-2">
                <ShieldCheck className="w-4 h-4 text-[#DDEEA8] shrink-0 mt-0.5" />
                <span>Automatic token refunds if jobs fail or cancel</span>
              </div>
            </div>
          </div>

          <div className="mt-6 text-center">
            <Link
              href="/dashboard"
              className="text-xs font-medium text-white/90 hover:text-white underline underline-offset-4"
            >
              Return to Dashboard
            </Link>
          </div>
        </main>
      </div>
    </div>
  );
}
