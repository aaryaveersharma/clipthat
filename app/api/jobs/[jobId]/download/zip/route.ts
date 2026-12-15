import { NextResponse } from 'next/server';
import { liveJobs, type LiveSession } from '@/src/lib/clipforge-aws';
import { getAuthenticatedUserProfile, getGenerationRecord } from '@/src/lib/supabase-store';
import { getSupabaseAdminClient } from '@/src/lib/supabase/admin';
import {
  AZURE_VIDEOS_CONTAINER,
  buildGenerationBlobPath,
  createStreamingZipFromAzureBlobs,
  downloadBlobStream,
  getAzureBlobServiceClient,
  isAzureStorageConfigured,
  listGenerationBlobPaths,
  nodeStreamToWebReadable,
} from '@/src/lib/azure-storage';
import { buildUniqueShortFilename, buildUniqueZipFilename } from '@/src/shared/clipthat-config';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

async function authorizeZipRequest(jobId: string): Promise<
  | { errorResponse: Response }
  | {
      ownerId: string;
      zipBlobPath: string;
      zipFilename: string;
      session: LiveSession | undefined;
    }
> {
  const authUser = await getAuthenticatedUserProfile().catch(() => null);
  if (!authUser) {
    return {
      errorResponse: NextResponse.json({ detail: 'Authentication required.' }, { status: 401 }),
    };
  }

  const session = liveJobs.get(jobId);
  const savedGen = await getGenerationRecord(jobId).catch(() => null);
  const admin = getSupabaseAdminClient();
  const { data: genRow } = await admin
    .from('generations')
    .select('id, user_id, zip_blob_path')
    .eq('id', jobId)
    .maybeSingle();

  const ownerId = session?.userId || savedGen?.userId || genRow?.user_id || null;
  if (!ownerId) {
    return {
      errorResponse: NextResponse.json({ detail: 'Generation not found.' }, { status: 404 }),
    };
  }
  if (ownerId !== authUser.id) {
    return {
      errorResponse: NextResponse.json({ detail: 'Access denied.' }, { status: 403 }),
    };
  }

  const zipBlobPath =
    genRow?.zip_blob_path || buildGenerationBlobPath(ownerId, jobId, 'shorts.zip');
  const zipFilename = buildUniqueZipFilename({ generationId: jobId });

  return {
    ownerId,
    zipBlobPath,
    zipFilename,
    session,
  };
}

async function listSortedGenerationClipBlobs(ownerId: string, jobId: string) {
  const prefix = buildGenerationBlobPath(ownerId, jobId, '');
  const blobPaths = await listGenerationBlobPaths(prefix);
  const entries: Array<{ index: number; entryName: string; blobPath: string }> = [];

  for (const bp of blobPaths) {
    const baseName = bp.split('/').pop() || '';
    const match = baseName.match(/^short_(\d+)\.mp4$/i);
    if (!match) continue;
    const index = Number(match[1]);
    entries.push({
      index,
      entryName: buildUniqueShortFilename({ generationId: jobId, clipIndex: index }),
      blobPath: bp,
    });
  }

  entries.sort((a, b) => a.index - b.index);
  return entries;
}

