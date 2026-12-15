import crypto from 'node:crypto';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';
import {
  claimReferralForUser,
  ensureProfileForAuthUser,
  normalizeEmail,
} from '@/src/lib/supabase-store';
import { getSupabaseAdminClient, SupabaseNotConfiguredError } from '@/src/lib/supabase/admin';
import { getSupabasePublicConfig } from '@/src/lib/supabase/config';
import {
  applySupabaseCookiesToResponse,
  createSupabaseServerClient,
  type PendingSupabaseCookie,
} from '@/src/lib/supabase/server';

export const OAUTH_NONCE_COOKIE = 'clipthat_oauth_nonce';
export const REFERRAL_COOKIE_NAME = 'clipthat_ref_code';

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
  if (
    trimmed.startsWith('/') &&
    !trimmed.startsWith('//') &&
    trimmed !== '/' &&
    !trimmed.startsWith('/settings') &&
    !trimmed.startsWith('/auth') &&
    !trimmed.startsWith('/signup')
  ) {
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

export async function startGoogleOAuthRedirect(request: Request): Promise<NextResponse> {
  const origin = resolveAppOrigin(request);
  const url = new URL(request.url);
  const safeNext = sanitizeNextPath(url.searchParams.get('next'));
  const refCode = (url.searchParams.get('ref') || readCookie(request, REFERRAL_COOKIE_NAME) || '')
    .trim()
    .toUpperCase();

  const supaConfig = getSupabasePublicConfig();
  if (!supaConfig.configured) {
    const errUrl = new URL('/auth', origin);
    errUrl.searchParams.set('next', safeNext);
    errUrl.searchParams.set(
      'error',
      'Supabase authentication is not configured yet on this server.'
    );
    return NextResponse.redirect(errUrl);
  }

  const clientId = (process.env.GOOGLE_CLIENT_ID || '').trim();
  const clientSecret = (process.env.GOOGLE_CLIENT_SECRET || '').trim();

  // If custom Google OAuth client is configured for clipthat.in/auth/google/callback, use it and bridge into Supabase Auth session
  if (clientId && clientSecret) {
    const redirectUri = resolveGoogleRedirectUri(request);
    const nonce = crypto.randomBytes(16).toString('hex');
    const statePayload = Buffer.from(
      JSON.stringify({ nonce, next: safeNext, ref: refCode || undefined }),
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
    if (refCode) {
      res.headers.append(
        'Set-Cookie',
        [
          `${REFERRAL_COOKIE_NAME}=${encodeURIComponent(refCode)}`,
          'Path=/',
          'Max-Age=3600',
          'HttpOnly',
          ...(isHttps ? ['Secure', 'SameSite=Lax'] : ['SameSite=Lax']),
        ].join('; ')
      );
    }
    return res;
  }

  // Fallback: Use Supabase Auth native Google OAuth PKCE flow directly
  const pendingCookies: PendingSupabaseCookie[] = [];
  const supabase = await createSupabaseServerClient({
    persistent: true,
    cookieCollector: pendingCookies,
  });
  if (!supabase) {
    const errUrl = new URL('/auth', origin);
    errUrl.searchParams.set('next', safeNext);
    errUrl.searchParams.set('error', 'Authentication service unavailable.');
    return NextResponse.redirect(errUrl);
  }

  const callbackUrl = new URL('/auth/callback', origin);
  callbackUrl.searchParams.set('next', safeNext);
  if (refCode) callbackUrl.searchParams.set('ref', refCode);

  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: callbackUrl.toString(),
      queryParams: { prompt: 'select_account' },
    },
  });

  if (error || !data.url) {
    const errUrl = new URL('/auth', origin);
    errUrl.searchParams.set('next', safeNext);
    errUrl.searchParams.set(
      'error',
      error?.message || 'Google OAuth provider is not configured in Supabase yet.'
    );
    return NextResponse.redirect(errUrl);
  }

  const res = NextResponse.redirect(data.url);
  applySupabaseCookiesToResponse(res, pendingCookies);
  return res;
}

async function findAuthUserByEmail(admin: SupabaseClient, cleanEmail: string): Promise<User | null> {
  // Fast O(1) lookup via public.profiles first
  const { data: profileRow } = await admin
    .from('profiles')
    .select('id')
    .ilike('email', cleanEmail)
    .maybeSingle();

  if (profileRow?.id) {
    const { data: byId } = await admin.auth.admin.getUserById(String(profileRow.id));
    if (byId?.user && normalizeEmail(byId.user.email || '') === cleanEmail) {
      return byId.user;
    }
  }

  // Fallback paginated scan in case user exists in auth.users without a profile row yet
  for (let page = 1; page <= 10; page += 1) {
    const { data: listData, error } = await admin.auth.admin.listUsers({ page, perPage: 500 });
    if (error || !listData?.users?.length) break;
    const match = listData.users.find((u) => normalizeEmail(u.email || '') === cleanEmail);
    if (match) return match;
    if (listData.users.length < 500) break;
  }
  return null;
}

