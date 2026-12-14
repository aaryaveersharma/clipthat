import { NextResponse } from 'next/server';
import { verifyAdminSessionFromCookies } from '@/src/lib/admin-session';

export const dynamic = 'force-dynamic';

function getPublicWebsiteOrigin(request: Request): string {
  const configuredUrl = (process.env.APP_URL || '').trim();
  if (configuredUrl) {
    try {
      const configured = new URL(configuredUrl);
      if (!['localhost', '127.0.0.1', '::1'].includes(configured.hostname)) {
        return configured.origin;
      }
    } catch {
      // Fall back to the externally forwarded request host.
    }
  }

  const forwardedHost = (
    request.headers.get('x-forwarded-host') ||
    request.headers.get('host') ||
    ''
  ).split(',')[0].trim();
  if (forwardedHost && !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(forwardedHost)) {
    const forwardedProto = (request.headers.get('x-forwarded-proto') || 'https')
      .split(',')[0]
      .trim();
    const protocol = forwardedProto === 'http' ? 'http' : 'https';
    return `${protocol}://${forwardedHost}`;
  }

  return 'https://clipthat.in';
}

export async function GET(request: Request) {
  const websiteOrigin = getPublicWebsiteOrigin(request);
  const admin = await verifyAdminSessionFromCookies();
  if (!admin) {
    return NextResponse.redirect(new URL('/auth?next=/admin', websiteOrigin));
  }
  const response = NextResponse.redirect(new URL('/', websiteOrigin));
  const isHttps = websiteOrigin.startsWith('https://');
  response.cookies.set('clipthat_logo_editor', admin.verifiedAt, {
    httpOnly: true,
    secure: isHttps,
    sameSite: 'lax',
    path: '/',
    maxAge: 4 * 60 * 60,
  });
  return response;
}
