import { NextResponse } from 'next/server';
import { attachSessionCookie } from '@/src/lib/auth-http';
import {
  assertSameOriginMutation,
  createSessionToken,
  loginEmailUser,
  toPublicProfile,
} from '@/src/lib/clipthat-store';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  if (!assertSameOriginMutation(request)) {
    return NextResponse.json({ detail: 'Invalid request origin.' }, { status: 403 });
  }
  try {
    const body = (await request.json()) as {
      email?: string;
      password?: string;
    };
    const user = loginEmailUser({
      email: String(body.email || ''),
      password: String(body.password || ''),
    });
    const sessionToken = createSessionToken(user.id);
    const res = NextResponse.json({ user: toPublicProfile(user) }, { status: 200 });
    return attachSessionCookie(request, res, sessionToken);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Invalid login credentials.';
    return NextResponse.json({ detail: msg }, { status: 401 });
  }
}
