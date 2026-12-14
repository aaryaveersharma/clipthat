import { NextResponse } from 'next/server';
import {
  getAuthenticatedUserProfile,
  getUserReferralDashboard,
} from '@/src/lib/supabase-store';
import { resolveAppOrigin } from '@/src/lib/google-oauth';
import { isSupabaseServerConfigured } from '@/src/lib/supabase/config';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  if (!isSupabaseServerConfigured()) {
    return NextResponse.json(
      {
        code: 'SUPABASE_NOT_CONFIGURED',
        detail: 'Supabase referral tracking is not configured on this server yet.',
      },
      { status: 503 }
    );
  }

  try {
    const user = await getAuthenticatedUserProfile();
    if (!user) {
      return NextResponse.json({ detail: 'Authentication required.' }, { status: 401 });
    }

    const dashboard = await getUserReferralDashboard(user.id, resolveAppOrigin(request));
    return NextResponse.json(dashboard);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to load referral data.';
    return NextResponse.json({ detail: msg }, { status: 500 });
  }
}
