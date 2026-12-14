import { NextResponse } from 'next/server';
import {
  assertSameOriginMutation,
  getAuthenticatedUserProfile,
  redeemVoucherForUser,
} from '@/src/lib/supabase-store';
import { isSupabaseServerConfigured } from '@/src/lib/supabase/config';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  if (!assertSameOriginMutation(request)) {
    return NextResponse.json({ detail: 'Invalid request origin.' }, { status: 403 });
  }
  if (!isSupabaseServerConfigured()) {
    return NextResponse.json(
      { detail: 'Supabase is not configured on this server yet.' },
      { status: 503 }
    );
  }

  try {
    const user = await getAuthenticatedUserProfile();
    if (!user) {
      return NextResponse.json({ detail: 'Authentication required.' }, { status: 401 });
    }

    const body = (await request.json()) as { code?: string };
    const code = String(body.code || '').trim();
    if (!code) {
      return NextResponse.json({ detail: 'Please enter a voucher code.' }, { status: 400 });
    }

    const redeemed = await redeemVoucherForUser({ userId: user.id, code });
    const updatedUser = await getAuthenticatedUserProfile();
    return NextResponse.json({
      ok: true,
      code: redeemed.code,
      creditedMillitokens: redeemed.millitokens,
      balanceMillitokens: redeemed.balanceMillitokens,
      user: updatedUser,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to redeem voucher code.';
    return NextResponse.json({ detail: msg }, { status: 400 });
  }
}
