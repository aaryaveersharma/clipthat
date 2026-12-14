import { NextResponse } from 'next/server';
import {
  claimReferralForUser,
  ensureProfileForAuthUser,
} from '@/src/lib/supabase-store';
import {
  REFERRAL_COOKIE_NAME,
  resolveAppOrigin,
  sanitizeNextPath,
} from '@/src/lib/google-oauth';
import {
  applySupabaseCookiesToResponse,
  createSupabaseServerClient,
  type PendingSupabaseCookie,
} from '@/src/lib/supabase/server';

export const dynamic = 'force-dynamic';

function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get('cookie') || '';
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() === name) {
      return decodeURIComponent(part.slice(eq + 1).trim());
    }
  }
  return null;
}

export async function GET(request: Request) {
  const origin = resolveAppOrigin(request);
  const url = new URL(request.url);
  const code = url.searchParams.get('code');
  const nextPath = sanitizeNextPath(url.searchParams.get('next'));
  const refParam = (url.searchParams.get('ref') || readCookie(request, REFERRAL_COOKIE_NAME) || '')
    .trim()
    .toUpperCase();

  if (!code) {
    const fail = new URL('/auth', origin);
    fail.searchParams.set('next', nextPath);
    fail.searchParams.set('error', url.searchParams.get('error_description') || 'Missing OAuth verification code.');
    return NextResponse.redirect(fail);
  }

  const pendingCookies: PendingSupabaseCookie[] = [];
  const supabase = await createSupabaseServerClient({
    persistent: true,
    cookieCollector: pendingCookies,
  });
  if (!supabase) {
    const fail = new URL('/auth', origin);
    fail.searchParams.set('error', 'Supabase authentication is not configured on this server.');
    return NextResponse.redirect(fail);
  }

  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  if (error || !data.user) {
    const fail = new URL('/auth', origin);
    fail.searchParams.set('next', nextPath);
    fail.searchParams.set('error', error?.message || 'Unable to verify authentication session.');
    return NextResponse.redirect(fail);
  }

  try {
    await ensureProfileForAuthUser(data.user);
    if (refParam) {
      await claimReferralForUser({ userId: data.user.id, referralCode: refParam });
    }
  } catch (err) {
    console.error('[AUTH_CALLBACK_PROFILE_ERR]', err);
  }

  const res = NextResponse.redirect(new URL(nextPath, origin));
  applySupabaseCookiesToResponse(res, pendingCookies);
  res.cookies.set(REFERRAL_COOKIE_NAME, '', {
    path: '/',
    maxAge: 0,
    httpOnly: true,
    sameSite: 'lax',
  });
  return res;
}
