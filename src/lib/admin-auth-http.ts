import { NextResponse } from 'next/server';
import {
  assertSameOriginMutation,
  requireVerifiedAdminUser,
} from '@/src/lib/supabase-store';
import { isSupabaseServerConfigured } from '@/src/lib/supabase/config';
import type { PublicUserProfile } from '@/src/shared/types';

export async function authorizeAdminRoute(
  request: Request,
  isMutation = false
): Promise<{ adminUser: PublicUserProfile } | { errorResponse: NextResponse }> {
  if (isMutation && !assertSameOriginMutation(request)) {
    return {
      errorResponse: NextResponse.json({ detail: 'Invalid request origin.' }, { status: 403 }),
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

  try {
    const adminUser = await requireVerifiedAdminUser();
    return { adminUser };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Authentication required.';
    if (msg.startsWith('FORBIDDEN:')) {
      return {
        errorResponse: NextResponse.json(
          { detail: 'Administrator role required.' },
          { status: 403 }
        ),
      };
    }
    return {
      errorResponse: NextResponse.json(
        { detail: 'Authentication required.' },
        { status: 401 }
      ),
    };
  }
}
