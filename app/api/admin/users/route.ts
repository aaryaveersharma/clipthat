import { NextResponse } from 'next/server';
import { authorizeAdminRoute } from '@/src/lib/admin-auth-http';
import { listAdminUsers } from '@/src/lib/supabase-store';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const auth = await authorizeAdminRoute(request, false);
  if ('errorResponse' in auth) return auth.errorResponse;

  try {
    const { searchParams } = new URL(request.url);
    const q = (searchParams.get('q') || '').trim();
    const users = await listAdminUsers(q);
    return NextResponse.json({ users });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to load users.';
    return NextResponse.json({ detail: msg }, { status: 500 });
  }
}
