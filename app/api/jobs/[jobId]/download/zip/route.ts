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
import { buildUniqueZipFilename } from '@/src/shared/clipthat-config';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

export async function HEAD(
  request: Request,
  context: { params: Promise<{ jobId: string }> }
) {
  try {
    const { jobId } = await context.params;
    const url = new URL(request.url);
    const dlParam = url.searchParams.get('dl');
    const uniqueTag = (dlParam || Date.now().toString(36).slice(-4))
      .replace(/[^a-zA-Z0-9]/g, '')
      .slice(0, 8);

    const session = liveJobs.get(jobId);
    const savedGen = await getGenerationRecord(jobId).catch(() => null);
    const authUser = await getAuthenticatedUserProfile().catch(() => null);
    const userId = session?.userId || savedGen?.userId || authUser?.id || 'anonymous';
    const zipFilename = buildUniqueZipFilename({
      generationId: jobId,
      sourceTitle: session?.uploadFilename || savedGen?.youtubeUrl || null,
      uniqueTag,
    });

    if (isAzureStorageConfigured()) {
      const blobPath = buildGenerationBlobPath(userId, jobId, 'shorts.zip');
      const service = getAzureBlobServiceClient();
      const block = service?.getContainerClient(AZURE_VIDEOS_CONTAINER).getBlockBlobClient(blobPath);
      if (block && (await block.exists())) {
        const props = await block.getProperties();
        return new Response(null, {
          status: 200,
          headers: {
            'Content-Type': 'application/zip',
            ...(props.contentLength ? { 'Content-Length': String(props.contentLength) } : {}),
            'Content-Disposition': `attachment; filename="${zipFilename}"`,
          },
        });
      }
    }

    if (session && session.publicIp && !session.wiped) {
      return new Response(null, {
        status: 200,
        headers: {
          'Content-Type': 'application/zip',
          'Content-Disposition': `attachment; filename="${zipFilename}"`,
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
  context: { params: Promise<{ jobId: string }> }
) {
  try {
    const { jobId } = await context.params;
    const url = new URL(request.url);
    const dlParam = url.searchParams.get('dl');
    const uniqueTag = (dlParam || Date.now().toString(36).slice(-4))
      .replace(/[^a-zA-Z0-9]/g, '')
      .slice(0, 8);

    const session = liveJobs.get(jobId);
    const savedGen = await getGenerationRecord(jobId).catch(() => null);
    const authUser = await getAuthenticatedUserProfile().catch(() => null);
    const userId = session?.userId || savedGen?.userId || authUser?.id || 'anonymous';
    const zipFilename = buildUniqueZipFilename({
      generationId: jobId,
      sourceTitle: session?.uploadFilename || savedGen?.youtubeUrl || null,
      uniqueTag,
    });

    // Prefer permanent Azure Blob Storage first via instant 307 SAS attachment redirect
    if (isAzureStorageConfigured()) {
      const blobPath = buildGenerationBlobPath(userId, jobId, 'shorts.zip');
      const service = getAzureBlobServiceClient();
      const block = service?.getContainerClient(AZURE_VIDEOS_CONTAINER).getBlockBlobClient(blobPath);

      try {
        if (block && (await block.exists())) {
          const downloadSasUrl = generateAzureBlobSasUrl(blobPath, 3600, {
            contentDisposition: `attachment; filename="${zipFilename}"`,
            contentType: 'application/zip',
          });
          if (downloadSasUrl) {
            return NextResponse.redirect(downloadSasUrl, 307);
          }

          const { readableStream, contentLength, contentType } = await downloadBlobStream(blobPath);
          if (readableStream) {
            // @ts-expect-error Node stream to web response
            return new Response(readableStream, {
              status: 200,
              headers: {
                'Content-Type': contentType || 'application/zip',
                ...(contentLength ? { 'Content-Length': String(contentLength) } : {}),
                'Content-Disposition': `attachment; filename="${zipFilename}"`,
                'Cache-Control': 'private, no-store',
              },
            });
          }
        }
      } catch {
        // Blob not uploaded yet; fall back to live worker
      }
    }

    if (session && session.publicIp && !session.wiped) {
      try {
        const upstream = await fetch(`http://${session.publicIp}:8080/internal/download/zip`, {
          headers: { 'X-Job-Token': session.jobToken },
        });

        if (upstream.ok && upstream.body) {
          return new Response(upstream.body, {
            status: 200,
            headers: {
              'Content-Type': 'application/zip',
              'Content-Disposition': `attachment; filename="${zipFilename}"`,
              'Cache-Control': 'no-store',
            },
          });
        }
      } catch {
        // Fall through
      }
    }

    return NextResponse.json(
      { detail: 'ZIP bundle is not available yet.' },
      { status: 404 }
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to stream ZIP bundle.';
    return NextResponse.json({ detail: msg }, { status: 500 });
  }
}
