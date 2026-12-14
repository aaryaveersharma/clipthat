import { NextResponse } from 'next/server';
import { verifyAdminSessionFromCookies } from '@/src/lib/admin-session';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const admin = await verifyAdminSessionFromCookies();
  if (!admin) {
    return NextResponse.redirect(new URL('/auth?next=/admin', request.url));
  }
  const response = NextResponse.redirect(new URL('/', request.url));
  const isHttps = new URL(request.url).protocol === 'https:';
  response.cookies.set('clipthat_logo_editor', admin.verifiedAt, {
    httpOnly: true,
    secure: isHttps,
    sameSite: 'lax',
    path: '/',
    maxAge: 4 * 60 * 60,
  });
  return response;
}
