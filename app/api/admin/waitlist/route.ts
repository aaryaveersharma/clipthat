import { NextResponse } from 'next/server';
import { authorizeAdminRoute } from '@/src/lib/admin-auth-http';
import { listAdminWaitlist, updateWaitlistStatus } from '@/src/lib/supabase-store';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const auth = await authorizeAdminRoute(request, false);
  if ('errorResponse' in auth) return auth.errorResponse;

  try {
    const { searchParams } = new URL(request.url);
    const q = (searchParams.get('q') || '').trim();
    const status = (searchParams.get('status') || 'all').trim();
    const entries = await listAdminWaitlist(q, status);
    return NextResponse.json({ entries });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to load waitlist.';
    return NextResponse.json({ detail: msg }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  const auth = await authorizeAdminRoute(request, true);
  if ('errorResponse' in auth) return auth.errorResponse;

  try {
    const body = (await request.json()) as {
      entryId?: string;
      status?: 'waitlisted' | 'invited' | 'archived';
    };
    if (!body.entryId || !body.status || !['waitlisted', 'invited', 'archived'].includes(body.status)) {
      return NextResponse.json({ detail: 'Valid waitlist entryId and status are required.' }, { status: 400 });
    }
    const updated = await updateWaitlistStatus({
      adminId: null,
      adminEmail: auth.adminSession.email,
      entryId: body.entryId,
      status: body.status,
    });
    return NextResponse.json({ ok: true, entry: updated });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to update waitlist entry.';
    return NextResponse.json({ detail: msg }, { status: 400 });
  }
}
