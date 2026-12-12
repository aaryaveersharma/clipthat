import { NextResponse } from 'next/server';
import { cancelJobSafely, liveJobs } from '@/src/lib/clipforge-aws';

export const dynamic = 'force-dynamic';

export async function POST(
  _request: Request,
  context: { params: Promise<{ jobId: string }> }
) {
  try {
    const { jobId } = await context.params;
    const session = liveJobs.get(jobId);
    if (!session) {
      return NextResponse.json(
        { ok: false, message: 'Job session not found or already closed.' },
        { status: 404 }
      );
    }

    const { alreadyCancelled } = await cancelJobSafely(
      jobId,
      'USER_CANCELLED: User clicked cancel or left page'
    );

    return NextResponse.json({
      ok: true,
      job_id: jobId,
      stage: 'cancelled',
      already_cancelled: alreadyCancelled,
      credits_refund_ratio: 1.0,
      message: 'Generation cancelled cleanly. Full credits have been restored.',
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to cancel job.';
    return NextResponse.json({ detail: msg }, { status: 500 });
  }
}
