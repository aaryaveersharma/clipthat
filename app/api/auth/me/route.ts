import { NextResponse } from 'next/server';
import { verifyAdminSessionFromCookies } from '@/src/lib/admin-session';
import {
  assertSameOriginMutation,
  getAuthenticatedUserProfile,
  listUserLedger,
  updateUserPreferences,
} from '@/src/lib/supabase-store';
import { isSupabaseServerConfigured } from '@/src/lib/supabase/config';
import type { SubtitleCustomization } from '@/src/shared/types';

export const dynamic = 'force-dynamic';

export async function GET() {
  const supabaseConfigured = isSupabaseServerConfigured();
  const googleOAuthConfigured = Boolean(
    supabaseConfigured &&
      ((process.env.GOOGLE_CLIENT_ID?.trim() && process.env.GOOGLE_CLIENT_SECRET?.trim()) ||
        true)
  );
  const adminVerified = await verifyAdminSessionFromCookies();
  const adminSession = adminVerified
    ? { authenticated: true, email: adminVerified.email }
    : null;

  if (!supabaseConfigured) {
    return NextResponse.json(
      {
        authenticated: false,
        user: null,
        adminSession,
        supabaseConfigured: false,
        googleOAuthConfigured: false,
      },
      { status: 200 }
    );
  }

  try {
    const user = await getAuthenticatedUserProfile();
    if (!user) {
      return NextResponse.json(
        {
          authenticated: false,
          user: null,
          adminSession,
          supabaseConfigured: true,
          googleOAuthConfigured,
        },
        { status: 200 }
      );
    }
    const ledger = await listUserLedger(user.id, 30);
    return NextResponse.json({
      authenticated: true,
      user,
      ledger,
      adminSession,
      supabaseConfigured: true,
      googleOAuthConfigured,
    });
  } catch {
    return NextResponse.json(
      {
        authenticated: false,
        user: null,
        adminSession,
        supabaseConfigured: true,
        googleOAuthConfigured,
      },
      { status: 200 }
    );
  }
}

export async function PATCH(request: Request) {
  if (!assertSameOriginMutation(request)) {
    return NextResponse.json({ detail: 'Invalid request origin.' }, { status: 403 });
  }
  if (!isSupabaseServerConfigured()) {
    return NextResponse.json(
      { detail: 'Supabase authentication is not configured on this server.' },
      { status: 503 }
    );
  }
  const user = await getAuthenticatedUserProfile();
  if (!user) {
    return NextResponse.json({ detail: 'Authentication required.' }, { status: 401 });
  }
  try {
    const body = (await request.json()) as {
      name?: string;
      defaultShorts?: number;
      subtitleSettings?: Partial<SubtitleCustomization>;
    };
    const updated = await updateUserPreferences(user.id, body);
    return NextResponse.json({ user: updated });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to update preferences.';
    return NextResponse.json({ detail: msg }, { status: 400 });
  }
}
