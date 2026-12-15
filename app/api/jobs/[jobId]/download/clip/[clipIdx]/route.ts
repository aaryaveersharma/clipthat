import { NextResponse } from 'next/server';
import { liveJobs } from '@/src/lib/clipforge-aws';
import { getAuthenticatedUserProfile, getGenerationRecord } from '@/src/lib/supabase-store';
import {
  AZURE_VIDEOS_CONTAINER,
  buildGenerationBlobPath,
  downloadBlobStream,
  generateAzureBlobSasUrl,
  getAzureBlobServiceClient,
  isAzureStorageConfigured,
} from '@/src/lib/azure-storage';
import { buildUniqueShortFilename } from '@/src/shared/clipthat-config';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

export async function HEAD(
  _request: Request,
  context: { params: Promise<{ jobId: string; clipIdx: string }> }
) {
  try {
    const { jobId, clipIdx } = await context.params;
    const idxNum = Number(clipIdx);
    if (!Number.isInteger(idxNum) || idxNum < 1 || idxNum > 5) {
      return new Response(null, { status: 400 });
    }

    const session = liveJobs.get(jobId);
    const savedGen = await getGenerationRecord(jobId).catch(() => null);
    const authUser = await getAuthenticatedUserProfile().catch(() => null);
    const downloadFilename = buildUniqueShortFilename({
      generationId: jobId,
      clipIndex: idxNum,
      sourceTitle: session?.uploadFilename || savedGen?.youtubeUrl || null,
    });

    if (isAzureStorageConfigured()) {
      const userId = session?.userId || savedGen?.userId || authUser?.id || 'anonymous';
      const blobPath = buildGenerationBlobPath(userId, jobId, `short_${idxNum}.mp4`);
      const service = getAzureBlobServiceClient();
      const block = service?.getContainerClient(AZURE_VIDEOS_CONTAINER).getBlockBlobClient(blobPath);
      if (block && (await block.exists())) {
        const props = await block.getProperties();
        return new Response(null, {
          status: 200,
          headers: {
            'Content-Type': props.contentType || 'video/mp4',
            ...(props.contentLength ? { 'Content-Length': String(props.contentLength) } : {}),
            'Content-Disposition': `attachment; filename="${downloadFilename}"`,
          },
        });
      }
    }

    if (session && session.publicIp && !session.wiped) {
      return new Response(null, {
        status: 200,
        headers: {
          'Content-Type': 'video/mp4',
          'Content-Disposition': `attachment; filename="${downloadFilename}"`,
        },
      });
    }

    return new Response(null, { status: 404 });
  } catch {
    return new Response(null, { status: 500 });
  }
}

export async function GET(
  request: Request,
  context: { params: Promise<{ jobId: string; clipIdx: string }> }
) {
  try {
    const { jobId, clipIdx } = await context.params;
    const idxNum = Number(clipIdx);
    if (!Number.isInteger(idxNum) || idxNum < 1 || idxNum > 5) {
      return NextResponse.json({ detail: 'Invalid clip index.' }, { status: 400 });
    }

    const url = new URL(request.url);
    const isPreview = url.searchParams.get('preview') === '1';
    const fileName = `short_${idxNum}.mp4`;

    const session = liveJobs.get(jobId);
    const savedGen = await getGenerationRecord(jobId).catch(() => null);
    const authUser = await getAuthenticatedUserProfile().catch(() => null);
    const userId = session?.userId || savedGen?.userId || authUser?.id || 'anonymous';
    const downloadFilename = buildUniqueShortFilename({
      generationId: jobId,
      clipIndex: idxNum,
      sourceTitle: session?.uploadFilename || savedGen?.youtubeUrl || null,
    });
    const disposition = isPreview
      ? `inline; filename="${downloadFilename}"`
      : `attachment; filename="${downloadFilename}"`;

    // Prefer permanent Azure Blob Storage first once uploaded
    if (isAzureStorageConfigured()) {
      const blobPath = buildGenerationBlobPath(userId, jobId, fileName);

      if (isPreview) {
        const sasUrl = generateAzureBlobSasUrl(blobPath, 3600);
        if (sasUrl) {
          return NextResponse.redirect(sasUrl, 307);
        }
      }

      try {
        const { readableStream, contentLength, contentType } = await downloadBlobStream(blobPath);
        if (readableStream) {
          // @ts-expect-error Node stream to web response
          return new Response(readableStream, {
            status: 200,
            headers: {
              'Content-Type': contentType || 'video/mp4',
              ...(contentLength ? { 'Content-Length': String(contentLength) } : {}),
              'Content-Disposition': disposition,
              'Cache-Control': 'private, no-store',
            },
          });
        }
      } catch {
        // Blob not uploaded yet; fall back to live worker if still running
      }
    }

    if (session && session.publicIp && !session.wiped) {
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
              'Content-Disposition': disposition,
              'Cache-Control': 'no-store',
            },
          });
        }
      } catch {
        // Fall through
      }
    }

    return NextResponse.json(
      { detail: 'Short clip is not ready in storage yet.' },
      { status: 404 }
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to stream Short clip.';
    return NextResponse.json({ detail: msg }, { status: 500 });
  }
}
