import { NextResponse } from 'next/server';
import {
  assertSameOriginMutation,
  getAuthenticatedUserProfile,
  joinClipperHubWaitlist,
} from '@/src/lib/supabase-store';
import { isSupabaseServerConfigured } from '@/src/lib/supabase/config';

export const dynamic = 'force-dynamic';

export async function GET() {
  if (!isSupabaseServerConfigured()) {
    return NextResponse.json(
      {
        waitlistOnly: true,
        freeTokensOnJoin: 0,
        supabaseConfigured: false,
        user: null,
        waitlisted: false,
      },
      { status: 200 }
    );
  }

  try {
    const user = await getAuthenticatedUserProfile();
    return NextResponse.json({
      waitlistOnly: true,
      freeTokensOnJoin: 0,
      supabaseConfigured: true,
      user,
      waitlisted: Boolean(user?.clipperHub.waitlisted),
      registration: user?.clipperHub.waitlisted ? user.clipperHub : null,
    });
  } catch {
    return NextResponse.json({
      waitlistOnly: true,
      freeTokensOnJoin: 0,
      supabaseConfigured: true,
      user: null,
      waitlisted: false,
    });
  }
}

export async function POST(request: Request) {
  if (!assertSameOriginMutation(request)) {
    return NextResponse.json({ detail: 'Invalid request origin.' }, { status: 403 });
  }
  if (!isSupabaseServerConfigured()) {
    return NextResponse.json(
      {
        code: 'SUPABASE_NOT_CONFIGURED',
        detail:
          'Clipper Hub waitlist cannot save registrations because Supabase is not configured on this server yet.',
      },
      { status: 503 }
    );
  }

  try {
    const authUser = await getAuthenticatedUserProfile().catch(() => null);
    const body = (await request.json()) as {
      email?: string;
      name?: string;
      pageName?: string;
      platform?: string;
      handleOrUrl?: string;
    };

    const email = String(body.email || authUser?.email || '').trim();
    const name = String(body.name || authUser?.name || '').trim();

    const entry = await joinClipperHubWaitlist({
      userId: authUser?.id || null,
      email,
      name,
      pageName: String(body.pageName || ''),
      platform: String(body.platform || 'YouTube Shorts'),
      handleOrUrl: String(body.handleOrUrl || ''),
    });

    const updatedProfile = authUser ? await getAuthenticatedUserProfile().catch(() => authUser) : null;

    return NextResponse.json(
      {
        waitlisted: true,
        freeTokensAwarded: 0,
        entry,
        user: updatedProfile,
        message: 'You are on the Clipper Hub waitlist. We will notify you when clipping cohort access opens.',
      },
      { status: 201 }
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to save waitlist registration.';
    const status = msg.toLowerCase().includes('already registered') ? 409 : 400;
    return NextResponse.json({ detail: msg }, { status });
  }
}
