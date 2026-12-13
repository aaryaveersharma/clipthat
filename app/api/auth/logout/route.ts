import { NextResponse } from 'next/server';
import { clearSessionCookie } from '@/src/lib/auth-http';
import { assertSameOriginMutation } from '@/src/lib/clipthat-store';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  if (!assertSameOriginMutation(request)) {
    return NextResponse.json({ detail: 'Invalid request origin.' }, { status: 403 });
  }
  const res = NextResponse.json({ ok: true });
  return clearSessionCookie(request, res);
}
