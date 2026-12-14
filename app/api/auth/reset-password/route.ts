import { NextResponse } from 'next/server';
import { assertSameOriginMutation, normalizeEmail } from '@/src/lib/supabase-store';
import { resolveAppOrigin } from '@/src/lib/google-oauth';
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
          'Password reset email delivery is unavailable because Supabase authentication is not configured on this server yet.',
      },
      { status: 503 }
    );
  }

  try {
    const body = (await request.json()) as {
      action?: 'request_email' | 'update_password';
      email?: string;
      newPassword?: string;
    };

    const supabase = await createSupabaseServerClient({ persistent: true });
    if (!supabase) {
      return NextResponse.json({ detail: 'Supabase authentication unavailable.' }, { status: 503 });
    }

    if (body.action === 'update_password') {
      const newPassword = String(body.newPassword || '');
      if (newPassword.length < 6) {
        return NextResponse.json(
          { detail: 'New password must be at least 6 characters.' },
          { status: 400 }
        );
      }
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) {
        return NextResponse.json(
          { detail: 'Password recovery session expired or missing. Please request a new reset link.' },
          { status: 401 }
        );
      }
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) {
        return NextResponse.json({ detail: error.message }, { status: 400 });
      }
      return NextResponse.json({
        ok: true,
        message: 'Your password has been updated. You can continue into ClipThat.',
      });
    }

    const email = normalizeEmail(String(body.email || ''));
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json({ detail: 'Please enter a valid email address.' }, { status: 400 });
    }

    const origin = resolveAppOrigin(request);
    const redirectTo = `${origin}/auth/callback?next=${encodeURIComponent('/auth/reset-password?mode=recovery')}`;

    const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo });
    if (error) {
      return NextResponse.json({ detail: error.message }, { status: 400 });
    }

    return NextResponse.json({
      ok: true,
      message:
        'If an account exists for that email address, a password reset link has been sent.',
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to process password reset request.';
    return NextResponse.json({ detail: msg }, { status: 400 });
  }
}
