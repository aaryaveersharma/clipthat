import { NextResponse } from 'next/server';
import { authorizeAdminRoute } from '@/src/lib/admin-auth-http';
import { getAdminOverviewStats } from '@/src/lib/supabase-store';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const auth = await authorizeAdminRoute(request, false);
  if ('errorResponse' in auth) return auth.errorResponse;

  try {
    const stats = await getAdminOverviewStats();
    return NextResponse.json({ stats, adminEmail: auth.adminSession.email });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to fetch admin overview.';
    return NextResponse.json({ detail: msg }, { status: 500 });
  }
}
