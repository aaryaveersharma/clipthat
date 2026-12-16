import { NextResponse } from 'next/server';
import {
  formatTokenCount,
  INR_PER_TEN_TOKENS,
  inrToMillitokens,
  MAX_PURCHASE_INR,
  MILLITOKENS_PER_SHORT,
  MIN_PURCHASE_INR,
  TOKENS_PER_BUNDLE,
} from '@/src/shared/clipthat-config';
import { convertInrToLocal, resolveCurrencyContext } from '@/src/lib/currency';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const url = new URL(request.url);
  const rawAmount = url.searchParams.get('amount') || '249';
  const amount = Number(rawAmount);

  if (!Number.isFinite(amount) || amount < MIN_PURCHASE_INR || amount > MAX_PURCHASE_INR) {
    return NextResponse.json(
      {
        valid: false,
        detail: `Enter a rupee amount between ₹${MIN_PURCHASE_INR} and ₹${MAX_PURCHASE_INR.toLocaleString('en-IN')}.`,
        minInr: MIN_PURCHASE_INR,
        maxInr: MAX_PURCHASE_INR,
        rateInr: INR_PER_TEN_TOKENS,
        rateTokens: TOKENS_PER_BUNDLE,
      },
      { status: 400 }
    );
  }

  const millitokens = inrToMillitokens(amount);
  const estimatedShorts = Math.floor(millitokens / MILLITOKENS_PER_SHORT);
  const currencyCtx = await resolveCurrencyContext(request.headers);
  const displayAmountLocal = convertInrToLocal(
    amount,
    currencyCtx.rateInrToLocal,
    currencyCtx.decimals
  );

  return NextResponse.json({
    valid: true,
    amountInr: amount,
    millitokens,
    tokensFormatted: formatTokenCount(millitokens),
    tokensExact: Number((millitokens / 1000).toFixed(4)),
    estimatedShorts,
    razorpayConfigured: Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET),
    rateInr: INR_PER_TEN_TOKENS,
    rateTokens: TOKENS_PER_BUNDLE,
    currency: {
      countryCode: currencyCtx.countryCode,
      currencyCode: currencyCtx.currencyCode,
      currencySymbol: currencyCtx.currencySymbol,
      locale: currencyCtx.locale,
      rateInrToLocal: currencyCtx.rateInrToLocal,
      displayAmountLocal,
      bundlePriceLocal: currencyCtx.bundlePriceLocal,
    },
  });
}
