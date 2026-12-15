import { NextResponse } from 'next/server';
import { liveJobs, type LiveSession } from '@/src/lib/clipforge-aws';
import { getAuthenticatedUserProfile, getGenerationRecord } from '@/src/lib/supabase-store';
import { getSupabaseAdminClient } from '@/src/lib/supabase/admin';
import {
  AZURE_VIDEOS_CONTAINER,
  buildGenerationBlobPath,
  downloadBlobStream,
  getAzureBlobServiceClient,
  isAzureStorageConfigured,
  nodeStreamToWebReadable,
} from '@/src/lib/azure-storage';
import { buildUniqueShortFilename, extractClipIndex } from '@/src/shared/clipthat-config';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

async function authorizeClipRequest(jobId: string, idxNum: number): Promise<
  | { errorResponse: Response }
  | {
      ownerId: string;
      blobPath: string;
      downloadFilename: string;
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
    .select('id, user_id')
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

  const { data: files } = await admin
    .from('generation_files')
    .select('file_name, blob_path')
    .eq('generation_id', jobId)
    .eq('user_id', ownerId);

  const matchedFile = Array.isArray(files)
    ? files.find((f) => extractClipIndex(f.file_name, -1) === idxNum)
    : undefined;

  const blobPath =
    matchedFile?.blob_path || buildGenerationBlobPath(ownerId, jobId, `short_${idxNum}.mp4`);
  const downloadFilename = buildUniqueShortFilename({
    generationId: jobId,
    clipIndex: idxNum,
  });

  return {
    ownerId,
    blobPath,
    downloadFilename,
    session,
  };
}

export async function HEAD(
  request: Request,
  context: { params: Promise<{ jobId: string; clipIdx: string }> }
) {
  try {
    const { jobId, clipIdx } = await context.params;
    const idxNum = Number(clipIdx);
    if (!Number.isInteger(idxNum) || idxNum < 1 || idxNum > 5) {
      return new Response(null, { status: 400 });
    }

    const resolved = await authorizeClipRequest(jobId, idxNum);
    if ('errorResponse' in resolved) return resolved.errorResponse;

    const url = new URL(request.url);
    const isPreview = url.searchParams.get('preview') === '1';
    const disposition = isPreview
      ? `inline; filename="${resolved.downloadFilename}"`
      : `attachment; filename="${resolved.downloadFilename}"`;

    if (isAzureStorageConfigured()) {
      const service = getAzureBlobServiceClient();
      const block = service
        ?.getContainerClient(AZURE_VIDEOS_CONTAINER)
        .getBlockBlobClient(resolved.blobPath);
      if (block && (await block.exists())) {
        const props = await block.getProperties();
        return new Response(null, {
          status: 200,
          headers: {
            'Content-Type': props.contentType || 'video/mp4',
            ...(typeof props.contentLength === 'number'
              ? { 'Content-Length': String(props.contentLength) }
              : {}),
            'Accept-Ranges': 'bytes',
            'Content-Disposition': disposition,
            'Cache-Control': 'private, no-store',
            'X-Content-Type-Options': 'nosniff',
          },
        });
      }
    }

    if (resolved.session && resolved.session.publicIp && !resolved.session.wiped) {
      return new Response(null, {
        status: 200,
        headers: {
          'Content-Type': 'video/mp4',
          'Content-Disposition': disposition,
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
  context: { params: Promise<{ jobId: string; clipIdx: string }> }
) {
  try {
    const { jobId, clipIdx } = await context.params;
    const idxNum = Number(clipIdx);
    if (!Number.isInteger(idxNum) || idxNum < 1 || idxNum > 5) {
      return NextResponse.json({ detail: 'Invalid clip index.' }, { status: 400 });
    }

    const resolved = await authorizeClipRequest(jobId, idxNum);
    if ('errorResponse' in resolved) return resolved.errorResponse;

    const url = new URL(request.url);
    const isPreview = url.searchParams.get('preview') === '1';
    const disposition = isPreview
      ? `inline; filename="${resolved.downloadFilename}"`
      : `attachment; filename="${resolved.downloadFilename}"`;

    if (isAzureStorageConfigured()) {
      const service = getAzureBlobServiceClient();
      const block = service
        ?.getContainerClient(AZURE_VIDEOS_CONTAINER)
        .getBlockBlobClient(resolved.blobPath);

      if (block && (await block.exists())) {
        const rangeHeader = request.headers.get('range');
        const streamRes = await downloadBlobStream(resolved.blobPath, rangeHeader);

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
            'Content-Type': streamRes.contentType || 'video/mp4',
            'Accept-Ranges': 'bytes',
            'Content-Disposition': disposition,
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
    }

    if (resolved.session && resolved.session.publicIp && !resolved.session.wiped) {
      try {
        const upstream = await fetch(
          `http://${resolved.session.publicIp}:8080/internal/download/clip/${idxNum}`,
          { headers: { 'X-Job-Token': resolved.session.jobToken } }
        );

        if (upstream.ok && upstream.body) {
          return new Response(upstream.body, {
            status: 200,
            headers: {
              'Content-Type': 'video/mp4',
              'Content-Disposition': disposition,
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
      { detail: 'Short clip is not ready in storage yet.' },
      { status: 404 }
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to stream Short clip.';
    return NextResponse.json({ detail: msg }, { status: 500 });
  }
}

