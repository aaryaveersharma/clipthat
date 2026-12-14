import { NextResponse } from 'next/server';
import { authorizeAdminRoute } from '@/src/lib/admin-auth-http';
import {
  createAdminVoucher,
  listAdminVouchers,
  toggleAdminVoucher,
} from '@/src/lib/supabase-store';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const auth = await authorizeAdminRoute(request, false);
  if ('errorResponse' in auth) return auth.errorResponse;

  try {
    const data = await listAdminVouchers();
    return NextResponse.json(data);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to load vouchers.';
    return NextResponse.json({ detail: msg }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const auth = await authorizeAdminRoute(request, true);
  if ('errorResponse' in auth) return auth.errorResponse;

  try {
    const body = (await request.json()) as {
      code?: string;
      tokensAmount?: number;
      maxRedemptions?: number;
      expiresAt?: string | null;
      note?: string;
    };

    const voucher = await createAdminVoucher({
      adminId: null,
      adminEmail: auth.adminSession.email,
      code: body.code,
      tokensAmount: Number(body.tokensAmount),
      maxRedemptions: Number(body.maxRedemptions || 1),
      expiresAt: body.expiresAt ? new Date(body.expiresAt).toISOString() : null,
      note: body.note,
    });

    return NextResponse.json({ voucher }, { status: 201 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to create voucher.';
    return NextResponse.json({ detail: msg }, { status: 400 });
  }
}

export async function PATCH(request: Request) {
  const auth = await authorizeAdminRoute(request, true);
  if ('errorResponse' in auth) return auth.errorResponse;

  try {
    const body = (await request.json()) as { voucherId?: string; isActive?: boolean };
    if (!body.voucherId) {
      return NextResponse.json({ detail: 'Voucher ID is required.' }, { status: 400 });
    }
    const updated = await toggleAdminVoucher({
      adminId: null,
      adminEmail: auth.adminSession.email,
      voucherId: body.voucherId,
      isActive: Boolean(body.isActive),
    });
    return NextResponse.json({ ok: true, voucher: updated });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to update voucher.';
    return NextResponse.json({ detail: msg }, { status: 400 });
  }
}