export async function HEAD(
  _request: Request,
  context: { params: Promise<{ jobId: string }> }
) {
  try {
    const { jobId } = await context.params;
    const resolved = await authorizeZipRequest(jobId);
    if ('errorResponse' in resolved) return resolved.errorResponse;

    if (isAzureStorageConfigured()) {
      const service = getAzureBlobServiceClient();
      const block = service
        ?.getContainerClient(AZURE_VIDEOS_CONTAINER)
        .getBlockBlobClient(resolved.zipBlobPath);
      if (block && (await block.exists())) {
        const props = await block.getProperties();
        return new Response(null, {
          status: 200,
          headers: {
            'Content-Type': 'application/zip',
            ...(typeof props.contentLength === 'number'
              ? { 'Content-Length': String(props.contentLength) }
              : {}),
            'Accept-Ranges': 'bytes',
            'Content-Disposition': `attachment; filename="${resolved.zipFilename}"`,
            'Cache-Control': 'private, no-store',
            'X-Content-Type-Options': 'nosniff',
          },
        });
      }

      const clipEntries = await listSortedGenerationClipBlobs(resolved.ownerId, jobId);
      if (clipEntries.length > 0) {
        return new Response(null, {
          status: 200,
          headers: {
            'Content-Type': 'application/zip',
            'Content-Disposition': `attachment; filename="${resolved.zipFilename}"`,
            'Cache-Control': 'private, no-store',
          },
        });
      }
    }

    if (resolved.session && resolved.session.publicIp && !resolved.session.wiped) {
      return new Response(null, {
        status: 200,
        headers: {
          'Content-Type': 'application/zip',
          'Content-Disposition': `attachment; filename="${resolved.zipFilename}"`,
          'Cache-Control': 'private, no-store',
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
    const resolved = await authorizeZipRequest(jobId);
    if ('errorResponse' in resolved) return resolved.errorResponse;

    if (isAzureStorageConfigured()) {
      const service = getAzureBlobServiceClient();
      const block = service
        ?.getContainerClient(AZURE_VIDEOS_CONTAINER)
        .getBlockBlobClient(resolved.zipBlobPath);

      if (block && (await block.exists())) {
        const rangeHeader = request.headers.get('range');
        const streamRes = await downloadBlobStream(resolved.zipBlobPath, rangeHeader);

        if (streamRes.status === 416) {
          return new Response(null, {
            status: 416,
            headers: {
              ...(typeof streamRes.totalLength === 'number'
                ? { 'Content-Range': `bytes */${streamRes.totalLength}` }
                : {}),
            },
          });
        }

        if (streamRes.readableStream) {
          const headers: Record<string, string> = {
            'Content-Type': streamRes.contentType || 'application/zip',
            'Accept-Ranges': 'bytes',
            'Content-Disposition': `attachment; filename="${resolved.zipFilename}"`,
            'Cache-Control': 'private, no-store',
            'X-Content-Type-Options': 'nosniff',
          };

          if (typeof streamRes.contentLength === 'number') {
            headers['Content-Length'] = String(streamRes.contentLength);
          }

          if (
            streamRes.status === 206 &&
            typeof streamRes.rangeStart === 'number' &&
            typeof streamRes.rangeEnd === 'number' &&
            typeof streamRes.totalLength === 'number'
          ) {
            headers['Content-Range'] = `bytes ${streamRes.rangeStart}-${streamRes.rangeEnd}/${streamRes.totalLength}`;
          }

          return new Response(nodeStreamToWebReadable(streamRes.readableStream), {
            status: streamRes.status,
            headers,
          });
        }
      }

      // Legacy fallback: assemble valid streaming ZIP directly from existing Azure MP4 blobs
      const clipEntries = await listSortedGenerationClipBlobs(resolved.ownerId, jobId);
      if (clipEntries.length > 0) {
        const zipStream = createStreamingZipFromAzureBlobs(clipEntries);
        return new Response(zipStream, {
          status: 200,
          headers: {
            'Content-Type': 'application/zip',
            'Content-Disposition': `attachment; filename="${resolved.zipFilename}"`,
            'Cache-Control': 'private, no-store',
            'X-Content-Type-Options': 'nosniff',
          },
        });
      }
    }

    if (resolved.session && resolved.session.publicIp && !resolved.session.wiped) {
      try {
        const upstream = await fetch(`http://${resolved.session.publicIp}:8080/internal/download/zip`, {
          headers: { 'X-Job-Token': resolved.session.jobToken },
        });

        if (upstream.ok && upstream.body) {
          return new Response(upstream.body, {
            status: 200,
            headers: {
              'Content-Type': 'application/zip',
              'Content-Disposition': `attachment; filename="${resolved.zipFilename}"`,
              'Cache-Control': 'private, no-store',
              'X-Content-Type-Options': 'nosniff',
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

