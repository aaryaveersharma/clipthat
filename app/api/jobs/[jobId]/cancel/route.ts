import { NextResponse } from 'next/server';
import { cancelJobSafely, liveJobs } from '@/src/lib/clipforge-aws';
import {
  assertSameOriginMutation,
  getAuthenticatedUserProfile,
  getGenerationRecord,
} from '@/src/lib/supabase-store';

export const dynamic = 'force-dynamic';

export async function POST(
  request: Request,
  context: { params: Promise<{ jobId: string }> }
) {
  if (!assertSameOriginMutation(request)) {
    return NextResponse.json({ detail: 'Invalid request origin.' }, { status: 403 });
  }

  try {
    const { jobId } = await context.params;
    const session = liveJobs.get(jobId);
    const user = await getAuthenticatedUserProfile().catch(() => null);
    const savedGen = await getGenerationRecord(jobId);
    const ownerId = session?.userId || savedGen?.userId || null;

    if (ownerId && (!user || ownerId !== user.id)) {
      return NextResponse.json({ detail: 'Forbidden.' }, { status: 403 });
    }

    let reason = 'Cancelled by user';
    try {
      const body = (await request.json()) as { reason?: string };
      if (body?.reason) reason = String(body.reason).slice(0, 120);
    } catch {
      // Optional JSON body
    }

    const res = await cancelJobSafely(jobId, reason);
    return NextResponse.json({
      ok: true,
      cancelled: res.ok,
      already_cancelled: res.alreadyCancelled,
      refunded: true,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to cancel job.';
    return NextResponse.json({ detail: msg }, { status: 500 });
  }
}
