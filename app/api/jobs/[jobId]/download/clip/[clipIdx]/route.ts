import { NextResponse } from 'next/server';
import { liveJobs } from '@/src/lib/clipforge-aws';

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
        { status: 404 }
      );
    }

    const upstream = await fetch(
      `http://${session.publicIp}:8080/internal/download/clip/${idxNum}`,
      { headers: { 'X-Job-Token': session.jobToken } }
    );

    if (!upstream.ok || !upstream.body) {
      return NextResponse.json(
        { detail: 'Short clip is no longer available.' },
        { status: upstream.status || 404 }
      );
    }

    return new Response(upstream.body, {
      status: 200,
      headers: {
        'Content-Type': 'video/mp4',
        'Content-Disposition': `attachment; filename="short_${idxNum}.mp4"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to stream Short clip.';
    return NextResponse.json({ detail: msg }, { status: 500 });
  }
}
