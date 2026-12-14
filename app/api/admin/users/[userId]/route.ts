import { NextResponse } from 'next/server';
import { authorizeAdminRoute } from '@/src/lib/admin-auth-http';
import { getAdminUserDetail } from '@/src/lib/supabase-store';

export const dynamic = 'force-dynamic';

export async function GET(
  request: Request,
  context: { params: Promise<{ userId: string }> }
) {
  const auth = await authorizeAdminRoute(request, false);
  if ('errorResponse' in auth) return auth.errorResponse;

  try {
    const { userId } = await context.params;
    const detail = await getAdminUserDetail(userId);
    if (!detail) {
      return NextResponse.json({ detail: 'User account not found.' }, { status: 404 });
    }
    return NextResponse.json(detail);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to fetch user detail.';
    return NextResponse.json({ detail: msg }, { status: 500 });
  }
}
