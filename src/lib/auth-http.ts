import { NextResponse } from 'next/server';
import { SESSION_COOKIE_NAME } from '@/src/lib/clipthat-store';

function isSecureContext(request: Request): boolean {
  const fwdProto = (request.headers.get('x-forwarded-proto') || '').toLowerCase();
  if (fwdProto.includes('https')) return true;
  if (request.url.startsWith('https://')) return true;
  return false;
}

export function attachSessionCookie(
  request: Request,
  response: NextResponse,
  token: string
): NextResponse {
  const maxAge = 14 * 24 * 60 * 60;
  const baseParts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    `Max-Age=${maxAge}`,
    'HttpOnly',
  ];
  if (isSecureContext(request)) {
    baseParts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    baseParts.push('SameSite=Lax');
  }
  response.headers.append('Set-Cookie', baseParts.join('; '));
  return response;
}

export function clearSessionCookie(request: Request, response: NextResponse): NextResponse {
  const baseParts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'Max-Age=0',
    'HttpOnly',
  ];
  if (isSecureContext(request)) {
    baseParts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    baseParts.push('SameSite=Lax');
  }
  response.headers.append('Set-Cookie', baseParts.join('; '));
  return response;
}
