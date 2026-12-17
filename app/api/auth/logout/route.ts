import { NextResponse } from 'next/server';
import { clearAdminSessionCookies } from '@/src/lib/admin-session';
import { assertSameOriginMutation } from '@/src/lib/supabase-store';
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
  const pendingCookies: PendingSupabaseCookie[] = [];
  try {
    const supabase = await createSupabaseServerClient({
      persistent: true,
      cookieCollector: pendingCookies,
    });
    if (supabase) {
      await supabase.auth.signOut();
    }
  } catch {
    // Clear best effort
  }

  const res = NextResponse.json({ ok: true });
  applySupabaseCookiesToResponse(res, pendingCookies);

  // Also explicitly clear any sb-* auth cookie chunks present in request headers
  const cookieHeader = request.headers.get('cookie') || '';
  for (const part of cookieHeader.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    const name = part.slice(0, eq).trim();
    if (name.startsWith('sb-')) {
      res.cookies.set(name, '', {
        path: '/',
        maxAge: 0,
        sameSite: 'lax',
      });
    }
  }

  clearAdminSessionCookies(res, request);
  return res;
}
