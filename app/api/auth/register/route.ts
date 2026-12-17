import { NextResponse } from 'next/server';
import {
  assertSameOriginMutation,
  claimReferralForUser,
  ensureProfileForAuthUser,
  getAuthenticatedUserProfile,
  normalizeEmail,
} from '@/src/lib/supabase-store';
import { isSupabaseServerConfigured } from '@/src/lib/supabase/config';
import { getSupabaseAdminClient } from '@/src/lib/supabase/admin';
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
  if (!isSupabaseServerConfigured()) {
    return NextResponse.json(
      {
        code: 'SUPABASE_NOT_CONFIGURED',
        detail:
          'Supabase authentication is not configured on this server yet. Configure NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, and SUPABASE_SERVICE_ROLE_KEY.',
      },
      { status: 503 }
    );
  }

  try {
    const body = (await request.json()) as {
      name?: string;
      email?: string;
      password?: string;
      referralCode?: string;
    };
    const name = String(body.name || '').trim();
    const email = normalizeEmail(String(body.email || ''));
    const password = String(body.password || '');
    const referralCode = String(body.referralCode || '').trim().toUpperCase();

    if (name.length < 2) {
      return NextResponse.json(
        { detail: 'Please enter your name (at least 2 characters).' },
        { status: 400 }
      );
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json({ detail: 'Please enter a valid email address.' }, { status: 400 });
    }
    if (password.length < 6) {
      return NextResponse.json(
        { detail: 'Password must be at least 6 characters.' },
        { status: 400 }
      );
    }

    const pendingCookies: PendingSupabaseCookie[] = [];
    const supabase = await createSupabaseServerClient({
      persistent: true,
      cookieCollector: pendingCookies,
    });
    if (!supabase) {
      return NextResponse.json({ detail: 'Supabase client unavailable.' }, { status: 503 });
    }

    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: { name: name.slice(0, 80) },
      },
    });

    if (error) {
      const lower = error.message.toLowerCase();
      const status = lower.includes('already') || lower.includes('registered') ? 409 : 400;
      return NextResponse.json({ detail: error.message }, { status });
    }

    if (!data.user) {
      return NextResponse.json({ detail: 'Unable to register account.' }, { status: 400 });
    }

    // When email confirmation is enabled, Supabase returns an existing user with empty identities instead of throwing an error
    if (Array.isArray(data.user.identities) && data.user.identities.length === 0) {
      return NextResponse.json(
        { detail: 'An account with this email already exists. Please sign in instead.' },
        { status: 409 }
      );
    }

    await ensureProfileForAuthUser(data.user);

    // Explicitly store display name in profiles
    const admin = getSupabaseAdminClient();
    await admin
      .from('profiles')
      .update({ name: name.slice(0, 80), updated_at: new Date().toISOString() })
      .eq('id', data.user.id);

    if (referralCode) {
      await claimReferralForUser({ userId: data.user.id, referralCode });
    }

    if (!data.session) {
      const res = NextResponse.json(
        {
          requiresEmailVerification: true,
          detail:
            'Account created. Check your email inbox to confirm your address before signing in.',
        },
        { status: 201 }
      );
      applySupabaseCookiesToResponse(res, pendingCookies);
      return res;
    }

    const userProfile = await getAuthenticatedUserProfile({ cookieCollector: pendingCookies });
    const res = NextResponse.json({ user: userProfile }, { status: 201 });
    applySupabaseCookiesToResponse(res, pendingCookies);
    return res;
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to register account.';
    return NextResponse.json({ detail: msg }, { status: 400 });
  }
}
