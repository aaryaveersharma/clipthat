import { NextResponse } from 'next/server';
import { liveJobs, triggerFargateWipe } from '@/src/lib/clipforge-aws';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

export async function GET(
  _request: Request,
  context: { params: Promise<{ jobId: string; clipIdx: string }> }
) {
  try {
    const { jobId, clipIdx } = await context.params;
    const idxNum = Number(clipIdx);
    if (!Number.isInteger(idxNum) || idxNum < 1 || idxNum > 5) {
      return NextResponse.json({ detail: 'Invalid clip index.' }, { status: 400 });
    }

    const session = liveJobs.get(jobId);
    if (!session || !session.publicIp || session.wiped) {
      return NextResponse.json(
        { detail: 'Short clip has expired or already been wiped.' },
        { status: 410 }
      );
    }
    if (session.expiresAtMs && Date.now() >= session.expiresAtMs) {
      await triggerFargateWipe(jobId, 'Retention window expired prior to clip download');
      return NextResponse.json(
        { detail: 'The 5-minute temporary download window has expired.' },
        { status: 410 }
      );
    }

    const upstream = await fetch(
      `http://${session.publicIp}:8080/internal/download/clip/${idxNum}`,
      { headers: { 'X-Job-Token': session.jobToken } }
    );

    if (!upstream.ok || !upstream.body) {
      return NextResponse.json(
        { detail: 'Short clip is no longer available.' },
        { status: upstream.status || 410 }
      );
    }

    return new Response(upstream.body, {
      status: 200,
      headers: {
        'Content-Type': 'video/mp4',
        'Content-Disposition': `inline; filename="short_${idxNum}.mp4"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to stream Short clip.';
    return NextResponse.json({ detail: msg }, { status: 500 });
  }
}
