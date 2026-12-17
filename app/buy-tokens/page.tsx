'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, CheckCircle2, Coins, Globe2, Info, ShieldCheck } from 'lucide-react';
import {
  formatTokenCount,
  INR_PER_TEN_TOKENS,
  inrToMillitokens,
  MAX_PURCHASE_INR,
  MILLITOKENS_PER_SHORT,
  MIN_PURCHASE_INR,
  TOKENS_PER_BUNDLE,
} from '@/src/shared/clipthat-config';
import {
  convertInrToLocal,
  convertLocalToInr,
  formatCurrencyAmount,
  type CurrencyContext,
} from '@/src/lib/currency';
import { useAuth } from '@/src/components/AuthProvider';
import { WorkspaceShell } from '@/src/components/WorkspaceShell';
import { BuyTokensBalanceSkeleton } from '@/src/components/skeletons/PageSkeletons';
import { SkeletonButton } from '@/src/components/skeletons/SkeletonPrimitives';

const QUICK_AMOUNTS_INR = [99, 249, 498, 999, 2490];

export default function BuyTokensPage() {
  const { user, loading: authLoading } = useAuth();
  const [amountInput, setAmountInput] = useState('249');
  const [exactQuickInr, setExactQuickInr] = useState<number | null>(249);
  const [currencyCtx, setCurrencyCtx] = useState<CurrencyContext | null>(null);
  const [currencyLoading, setCurrencyLoading] = useState(true);
  const [displayMode, setDisplayMode] = useState<'local' | 'inr'>('local');
  const [razorpayConfigured, setRazorpayConfigured] = useState(false);
  const [checkoutNoticeOpen, setCheckoutNoticeOpen] = useState(false);

  // Automatically detect visitor country & local currency on arrival
  useEffect(() => {
    let active = true;
    fetch('/api/currency/context', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: (CurrencyContext & { ok?: boolean }) | null) => {
        if (!active || !data || !data.currencyCode) return;
        setCurrencyCtx(data);
        if (data.currencyCode !== 'INR') {
          const initialLocal = convertInrToLocal(
            INR_PER_TEN_TOKENS,
            data.rateInrToLocal,
            data.decimals
          );
          setAmountInput(
            data.decimals > 0 ? initialLocal.toFixed(data.decimals) : String(initialLocal)
          );
          setExactQuickInr(INR_PER_TEN_TOKENS);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setCurrencyLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const showLocalCurrency = Boolean(
    currencyCtx && currencyCtx.currencyCode !== 'INR' && displayMode === 'local'
  );
  const activeCurrencyCode = showLocalCurrency ? currencyCtx!.currencyCode : 'INR';
  const activeSymbol = showLocalCurrency ? currencyCtx!.currencySymbol : '₹';
  const activeLocale = showLocalCurrency ? currencyCtx!.locale : 'en-IN';
  const activeDecimals = showLocalCurrency ? currencyCtx!.decimals : 0;

  // Derive effective INR settlement amount accurately without losing quick-pick precision
  const { effectiveInr, parsedInput } = useMemo(() => {
    const raw = Number(amountInput);
    if (!Number.isFinite(raw) || raw <= 0) {
      return { effectiveInr: 0, parsedInput: 0 };
    }
    if (!showLocalCurrency || !currencyCtx) {
      return { effectiveInr: Math.round(raw), parsedInput: raw };
    }
    if (exactQuickInr !== null) {
      return { effectiveInr: exactQuickInr, parsedInput: raw };
    }
    return {
      effectiveInr: convertLocalToInr(raw, currencyCtx.rateInrToLocal),
      parsedInput: raw,
    };
  }, [amountInput, showLocalCurrency, currencyCtx, exactQuickInr]);

  const isValid =
    Number.isFinite(effectiveInr) &&
    effectiveInr >= MIN_PURCHASE_INR &&
    effectiveInr <= MAX_PURCHASE_INR;

  const calculatedMillitokens = isValid ? inrToMillitokens(effectiveInr) : 0;
  const formattedTokens = formatTokenCount(calculatedMillitokens);
  const exactDisplay = isValid
    ? ((effectiveInr * TOKENS_PER_BUNDLE) / INR_PER_TEN_TOKENS).toFixed(2)
    : '0.00';
  const shortsCapacity = Math.floor(calculatedMillitokens / MILLITOKENS_PER_SHORT);

  const minDisplay = showLocalCurrency && currencyCtx
    ? formatCurrencyAmount(
        convertInrToLocal(MIN_PURCHASE_INR, currencyCtx.rateInrToLocal, currencyCtx.decimals),
        currencyCtx.currencyCode,
        currencyCtx.locale,
        currencyCtx.decimals
      )
    : `₹${MIN_PURCHASE_INR}`;
  const maxDisplay = showLocalCurrency && currencyCtx
    ? formatCurrencyAmount(
        convertInrToLocal(MAX_PURCHASE_INR, currencyCtx.rateInrToLocal, currencyCtx.decimals),
        currencyCtx.currencyCode,
        currencyCtx.locale,
        currencyCtx.decimals
      )
    : `₹${MAX_PURCHASE_INR.toLocaleString('en-IN')}`;
  const bundleDisplay = showLocalCurrency && currencyCtx
    ? formatCurrencyAmount(
        currencyCtx.bundlePriceLocal,
        currencyCtx.currencyCode,
        currencyCtx.locale,
        currencyCtx.decimals
      )
    : `₹${INR_PER_TEN_TOKENS}`;

  useEffect(() => {
    if (!isValid) return;
    fetch(`/api/tokens/quote?amount=${encodeURIComponent(String(effectiveInr))}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { razorpayConfigured?: boolean } | null) => {
        if (data && typeof data.razorpayConfigured === 'boolean') {
          setRazorpayConfigured(data.razorpayConfigured);
        }
      })
      .catch(() => {});
  }, [effectiveInr, isValid]);

  const handleToggleCurrency = (target: 'local' | 'inr') => {
    if (!currencyCtx || currencyCtx.currencyCode === 'INR') return;
    setDisplayMode(target);
    const baseInr = isValid ? effectiveInr : INR_PER_TEN_TOKENS;
    setExactQuickInr(baseInr);
    if (target === 'local') {
      const converted = convertInrToLocal(
        baseInr,
        currencyCtx.rateInrToLocal,
        currencyCtx.decimals
      );
      setAmountInput(
        currencyCtx.decimals > 0 ? converted.toFixed(currencyCtx.decimals) : String(converted)
      );
    } else {
      setAmountInput(String(baseInr));
    }
    setCheckoutNoticeOpen(false);
  };

  const handleQuickSelect = (inrAmt: number) => {
    setExactQuickInr(inrAmt);
    if (showLocalCurrency && currencyCtx) {
      const localAmt = convertInrToLocal(
        inrAmt,
        currencyCtx.rateInrToLocal,
        currencyCtx.decimals
      );
      setAmountInput(
        currencyCtx.decimals > 0 ? localAmt.toFixed(currencyCtx.decimals) : String(localAmt)
      );
    } else {
      setAmountInput(String(inrAmt));
    }
    setCheckoutNoticeOpen(false);
  };

  const handleBuyClick = () => {
    if (!isValid) return;
    setCheckoutNoticeOpen(true);
  };

  const primaryAmountLabel = isValid
    ? showLocalCurrency
      ? `${formatCurrencyAmount(parsedInput, activeCurrencyCode, activeLocale, activeDecimals)} (~₹${effectiveInr.toLocaleString('en-IN')})`
      : `₹${effectiveInr.toLocaleString('en-IN')}`
    : '—';

  return (
    <WorkspaceShell>
      <main className="flex-1 mx-auto w-full max-w-[800px] px-4 sm:px-6 py-10 sm:py-14">
        <div className="text-center text-white mb-8 sm:mb-10">
          <h1 className="font-display text-3xl sm:text-5xl font-medium tracking-[-0.028em] text-balance drop-shadow-[0_2px_14px_rgba(12,24,60,0.2)]">
            Top up tokens as you go
          </h1>
          <p className="mt-3 text-sm sm:text-base text-white/90 max-w-xl mx-auto leading-relaxed">
            {showLocalCurrency && currencyCtx ? (
              <>
                No subscriptions. {bundleDisplay} (~₹{INR_PER_TEN_TOKENS} INR) equals 10 tokens (generates 50 vertical Shorts at 0.2 tokens per Short).
              </>
            ) : (
              <>
                No subscriptions. ₹249 equals 10 tokens (generates 50 vertical Shorts at 0.2 tokens per Short).
              </>
            )}
          </p>
        </div>

        <div className="rounded-[4px] bg-white border border-black/[0.1] p-6 sm:p-9 text-[#141A12] shadow-[0_24px_70px_rgba(16,36,78,0.12)]">
          {authLoading ? (
            <BuyTokensBalanceSkeleton />
          ) : user ? (
            <div className="skeleton-fade-in mb-6 flex flex-wrap items-center justify-between gap-3 pb-5 border-b border-black/[0.07] text-xs">
              <span className="text-[#141A12]/65">Current Account Balance</span>
              <span className="font-mono text-sm font-semibold text-[#141A12] tabular-nums">
                {formatTokenCount(user.totalMillitokens)} tokens available
              </span>
            </div>
          ) : null}

          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <label
                htmlFor="token-amount-input"
                className="block font-display text-base sm:text-lg font-medium text-[#141A12]"
              >
                Enter Amount
              </label>

              {currencyLoading ? (
                <SkeletonButton delayMs={80} className="h-7 w-32 rounded-xl" />
              ) : currencyCtx && currencyCtx.currencyCode !== 'INR' ? (
                <div className="skeleton-fade-in inline-flex items-center gap-1 rounded-xl border border-black/10 bg-[#F6F8FC] p-0.5 text-[11px] font-mono">
                  <button
                    type="button"
                    onClick={() => handleToggleCurrency('local')}
                    className={`px-2.5 py-1 rounded-lg transition-colors cursor-pointer inline-flex items-center gap-1 ${
                      displayMode === 'local'
                        ? 'bg-[#141A12] text-white'
                        : 'text-[#141A12]/70 hover:text-[#141A12]'
                    }`}
                  >
                    <Globe2 className="w-3 h-3" />
                    <span>
                      {currencyCtx.currencyCode} ({currencyCtx.countryCode})
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleCurrency('inr')}
                    className={`px-2.5 py-1 rounded-lg transition-colors cursor-pointer ${
                      displayMode === 'inr'
                        ? 'bg-[#141A12] text-white'
                        : 'text-[#141A12]/70 hover:text-[#141A12]'
                    }`}
                  >
                    INR (₹)
                  </button>
                </div>
              ) : null}
            </div>

            <div className="flex items-baseline gap-2 border-b-2 border-black/15 focus-within:border-[#2B74E4] pb-3 transition-colors">
              <span className="font-display text-3xl sm:text-4xl font-semibold text-[#141A12]/50 select-none">
                {activeSymbol}
              </span>
              <input
                id="token-amount-input"
                type="number"
                inputMode="decimal"
                step={activeDecimals > 0 ? '0.01' : '1'}
                value={amountInput}
                onChange={(e) => {
                  setExactQuickInr(null);
                  setAmountInput(e.target.value);
                  setCheckoutNoticeOpen(false);
                }}
                placeholder={showLocalCurrency ? bundleDisplay : '249'}
                className="w-full bg-transparent font-display text-4xl sm:text-5xl font-semibold tracking-tight text-[#141A12] tabular-nums placeholder:text-black/20 focus:outline-none"
              />
              <span className="text-xs font-mono text-[#141A12]/55 shrink-0 ml-2">
                {activeCurrencyCode}
              </span>
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[#141A12]/60">
              <span>
                Min {minDisplay}
                {showLocalCurrency ? ` (₹${MIN_PURCHASE_INR})` : ''} · Max {maxDisplay}
                {showLocalCurrency ? ` (₹${MAX_PURCHASE_INR.toLocaleString('en-IN')})` : ''}
              </span>
              <span>
                Rate: {bundleDisplay}
                {showLocalCurrency ? ` (~₹${INR_PER_TEN_TOKENS})` : ''} = 10 tokens
              </span>
            </div>

            {showLocalCurrency && isValid && (
              <p className="mt-1.5 text-[11px] font-mono text-[#2B74E4]">
                Live equivalent: ₹{effectiveInr.toLocaleString('en-IN')} INR base · settlement calculated in INR (₹249 = 10 tokens)
              </p>
            )}

            {/* Quick amount selectors */}
            <div className="mt-4 flex flex-wrap gap-2">
              {QUICK_AMOUNTS_INR.map((amtInr) => {
                const label =
                  showLocalCurrency && currencyCtx
                    ? formatCurrencyAmount(
                        convertInrToLocal(
                          amtInr,
                          currencyCtx.rateInrToLocal,
                          currencyCtx.decimals
                        ),
                        currencyCtx.currencyCode,
                        currencyCtx.locale,
                        currencyCtx.decimals
                      )
                    : `₹${amtInr}`;
                const selected = effectiveInr === amtInr;
                return (
                  <button
                    key={amtInr}
                    type="button"
                    onClick={() => handleQuickSelect(amtInr)}
                    className={`min-h-[38px] rounded-xl px-4 py-1.5 text-xs font-mono font-medium transition-colors cursor-pointer tabular-nums ${
                      selected
                        ? 'bg-[#141A12] text-white'
                        : 'border border-black/12 bg-[#F6F8FC] text-[#141A12] hover:bg-[#EDF2FA]'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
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
                    (₹{effectiveInr} × 10) / 249 = {exactDisplay} tokens
                  </p>
                </div>

                <div className="sm:text-right border-t sm:border-t-0 pt-3 sm:pt-0 border-black/[0.08]">
                  <p className="font-display text-2xl font-semibold text-[#141A12] tabular-nums">
                    {formattedTokens} {formattedTokens === '1' ? 'token' : 'tokens'}
                  </p>
                  <p className="mt-0.5 font-display text-2xl font-semibold text-[#2B74E4] tabular-nums">
                    {shortsCapacity} {shortsCapacity === 1 ? 'Short' : 'Shorts'}
                  </p>
                  <p className="mt-0.5 text-[11px] text-[#141A12]/55">0.2 tokens per Short</p>
                </div>
              </div>
            ) : (
              <div className="text-sm text-red-600">
                Please enter an amount between {minDisplay} and {maxDisplay} (₹{MIN_PURCHASE_INR}–₹
                {MAX_PURCHASE_INR.toLocaleString('en-IN')} INR).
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
              <span>Buy Now · {primaryAmountLabel}</span>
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
                    Online payments via Razorpay are currently on hold until webhook verification is activated. Base checkout settles in INR (₹{effectiveInr.toLocaleString('en-IN')}). No charge was made and no tokens were added.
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
