import { NextResponse } from 'next/server';
import {
  assertSameOriginMutation,
  ensureProfileForAuthUser,
  getAuthenticatedUserProfile,
  normalizeEmail,
} from '@/src/lib/supabase-store';
import { isSupabaseServerConfigured } from '@/src/lib/supabase/config';
import { createSupabaseServerClient } from '@/src/lib/supabase/server';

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
      email?: string;
      password?: string;
      rememberMe?: boolean;
    };
    const email = normalizeEmail(String(body.email || ''));
    const password = String(body.password || '');
    const rememberMe = body.rememberMe !== false;

    if (!email || !password) {
      return NextResponse.json({ detail: 'Email and password are required.' }, { status: 400 });
    }

    const supabase = await createSupabaseServerClient({ persistent: rememberMe });
    if (!supabase) {
      return NextResponse.json({ detail: 'Supabase client unavailable.' }, { status: 503 });
    }

    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error || !data.user) {
      return NextResponse.json(
        { detail: error?.message || 'Incorrect email or password.' },
        { status: 401 }
      );
    }

    await ensureProfileForAuthUser(data.user);
    const userProfile = await getAuthenticatedUserProfile();
    return NextResponse.json({ user: userProfile }, { status: 200 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to sign in.';
    return NextResponse.json({ detail: msg }, { status: 401 });
  }
}
