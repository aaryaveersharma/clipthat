import { NextResponse } from 'next/server';
import { triggerFargateWipe } from '@/src/lib/clipforge-aws';

export const dynamic = 'force-dynamic';

export async function POST(
  _request: Request,
  context: { params: Promise<{ jobId: string }> }
) {
  try {
    const { jobId } = await context.params;
    await triggerFargateWipe(jobId);
    return NextResponse.json({ ok: true, wiped: true });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to wipe job.';
    return NextResponse.json({ detail: msg }, { status: 500 });
  }
}
