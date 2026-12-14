import { NextResponse } from 'next/server';
import {
  isAdminAuthConfigured,
  verifyAdminSessionFromCookies,
  type VerifiedAdminSession,
} from '@/src/lib/admin-session';
import { assertSameOriginMutation } from '@/src/lib/supabase-store';
import { isSupabaseServerConfigured } from '@/src/lib/supabase/config';

export async function authorizeAdminRoute(
  request: Request,
  isMutation = false
): Promise<{ adminSession: VerifiedAdminSession } | { errorResponse: NextResponse }> {
  if (isMutation && !assertSameOriginMutation(request)) {
    return {
      errorResponse: NextResponse.json({ detail: 'Invalid request origin.' }, { status: 403 }),
    };
  }

  if (!isAdminAuthConfigured()) {
    return {
      errorResponse: NextResponse.json(
        { detail: 'Administrator two-step credentials are not configured on this server.' },
        { status: 503 }
      ),
    };
  }

  const adminSession = await verifyAdminSessionFromCookies();
  if (!adminSession) {
    return {
      errorResponse: NextResponse.json(
        { detail: 'Two-step administrator verification required.' },
        { status: 401 }
      ),
    };
  }

  if (!isSupabaseServerConfigured()) {
    return {
      errorResponse: NextResponse.json(
        {
          code: 'SUPABASE_NOT_CONFIGURED',
          detail: 'Supabase is not configured on this server yet.',
        },
        { status: 503 }
      ),
    };
  }

  return { adminSession };
}
