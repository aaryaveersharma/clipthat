import { NextResponse } from 'next/server';
import {
  checkAdminRateLimit,
  clearAdminRateLimit,
  clearAdminStep1Cookie,
  isAdminAuthConfigured,
  readAdminStep1FromCookies,
  recordAdminFailure,
  setAdminSessionCookie,
  verifyAdminStep2Pin,
} from '@/src/lib/admin-session';
import { assertSameOriginMutation } from '@/src/lib/supabase-store';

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

  const step1 = await readAdminStep1FromCookies();
  if (!step1) {
    return NextResponse.json(
      {
        code: 'STEP1_REQUIRED',
        detail: 'Administrator step-one verification expired. Please enter your password again.',
      },
      { status: 401 }
    );
  }

  const rateCheck = checkAdminRateLimit(request, 'step2');
  if (!rateCheck.allowed) {
    const res = NextResponse.json(
      {
        code: 'LOCKED_OUT',
        detail: `Too many incorrect PIN attempts. Try again in ${rateCheck.retryAfterSec}s.`,
        retryAfterSec: rateCheck.retryAfterSec,
      },
      {
        status: 429,
        headers: { 'Retry-After': String(rateCheck.retryAfterSec) },
      }
    );
    clearAdminStep1Cookie(res, request);
    return res;
  }

  try {
    const body = (await request.json()) as { pin?: string };
    const pin = String(body.pin || '').trim();

    if (!/^\d{4}$/.test(pin)) {
      return NextResponse.json(
        { detail: 'Please enter the 4-digit security PIN.' },
        { status: 400 }
      );
    }

    const valid = verifyAdminStep2Pin(pin);
    if (!valid) {
      const failure = recordAdminFailure(request, 'step2');
      if (failure.locked) {
        const res = NextResponse.json(
          {
            code: 'LOCKED_OUT',
            detail: `Too many incorrect PIN attempts. Please restart administrator verification in ${Math.ceil(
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

      return NextResponse.json(
        { detail: 'Incorrect security PIN. Access was not granted.' },
        { status: 401 }
      );
    }

    clearAdminRateLimit(request, 'step2');
    const res = NextResponse.json(
      {
        ok: true,
        email: step1.email,
        redirectTo: '/admin',
      },
      { status: 200 }
    );
    setAdminSessionCookie(res, request, step1.email);
    return res;
  } catch {
    return NextResponse.json({ detail: 'Invalid PIN verification request.' }, { status: 400 });
  }
}
