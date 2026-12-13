import { NextResponse } from 'next/server';
import {
  assertSameOriginMutation,
  getAuthenticatedUser,
  listUserLedger,
  toPublicProfile,
  updateUserPreferences,
} from '@/src/lib/clipthat-store';
import type { SubtitleCustomization } from '@/src/shared/types';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const user = getAuthenticatedUser(request);
  const googleOAuthConfigured = Boolean(
    process.env.GOOGLE_CLIENT_ID?.trim() && process.env.GOOGLE_CLIENT_SECRET?.trim()
  );
  if (!user) {
    return NextResponse.json(
      {
        authenticated: false,
        user: null,
        googleOAuthConfigured,
      },
      { status: 200 }
    );
  }
  return NextResponse.json({
    authenticated: true,
    user: toPublicProfile(user),
    ledger: listUserLedger(user.id).slice(0, 30),
    googleOAuthConfigured,
  });
}

export async function PATCH(request: Request) {
  if (!assertSameOriginMutation(request)) {
    return NextResponse.json({ detail: 'Invalid request origin.' }, { status: 403 });
  }
  const user = getAuthenticatedUser(request);
  if (!user) {
    return NextResponse.json({ detail: 'Authentication required.' }, { status: 401 });
  }
  try {
    const body = (await request.json()) as {
      name?: string;
      defaultShorts?: number;
      subtitleSettings?: Partial<SubtitleCustomization>;
    };
    const updated = updateUserPreferences(user.id, body);
    return NextResponse.json({ user: toPublicProfile(updated) });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to update preferences.';
    return NextResponse.json({ detail: msg }, { status: 400 });
  }
}
