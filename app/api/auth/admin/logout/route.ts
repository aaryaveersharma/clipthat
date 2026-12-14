import { NextResponse } from 'next/server';
import { clearAdminSessionCookies } from '@/src/lib/admin-session';
import { assertSameOriginMutation } from '@/src/lib/supabase-store';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  if (!assertSameOriginMutation(request)) {
    return NextResponse.json({ detail: 'Invalid request origin.' }, { status: 403 });
  }
  const res = NextResponse.json({ ok: true });
  clearAdminSessionCookies(res, request);
  return res;
}
