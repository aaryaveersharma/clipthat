import { NextResponse } from 'next/server';
import { verifyAdminSessionFromCookies } from '@/src/lib/admin-session';
import {
  assertSameOriginMutation,
  getAuthenticatedUserProfile,
  getDefaultCaptionSelectionPage,
  listUserLedger,
  updateUserPreferences,
} from '@/src/lib/supabase-store';
import { isSupabaseServerConfigured } from '@/src/lib/supabase/config';
import {
  applySupabaseCookiesToResponse,
  type PendingSupabaseCookie,
} from '@/src/lib/supabase/server';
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
        defaultCaptionPage: 1,
        supabaseConfigured: false,
        googleOAuthConfigured: false,
      },
      { status: 200 }
    );
  }

  const pendingCookies: PendingSupabaseCookie[] = [];
  try {
    const [user, defaultCaptionPage] = await Promise.all([
      getAuthenticatedUserProfile({ cookieCollector: pendingCookies }),
      getDefaultCaptionSelectionPage(),
    ]);
    if (!user) {
      const res = NextResponse.json(
        {
          authenticated: false,
          user: null,
          adminSession,
          defaultCaptionPage,
          supabaseConfigured: true,
          googleOAuthConfigured,
        },
        { status: 200 }
      );
      applySupabaseCookiesToResponse(res, pendingCookies);
      return res;
    }
    const ledger = await listUserLedger(user.id, 30);
    const res = NextResponse.json({
      authenticated: true,
      user,
      ledger,
      adminSession,
      defaultCaptionPage,
      supabaseConfigured: true,
      googleOAuthConfigured,
    });
    applySupabaseCookiesToResponse(res, pendingCookies);
    return res;
  } catch {
    const res = NextResponse.json(
      {
        authenticated: false,
        user: null,
        adminSession,
        defaultCaptionPage: 1,
        supabaseConfigured: true,
        googleOAuthConfigured,
      },
      { status: 200 }
    );
    applySupabaseCookiesToResponse(res, pendingCookies);
    return res;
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
  const pendingCookies: PendingSupabaseCookie[] = [];
  const user = await getAuthenticatedUserProfile({ cookieCollector: pendingCookies });
  if (!user) {
    const unauthRes = NextResponse.json({ detail: 'Authentication required.' }, { status: 401 });
    applySupabaseCookiesToResponse(unauthRes, pendingCookies);
    return unauthRes;
  }
  try {
    const body = (await request.json()) as {
      name?: string;
      defaultShorts?: number;
      subtitleSettings?: Partial<SubtitleCustomization>;
    };
    const updated = await updateUserPreferences(user.id, body);
    const res = NextResponse.json({ user: updated });
    applySupabaseCookiesToResponse(res, pendingCookies);
    return res;
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to update preferences.';
    const errRes = NextResponse.json({ detail: msg }, { status: 400 });
    applySupabaseCookiesToResponse(errRes, pendingCookies);
    return errRes;
  }
}