async function signIntoSupabaseWithGoogleProfile(params: {
  idToken?: string;
  email: string;
  name: string;
  avatarUrl: string | null;
  cookieCollector: PendingSupabaseCookie[];
}): Promise<{ userId: string }> {
  const supabase = await createSupabaseServerClient({
    persistent: true,
    cookieCollector: params.cookieCollector,
  });
  const admin = getSupabaseAdminClient();
  if (!supabase) throw new SupabaseNotConfiguredError();

  // 1) Try native Supabase signInWithIdToken when Supabase Google provider accepts this client ID
  if (params.idToken) {
    const { data, error } = await supabase.auth.signInWithIdToken({
      provider: 'google',
      token: params.idToken,
    });
    if (!error && data.user) {
      await ensureProfileForAuthUser(data.user);
      return { userId: data.user.id };
    }
  }

  // 2) Guaranteed server bridge: find or create verified Supabase Auth user and issue real Supabase session via OTP link verification
  const cleanEmail = normalizeEmail(params.email);
  let targetUser = await findAuthUserByEmail(admin, cleanEmail);

  if (!targetUser) {
    const { data: created, error: createErr } = await admin.auth.admin.createUser({
      email: cleanEmail,
      email_confirm: true,
      user_metadata: {
        name: params.name,
        full_name: params.name,
        avatar_url: params.avatarUrl,
      },
      app_metadata: {
        provider: 'google',
        providers: ['google'],
      },
    });
    if (created?.user) {
      targetUser = created.user;
    } else if (createErr) {
      const msg = createErr.message.toLowerCase();
      if (msg.includes('already') || msg.includes('registered') || msg.includes('exists')) {
        targetUser = await findAuthUserByEmail(admin, cleanEmail);
      }
      if (!targetUser) {
        throw new Error(createErr.message || 'Unable to create Supabase user for Google sign-in.');
      }
    } else {
      throw new Error('Unable to create Supabase user for Google sign-in.');
    }
  }

  await ensureProfileForAuthUser(targetUser);

  const { data: linkData, error: linkErr } = await admin.auth.admin.generateLink({
    type: 'magiclink',
    email: cleanEmail,
  });

  const tokenHash = linkData?.properties?.hashed_token;
  if (linkErr || !tokenHash) {
    throw new Error(linkErr?.message || 'Unable to establish Supabase session after Google login.');
  }

  const { data: verified, error: verifyErr } = await supabase.auth.verifyOtp({
    token_hash: tokenHash,
    type: 'magiclink',
  });
  if (verifyErr || !verified.user) {
    throw new Error(verifyErr?.message || 'Failed to verify Supabase session.');
  }

  // Keep Google metadata synced cleanly
  await admin
    .from('profiles')
    .update({
      name: params.name.slice(0, 80),
      avatar_url: params.avatarUrl,
      provider: 'google',
      last_active_at: new Date().toISOString(),
    })
    .eq('id', verified.user.id);

  return { userId: verified.user.id };
}

export async function handleGoogleOAuthCallback(request: Request): Promise<NextResponse> {
  const origin = resolveAppOrigin(request);
  const url = new URL(request.url);
  const oauthError = url.searchParams.get('error');
  const code = url.searchParams.get('code') || '';
  const stateParam = url.searchParams.get('state') || '';

  let nextPath = '/dashboard';
  let expectedNonce = '';
  let stateRef = '';
  try {
    const parsedState = JSON.parse(
      Buffer.from(stateParam, 'base64url').toString('utf-8')
    ) as { nonce?: string; next?: string; ref?: string };
    expectedNonce = parsedState.nonce || '';
    nextPath = sanitizeNextPath(parsedState.next);
    stateRef = (parsedState.ref || '').trim().toUpperCase();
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
    const tokenData = (await tokenRes.json()) as {
      access_token?: string;
      id_token?: string;
    };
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

    const pendingCookies: PendingSupabaseCookie[] = [];
    const { userId } = await signIntoSupabaseWithGoogleProfile({
      idToken: tokenData.id_token,
      email: profile.email,
      name: profile.name || profile.email.split('@')[0] || 'Creator',
      avatarUrl: profile.picture || null,
      cookieCollector: pendingCookies,
    });

    const refToClaim = stateRef || (readCookie(request, REFERRAL_COOKIE_NAME) || '').trim().toUpperCase();
    if (refToClaim) {
      await claimReferralForUser({ userId, referralCode: refToClaim });
    }

    const res = NextResponse.redirect(new URL(nextPath, origin));
    applySupabaseCookiesToResponse(res, pendingCookies);
    const isHttps = origin.startsWith('https://');
    res.cookies.set(OAUTH_NONCE_COOKIE, '', {
      path: '/',
      maxAge: 0,
      httpOnly: true,
      secure: isHttps,
      sameSite: 'lax',
    });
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
