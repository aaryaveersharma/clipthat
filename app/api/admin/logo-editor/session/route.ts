import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import {
  verifyAdminSessionFromCookies,
} from '@/src/lib/admin-session';
import { assertSameOriginMutation } from '@/src/lib/supabase-store';

export const dynamic = 'force-dynamic';

const EDITOR_COOKIE = 'clipthat_logo_editor';
const EDITOR_TTL_SECONDS = 4 * 60 * 60;

export async function GET() {
  const admin = await verifyAdminSessionFromCookies();
  const cookieStore = await cookies();
  const enabled = Boolean(admin && cookieStore.get(EDITOR_COOKIE)?.value === admin.verifiedAt);
  return NextResponse.json({ enabled }, { headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(request: Request) {
  if (!assertSameOriginMutation(request)) {
    return NextResponse.json({ detail: 'Invalid request origin.' }, { status: 403 });
  }
  const admin = await verifyAdminSessionFromCookies();
  if (!admin) return NextResponse.json({ detail: 'Administrator access required.' }, { status: 401 });

  const body = (await request.json().catch(() => ({}))) as { enabled?: boolean };
  const enabled = body.enabled === true;
  const response = NextResponse.json({ enabled });
  const isHttps = new URL(request.url).protocol === 'https:';
  response.cookies.set(EDITOR_COOKIE, enabled ? admin.verifiedAt : '', {
    httpOnly: true,
    secure: isHttps,
    sameSite: 'lax',
    path: '/',
    maxAge: enabled ? EDITOR_TTL_SECONDS : 0,
  });
  return response;
}
