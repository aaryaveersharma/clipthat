import { NextResponse } from 'next/server';
import { authorizeAdminRoute } from '@/src/lib/admin-auth-http';
import { adminUpdateUserDurationLimit, getAdminUserDetail } from '@/src/lib/supabase-store';
import { ALLOWED_VIDEO_DURATION_LIMITS } from '@/src/shared/clipthat-config';

export const dynamic = 'force-dynamic';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function PATCH(
  request: Request,
  context: { params: Promise<{ userId: string }> }
) {
  const auth = await authorizeAdminRoute(request, true);
  if ('errorResponse' in auth) return auth.errorResponse;

  try {
    const { userId } = await context.params;
    if (!UUID_REGEX.test((userId || '').trim())) {
      return NextResponse.json({ detail: 'Invalid user ID format.' }, { status: 400 });
    }

    const body = (await request.json()) as {
      maxVideoDurationSec?: number;
      reason?: string;
    };

    const rawLimit = Number(body.maxVideoDurationSec);
    if (
      !Number.isFinite(rawLimit) ||
      !(ALLOWED_VIDEO_DURATION_LIMITS as readonly number[]).includes(Math.round(rawLimit))
    ) {
      return NextResponse.json(
        {
          detail: 'Duration limit must be one of 1800 (30 min), 3600 (60 min), 7200 (2 hours), or 10800 (3 hours).',
        },
        { status: 400 }
      );
    }

    const cleanLimit = Math.round(rawLimit);
    const result = await adminUpdateUserDurationLimit({
      adminId: null,
      adminEmail: auth.adminSession.email,
      targetUserId: userId,
      maxVideoDurationSec: cleanLimit,
      reason: typeof body.reason === 'string' ? body.reason : undefined,
    });

    const detail = await getAdminUserDetail(userId);

    return NextResponse.json({
      ok: result.ok,
      maxVideoDurationSec: result.maxVideoDurationSec,
      previousLimitSec: result.previousLimitSec,
      detail,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to update video duration limit.';
    return NextResponse.json({ detail: msg }, { status: 400 });
  }
}
