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
export const maxDuration = 300;

export async function GET(
  _request: Request,
  context: { params: Promise<{ jobId: string }> }
) {
  try {
    const { jobId } = await context.params;
    const session = liveJobs.get(jobId);

    // If active worker session exists and hasn't uploaded to Azure yet, stream from worker
    if (session && session.publicIp && !session.wiped && !session.azureIngested) {
      try {
        const upstream = await fetch(`http://${session.publicIp}:8080/internal/download/zip`, {
          headers: { 'X-Job-Token': session.jobToken },
        });

        if (upstream.ok && upstream.body) {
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
        }
      } catch {
        // Fall back to Azure storage
      }
    }

    // Serve from permanent Azure Blob Storage
    if (isAzureStorageConfigured()) {
      const savedGen = await getGenerationRecord(jobId).catch(() => null);
      const userId = session?.userId || savedGen?.userId || 'anonymous';
      const fileName = 'shorts.zip';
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
              'Content-Type': contentType || 'application/zip',
              'Content-Length': contentLength ? String(contentLength) : '',
              'Content-Disposition': `attachment; filename="clipthat_shorts_${jobId.slice(0, 8)}.zip"`,
              'Cache-Control': 'public, max-age=3600',
            },
          });
        }
      } catch {
        // Fall through
      }
    }

    return NextResponse.json(
      { detail: 'ZIP bundle is no longer available.' },
      { status: 404 }
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to stream ZIP bundle.';
    return NextResponse.json({ detail: msg }, { status: 500 });
  }
}
