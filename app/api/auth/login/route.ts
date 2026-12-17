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
import {
  assertSameOriginMutation,
  ensureProfileForAuthUser,
  getAuthenticatedUserProfile,
  normalizeEmail,
} from '@/src/lib/supabase-store';
import { isSupabaseServerConfigured } from '@/src/lib/supabase/config';
import {
  applySupabaseCookiesToResponse,
  createSupabaseServerClient,
  type PendingSupabaseCookie,
} from '@/src/lib/supabase/server';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  if (!assertSameOriginMutation(request)) {
    return NextResponse.json({ detail: 'Invalid request origin.' }, { status: 403 });
  }

  try {
    const body = (await request.json()) as {
      email?: string;
      password?: string;
      rememberMe?: boolean;
    };
    const email = normalizeEmail(String(body.email || ''));
    const password = String(body.password || '');
    const rememberMe = body.rememberMe !== false;

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 160) {
      return NextResponse.json({ detail: 'Please enter a valid email address.' }, { status: 400 });
    }
    if (!password) {
      return NextResponse.json({ detail: 'Email and password are required.' }, { status: 400 });
    }

    // Two-step Admin Step 1: check server-configured CLIPTHAT_ADMIN_PASSWORD before Supabase Auth.
    // Never authenticates or impersonates the entered email as a Supabase user.
    if (isAdminAuthConfigured()) {
      const rateCheck = checkAdminRateLimit(request, 'step1');
      if (verifyAdminStep1Password(password)) {
        if (!rateCheck.allowed) {
          const lockedRes = NextResponse.json(
            {
              detail: `Too many failed login attempts. Try again in ${rateCheck.retryAfterSec}s.`,
              retryAfterSec: rateCheck.retryAfterSec,
            },
            {
              status: 429,
              headers: { 'Retry-After': String(rateCheck.retryAfterSec) },
            }
          );
          clearAdminStep1Cookie(lockedRes, request);
          return lockedRes;
        }

        clearAdminRateLimit(request, 'step1');
        const res = NextResponse.json(
          {
            ok: true,
            adminStepRequired: true,
            step: 'pin_required',
            email,
          },
          { status: 200 }
        );
        setAdminStep1Cookie(res, request, email);
        return res;
      }
    }

    if (!isSupabaseServerConfigured()) {
      if (isAdminAuthConfigured()) {
        recordAdminFailure(request, 'step1');
      }
      return NextResponse.json(
        {
          code: 'SUPABASE_NOT_CONFIGURED',
          detail:
            'Supabase authentication is not configured on this server yet. Configure NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, and SUPABASE_SERVICE_ROLE_KEY.',
        },
        { status: 503 }
      );
    }

    const pendingCookies: PendingSupabaseCookie[] = [];
    const supabase = await createSupabaseServerClient({
      persistent: rememberMe,
      cookieCollector: pendingCookies,
    });
    if (!supabase) {
      return NextResponse.json({ detail: 'Supabase client unavailable.' }, { status: 503 });
    }

    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error || !data.user) {
      if (isAdminAuthConfigured()) {
        const failure = recordAdminFailure(request, 'step1');
        if (failure.locked) {
          return NextResponse.json(
            {
              detail: `Too many failed login attempts. Try again in ${Math.ceil(
                failure.retryAfterSec / 60
              )} minutes.`,
              retryAfterSec: failure.retryAfterSec,
            },
            {
              status: 429,
              headers: { 'Retry-After': String(failure.retryAfterSec) },
            }
          );
        }
      }
      return NextResponse.json(
        { detail: error?.message || 'Incorrect email or password.' },
        { status: 401 }
      );
    }

    clearAdminRateLimit(request, 'step1');
    await ensureProfileForAuthUser(data.user);
    const userProfile = await getAuthenticatedUserProfile({
      cookieCollector: pendingCookies,
    }).catch(() => null);
    const res = NextResponse.json({ user: userProfile }, { status: 200 });
    applySupabaseCookiesToResponse(res, pendingCookies);
    return res;
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to sign in.';
    return NextResponse.json({ detail: msg }, { status: 401 });
  }
}
