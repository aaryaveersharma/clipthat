import { NextResponse } from 'next/server';
import {
  checkAdminRateLimit,
  clearAdminRateLimit,
  clearAdminStep1Cookie,
  isAdminAuthConfigured,
  recordAdminFailure,
  setAdminStep1Cookie,
  verifyAdminStep1Password,
} from '@/src/lib/admin-session';
import { assertSameOriginMutation, normalizeEmail } from '@/src/lib/supabase-store';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  if (!assertSameOriginMutation(request)) {
    return NextResponse.json({ detail: 'Invalid request origin.' }, { status: 403 });
  }

  if (!isAdminAuthConfigured()) {
    return NextResponse.json(
      { detail: 'Administrator verification is not configured on this server yet.' },
      { status: 503 }
    );
  }

  const rateCheck = checkAdminRateLimit(request, 'step1');
  if (!rateCheck.allowed) {
    return NextResponse.json(
      {
        detail: `Too many failed administrator login attempts. Try again in ${rateCheck.retryAfterSec}s.`,
        retryAfterSec: rateCheck.retryAfterSec,
      },
      {
        status: 429,
        headers: { 'Retry-After': String(rateCheck.retryAfterSec) },
      }
    );
  }

  try {
    const body = (await request.json()) as { email?: string; password?: string };
    const email = normalizeEmail(String(body.email || ''));
    const password = String(body.password || '');

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 160) {
      return NextResponse.json(
        { detail: 'Please enter a valid administrator email identifier.' },
        { status: 400 }
      );
    }

    if (!password) {
      return NextResponse.json(
        { detail: 'Administrator password is required.' },
        { status: 400 }
      );
    }

    // Identifier-only verification against server env password; NEVER authenticates or impersonates a Supabase user.
    const valid = verifyAdminStep1Password(password);
    if (!valid) {
      const failure = recordAdminFailure(request, 'step1');
      if (failure.locked) {
        const res = NextResponse.json(
          {
            detail: `Too many failed administrator login attempts. Locked for ${Math.ceil(
              failure.retryAfterSec / 60
            )} minutes.`,
            retryAfterSec: failure.retryAfterSec,
          },
          {
            status: 429,
            headers: { 'Retry-After': String(failure.retryAfterSec) },
          }
        );
        clearAdminStep1Cookie(res, request);
        return res;
      }

      const res = NextResponse.json(
        { detail: 'Incorrect administrator email or password.' },
        { status: 401 }
      );
      clearAdminStep1Cookie(res, request);
      return res;
    }

    clearAdminRateLimit(request, 'step1');
    const res = NextResponse.json(
      {
        ok: true,
        step: 'pin_required',
        email,
      },
      { status: 200 }
    );
    setAdminStep1Cookie(res, request, email);
    return res;
  } catch {
    return NextResponse.json({ detail: 'Invalid administrator login request.' }, { status: 400 });
  }
}
