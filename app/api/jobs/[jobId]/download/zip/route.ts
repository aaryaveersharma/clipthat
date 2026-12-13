import { NextResponse } from 'next/server';
import { liveJobs, triggerFargateWipe } from '@/src/lib/clipforge-aws';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

export async function GET(
  _request: Request,
  context: { params: Promise<{ jobId: string }> }
) {
  try {
    const { jobId } = await context.params;
    const session = liveJobs.get(jobId);
    if (!session || !session.publicIp || session.wiped) {
      return NextResponse.json(
        { detail: 'Shorts bundle has expired or already been wiped.' },
        { status: 410 }
      );
    }
    if (session.expiresAtMs && Date.now() >= session.expiresAtMs) {
      await triggerFargateWipe(jobId, 'Retention window expired prior to ZIP download');
      return NextResponse.json(
        { detail: 'The 5-minute temporary download window has expired.' },
        { status: 410 }
      );
    }

    const upstream = await fetch(`http://${session.publicIp}:8080/internal/download/zip`, {
      headers: { 'X-Job-Token': session.jobToken },
    });

    if (!upstream.ok || !upstream.body) {
      return NextResponse.json(
        { detail: 'ZIP bundle is not ready yet or was deleted.' },
        { status: upstream.status || 410 }
      );
    }

    const reader = upstream.body.getReader();
    const stream = new ReadableStream<Uint8Array>({
      async pull(controller) {
        const { done, value } = await reader.read();
        if (done) {
          controller.close();
          return;
        }
        controller.enqueue(value);
      },
      cancel() {
        void reader.cancel();
      },
    });

    return new Response(stream, {
      status: 200,
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="clipthat_shorts_${jobId.slice(0, 8)}.zip"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to stream ZIP bundle.';
    return NextResponse.json({ detail: msg }, { status: 500 });
  }
}
