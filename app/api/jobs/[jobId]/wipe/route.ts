import { NextResponse } from 'next/server';
import { liveJobs, triggerFargateWipe } from '@/src/lib/clipforge-aws';
import { getAuthenticatedUserProfile, getGenerationRecord } from '@/src/lib/supabase-store';

export const dynamic = 'force-dynamic';

export async function POST(
  _request: Request,
  context: { params: Promise<{ jobId: string }> }
) {
  try {
    const authUser = await getAuthenticatedUserProfile().catch(() => null);
    if (!authUser) {
      return NextResponse.json({ detail: 'Authentication required.' }, { status: 401 });
    }

    const { jobId } = await context.params;
    const session = liveJobs.get(jobId);
    const savedGen = await getGenerationRecord(jobId).catch(() => null);
    const ownerId = session?.userId || savedGen?.userId || null;

    if (!ownerId) {
      return NextResponse.json({ detail: 'Generation not found.' }, { status: 404 });
    }
    if (ownerId !== authUser.id && authUser.role !== 'admin') {
      return NextResponse.json({ detail: 'Access denied.' }, { status: 403 });
    }

    await triggerFargateWipe(jobId);
    return NextResponse.json({ ok: true, wiped: true });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to wipe job.';
    return NextResponse.json({ detail: msg }, { status: 500 });
  }
}

