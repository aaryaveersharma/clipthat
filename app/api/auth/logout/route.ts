import { NextResponse } from 'next/server';
import { clearAdminSessionCookies } from '@/src/lib/admin-session';
import { assertSameOriginMutation } from '@/src/lib/supabase-store';
import { createSupabaseServerClient } from '@/src/lib/supabase/server';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  if (!assertSameOriginMutation(request)) {
    return NextResponse.json({ detail: 'Invalid request origin.' }, { status: 403 });
  }
  try {
    const supabase = await createSupabaseServerClient();
    if (supabase) {
      await supabase.auth.signOut();
    }
  } catch {
    // Clear best effort
  }
  const res = NextResponse.json({ ok: true });
  clearAdminSessionCookies(res, request);
  return res;
}
