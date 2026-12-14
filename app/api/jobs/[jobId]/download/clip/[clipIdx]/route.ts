import { NextResponse } from 'next/server';
import { liveJobs } from '@/src/lib/clipforge-aws';
import { getGenerationRecord } from '@/src/lib/supabase-store';
import {
  generateAzureBlobSasUrl,
  downloadBlobStream,
  buildGenerationBlobPath,
  isAzureStorageConfigured,
} from '@/src/lib/azure-storage';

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

    // If active worker session exists and hasn't uploaded to Azure yet, stream from worker
    if (session && session.publicIp && !session.wiped && !session.azureIngested) {
      try {
        const upstream = await fetch(
          `http://${session.publicIp}:8080/internal/download/clip/${idxNum}`,
          { headers: { 'X-Job-Token': session.jobToken } }
        );

        if (upstream.ok && upstream.body) {
          return new Response(upstream.body, {
            status: 200,
            headers: {
              'Content-Type': 'video/mp4',
              'Content-Disposition': `inline; filename="short_${idxNum}.mp4"`,
              'Cache-Control': 'no-store',
            },
          });
        }
      } catch {
        // Fall back to Azure storage
      }
    }

    // Serve from permanent Azure Blob Storage
    if (isAzureStorageConfigured()) {
      const savedGen = await getGenerationRecord(jobId).catch(() => null);
      const userId = session?.userId || savedGen?.userId || 'anonymous';
      const fileName = `short_${idxNum}.mp4`;
      const blobPath = buildGenerationBlobPath(userId, jobId, fileName);

      const sasUrl = generateAzureBlobSasUrl(blobPath, 3600);
      if (sasUrl) {
        return NextResponse.redirect(sasUrl, 307);
      }

      try {
        const { readableStream, contentLength, contentType } = await downloadBlobStream(blobPath);
        if (readableStream) {
          // @ts-expect-error Node stream to web response
          return new Response(readableStream, {
            status: 200,
            headers: {
              'Content-Type': contentType || 'video/mp4',
              'Content-Length': contentLength ? String(contentLength) : '',
              'Content-Disposition': `inline; filename="${fileName}"`,
              'Cache-Control': 'public, max-age=3600',
            },
          });
        }
      } catch {
        // Fall through
      }
    }

    return NextResponse.json(
      { detail: 'Short clip is no longer available.' },
      { status: 404 }
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to stream Short clip.';
    return NextResponse.json({ detail: msg }, { status: 500 });
  }
}
