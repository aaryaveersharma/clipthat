import { NextResponse } from 'next/server';
import { authorizeAdminRoute } from '@/src/lib/admin-auth-http';
import { adminAdjustUserTokens, getAdminUserDetail } from '@/src/lib/supabase-store';
import { MILLITOKENS_PER_TOKEN } from '@/src/shared/clipthat-config';

export const dynamic = 'force-dynamic';

export async function POST(
  request: Request,
  context: { params: Promise<{ userId: string }> }
) {
  const auth = await authorizeAdminRoute(request, true);
  if ('errorResponse' in auth) return auth.errorResponse;

  try {
    const { userId } = await context.params;
    const body = (await request.json()) as {
      deltaTokens?: number;
      kind?: 'admin_adjustment' | 'test_credit' | 'promo_grant';
      reason?: string;
      idempotencyKey?: string;
    };

    const deltaTokens = Number(body.deltaTokens);
    if (!Number.isFinite(deltaTokens) || deltaTokens === 0) {
      return NextResponse.json(
        { detail: 'Token adjustment amount must be non-zero.' },
        { status: 400 }
      );
    }

    const deltaMillitokens = Math.round(deltaTokens * MILLITOKENS_PER_TOKEN);
    if (deltaMillitokens === 0) {
      return NextResponse.json(
        { detail: 'Token adjustment is too small (minimum 0.001 token).' },
        { status: 400 }
      );
    }

    const reason = String(body.reason || '').trim();
    if (reason.length < 3) {
      return NextResponse.json(
        { detail: 'A descriptive audit reason (at least 3 characters) is required.' },
        { status: 400 }
      );
    }

    const allowedKind =
      body.kind === 'test_credit' || body.kind === 'promo_grant'
        ? body.kind
        : 'admin_adjustment';

    const result = await adminAdjustUserTokens({
      adminId: null,
      adminEmail: auth.adminSession.email,
      targetUserId: userId,
      deltaMillitokens,
      kind: allowedKind,
      reason,
      idempotencyKey: body.idempotencyKey?.trim() || undefined,
    });

    const detail = await getAdminUserDetail(userId);

    return NextResponse.json({
      ok: result.ok,
      duplicate: result.duplicate,
      balanceMillitokens: result.balance_millitokens,
      detail,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to apply token adjustment.';
    return NextResponse.json({ detail: msg }, { status: 400 });
  }
}
