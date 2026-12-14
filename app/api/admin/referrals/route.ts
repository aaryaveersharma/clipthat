import { NextResponse } from 'next/server';
import { authorizeAdminRoute } from '@/src/lib/admin-auth-http';
import { listAdminReferralsAndTransactions } from '@/src/lib/supabase-store';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const auth = await authorizeAdminRoute(request, false);
  if ('errorResponse' in auth) return auth.errorResponse;

  try {
    const data = await listAdminReferralsAndTransactions();
    return NextResponse.json(data);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to load referrals and audit transactions.';
    return NextResponse.json({ detail: msg }, { status: 500 });
  }
}
