import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { attachSessionCookie } from '@/src/lib/auth-http';
import { createSessionToken, upsertGoogleUser } from '@/src/lib/clipthat-store';

export const OAUTH_NONCE_COOKIE = 'clipthat_oauth_nonce';

export function resolveAppOrigin(request: Request): string {
  const appUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (appUrl) return appUrl;
  const proto = (request.headers.get('x-forwarded-proto') || 'https').split(',')[0].trim();
  const host = (
    request.headers.get('x-forwarded-host') ||
    request.headers.get('host') ||
    'localhost:3000'
  )
    .split(',')[0]
    .trim();
  return `${proto}://${host}`;
}

export function resolveGoogleRedirectUri(request: Request): string {
  const explicit = (process.env.GOOGLE_REDIRECT_URI || '').trim();
  if (explicit) return explicit;
  return `${resolveAppOrigin(request)}/auth/google/callback`;
}

export function sanitizeNextPath(rawNext: string | null | undefined): string {
  if (!rawNext || typeof rawNext !== 'string') return '/dashboard';
  const trimmed = rawNext.trim();
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }
  return '/dashboard';
}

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

export function startGoogleOAuthRedirect(request: Request): NextResponse {
  const clientId = (process.env.GOOGLE_CLIENT_ID || '').trim();
  const clientSecret = (process.env.GOOGLE_CLIENT_SECRET || '').trim();
  const origin = resolveAppOrigin(request);
  const url = new URL(request.url);
  const safeNext = sanitizeNextPath(url.searchParams.get('next'));

  if (!clientId || !clientSecret) {
    const errUrl = new URL('/auth', origin);
    errUrl.searchParams.set('next', safeNext);
    errUrl.searchParams.set(
      'error',
      'Google sign-in is not yet connected (missing GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET). Please sign in or create an account with email and password.'
    );
    return NextResponse.redirect(errUrl);
  }

  const redirectUri = resolveGoogleRedirectUri(request);
  const nonce = crypto.randomBytes(16).toString('hex');
  const statePayload = Buffer.from(
    JSON.stringify({ nonce, next: safeNext }),
    'utf-8'
  ).toString('base64url');

  const googleUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  googleUrl.searchParams.set('client_id', clientId);
  googleUrl.searchParams.set('redirect_uri', redirectUri);
  googleUrl.searchParams.set('response_type', 'code');
  googleUrl.searchParams.set('scope', 'openid email profile');
  googleUrl.searchParams.set('access_type', 'online');
  googleUrl.searchParams.set('prompt', 'select_account');
  googleUrl.searchParams.set('state', statePayload);

  const res = NextResponse.redirect(googleUrl);
  const isHttps = origin.startsWith('https://');
  // Top-level OAuth navigation returns via GET; SameSite=Lax + Secure ensures reliable delivery across all browsers
  res.headers.append(
    'Set-Cookie',
    [
      `${OAUTH_NONCE_COOKIE}=${nonce}`,
      'Path=/',
      'Max-Age=600',
      'HttpOnly',
      ...(isHttps ? ['Secure', 'SameSite=Lax'] : ['SameSite=Lax']),
    ].join('; ')
  );
  return res;
}

export async function handleGoogleOAuthCallback(request: Request): Promise<NextResponse> {
  const origin = resolveAppOrigin(request);
  const url = new URL(request.url);
  const oauthError = url.searchParams.get('error');
  const code = url.searchParams.get('code') || '';
  const stateParam = url.searchParams.get('state') || '';

  let nextPath = '/dashboard';
  let expectedNonce = '';
  try {
    const parsedState = JSON.parse(
      Buffer.from(stateParam, 'base64url').toString('utf-8')
    ) as { nonce?: string; next?: string };
    expectedNonce = parsedState.nonce || '';
    nextPath = sanitizeNextPath(parsedState.next);
  } catch {
    // Handled by nonce verification below
  }

  if (oauthError) {
    const fail = new URL('/auth', origin);
    fail.searchParams.set('next', nextPath);
    fail.searchParams.set('error', 'Google sign-in was cancelled or denied.');
    return NextResponse.redirect(fail);
  }

  const cookieNonce = readCookie(request, OAUTH_NONCE_COOKIE);
  if (!code || !expectedNonce || !cookieNonce || expectedNonce !== cookieNonce) {
    const fail = new URL('/auth', origin);
    fail.searchParams.set('next', nextPath);
    fail.searchParams.set('error', 'Google authentication state expired or was cancelled.');
    return NextResponse.redirect(fail);
  }

  const clientId = (process.env.GOOGLE_CLIENT_ID || '').trim();
  const clientSecret = (process.env.GOOGLE_CLIENT_SECRET || '').trim();
  if (!clientId || !clientSecret) {
    const fail = new URL('/auth', origin);
    fail.searchParams.set('next', nextPath);
    fail.searchParams.set('error', 'Google OAuth credentials are not configured on the server.');
    return NextResponse.redirect(fail);
  }

  const redirectUri = resolveGoogleRedirectUri(request);

  try {
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      }).toString(),
    });
    if (!tokenRes.ok) {
      const errBody = await tokenRes.text().catch(() => '');
      throw new Error(
        `Failed to exchange Google authorization code (${tokenRes.status}). ${errBody.slice(0, 120)}`
      );
    }
    const tokenData = (await tokenRes.json()) as { access_token?: string };
    if (!tokenData.access_token) {
      throw new Error('Missing access token from Google.');
    }

    const profileRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    });
    if (!profileRes.ok) {
      throw new Error('Unable to fetch Google account profile.');
    }
    const profile = (await profileRes.json()) as {
      sub?: string;
      email?: string;
      email_verified?: boolean;
      name?: string;
      picture?: string;
    };
    if (!profile.sub || !profile.email || profile.email_verified === false) {
      throw new Error('Google account does not expose a verified email address.');
    }

    const user = upsertGoogleUser({
      googleSub: profile.sub,
      email: profile.email,
      name: profile.name || profile.email.split('@')[0] || 'Creator',
      avatarUrl: profile.picture || null,
    });
    const sessionToken = createSessionToken(user.id);
    const res = NextResponse.redirect(new URL(nextPath, origin));
    attachSessionCookie(request, res, sessionToken);

    // Clear temporary nonce cookie
    const isHttps = origin.startsWith('https://');
    res.headers.append(
      'Set-Cookie',
      [
        `${OAUTH_NONCE_COOKIE}=`,
        'Path=/',
        'Max-Age=0',
        'HttpOnly',
        ...(isHttps ? ['Secure', 'SameSite=Lax'] : ['SameSite=Lax']),
      ].join('; ')
    );
    return res;
  } catch (err) {
    const fail = new URL('/auth', origin);
    fail.searchParams.set('next', nextPath);
    fail.searchParams.set(
      'error',
      err instanceof Error ? err.message : 'Google sign-in could not be completed.'
    );
    return NextResponse.redirect(fail);
  }
}
