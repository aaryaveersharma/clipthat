import { NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/src/lib/supabase/server';
import { getSupabaseAdminClient } from '@/src/lib/supabase/admin';
import {
  AZURE_VIDEOS_CONTAINER,
  buildGenerationBlobPath,
  createStreamingZipFromAzureBlobs,
  downloadBlobStream,
  getAzureBlobServiceClient,
  listGenerationBlobPaths,
  nodeStreamToWebReadable,
} from '@/src/lib/azure-storage';
import {
  buildUniqueShortFilename,
  buildUniqueZipFilename,
  extractClipIndex,
} from '@/src/shared/clipthat-config';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

interface ResolvedBlobTarget {
  userId: string;
  isZip: boolean;
  isPreview: boolean;
  safeName: string;
  blobPath: string;
  generationId: string;
}

async function resolveAuthorizedBlob(
  request: Request,
  generationId: string
): Promise<{ errorResponse: Response } | ResolvedBlobTarget> {
  const url = new URL(request.url);
  const fileIdParam = url.searchParams.get('fileId')?.trim() || '';
  const fileParam = url.searchParams.get('file')?.trim() || '';
  const isZip = url.searchParams.get('type') === 'zip';
  const isPreview = url.searchParams.get('preview') === '1';

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return {
      errorResponse: NextResponse.json({ error: 'Supabase server not configured.' }, { status: 503 }),
    };
  }

  const {
    data: { user },
    error: userErr,
  } = await supabase.auth.getUser();

  if (userErr || !user) {
    return {
      errorResponse: NextResponse.json({ error: 'Authentication required.' }, { status: 401 }),
    };
  }

  const admin = getSupabaseAdminClient();
  const { data: gen } = await admin
    .from('generations')
    .select('id, user_id, source_title, zip_blob_path')
    .eq('id', generationId)
    .maybeSingle();

  let ownerId: string | null = gen?.user_id || null;

  if (!gen) {
    const { data: job } = await admin
      .from('generation_jobs')
      .select('job_id, user_id, youtube_url')
      .eq('job_id', generationId)
      .maybeSingle();

    ownerId = job?.user_id || null;
  }

  if (!ownerId) {
    return {
      errorResponse: NextResponse.json({ error: 'Generation not found.' }, { status: 404 }),
    };
  }

  if (ownerId !== user.id) {
    return {
      errorResponse: NextResponse.json({ error: 'Access denied.' }, { status: 403 }),
    };
  }

  if (isZip) {
    const safeName = buildUniqueZipFilename({ generationId });
    const blobPath =
      gen?.zip_blob_path || buildGenerationBlobPath(ownerId, generationId, 'shorts.zip');
    return {
      userId: ownerId,
      isZip: true,
      isPreview: false,
      safeName,
      blobPath,
      generationId,
    };
  }

  // Exact Short resolution: prefer explicit fileId from `generation_files`
  let resolvedFileName = '';
  let resolvedBlobPath = '';

  if (fileIdParam) {
    const { data: fileRow } = await admin
      .from('generation_files')
      .select('id, file_name, blob_path')
      .eq('id', fileIdParam)
      .eq('generation_id', generationId)
      .eq('user_id', ownerId)
      .maybeSingle();

    if (!fileRow) {
      return {
        errorResponse: NextResponse.json({ error: 'Short file not found.' }, { status: 404 }),
      };
    }
    resolvedFileName = fileRow.file_name;
    resolvedBlobPath = fileRow.blob_path;
  } else {
    const sanitizedName = (fileParam || 'short_1.mp4').replace(/[^a-zA-Z0-9._-]/g, '');
    if (!/^short_([1-9]\d?)\.mp4$/i.test(sanitizedName)) {
      return {
        errorResponse: NextResponse.json({ error: 'Invalid Short filename.' }, { status: 400 }),
      };
    }

    const { data: matchedRow } = await admin
      .from('generation_files')
      .select('file_name, blob_path')
      .eq('generation_id', generationId)
      .eq('user_id', ownerId)
      .eq('file_name', sanitizedName)
      .maybeSingle();

    resolvedFileName = matchedRow?.file_name || sanitizedName;
    resolvedBlobPath =
      matchedRow?.blob_path || buildGenerationBlobPath(ownerId, generationId, resolvedFileName);
  }

  const clipIndex = extractClipIndex(resolvedFileName, 1);
  const safeName = buildUniqueShortFilename({
    generationId,
    clipIndex,
    originalFileName: resolvedFileName,
  });

  return {
    userId: ownerId,
    isZip: false,
    isPreview,
    safeName,
    blobPath: resolvedBlobPath,
    generationId,
  };
}

async function listSortedGenerationClipBlobs(userId: string, generationId: string) {
  const prefix = buildGenerationBlobPath(userId, generationId, '');
  const blobPaths = await listGenerationBlobPaths(prefix);
  const clipEntries: Array<{ index: number; entryName: string; blobPath: string }> = [];

  for (const bp of blobPaths) {
    const baseName = bp.split('/').pop() || '';
    const match = baseName.match(/^short_(\d+)\.mp4$/i);
    if (!match) continue;
    const index = Number(match[1]);
    clipEntries.push({
      index,
      entryName: buildUniqueShortFilename({ generationId, clipIndex: index }),
      blobPath: bp,
    });
  }

  clipEntries.sort((a, b) => a.index - b.index);
  return clipEntries;
}

export async function HEAD(
  request: Request,
  { params }: { params: Promise<{ generationId: string }> }
) {
  try {
    const { generationId } = await params;
    const resolved = await resolveAuthorizedBlob(request, generationId);
    if ('errorResponse' in resolved) return resolved.errorResponse;

    const service = getAzureBlobServiceClient();
    if (!service) {
      return new Response(null, { status: 503 });
    }
    const container = service.getContainerClient(AZURE_VIDEOS_CONTAINER);
    const blockBlob = container.getBlockBlobClient(resolved.blobPath);
    const exists = await blockBlob.exists();

    if (!exists) {
      if (resolved.isZip) {
        const clipEntries = await listSortedGenerationClipBlobs(
          resolved.userId,
          resolved.generationId
        );
        if (clipEntries.length > 0) {
          return new Response(null, {
            status: 200,
            headers: {
              'Content-Type': 'application/zip',
              'Content-Disposition': `attachment; filename="${resolved.safeName}"`,
              'Cache-Control': 'private, no-store',
            },
          });
        }
      }
      return new Response(null, { status: 404 });
    }

    const props = await blockBlob.getProperties();
    const disposition = resolved.isPreview
      ? `inline; filename="${resolved.safeName}"`
      : `attachment; filename="${resolved.safeName}"`;

    return new Response(null, {
      status: 200,
      headers: {
        'Content-Type': resolved.isZip ? 'application/zip' : props.contentType || 'video/mp4',
        ...(typeof props.contentLength === 'number'
          ? { 'Content-Length': String(props.contentLength) }
          : {}),
        'Accept-Ranges': 'bytes',
        'Content-Disposition': disposition,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch {
    return new Response(null, { status: 500 });
  }
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ generationId: string }> }
) {
  try {
    const { generationId } = await params;
    const resolved = await resolveAuthorizedBlob(request, generationId);
    if ('errorResponse' in resolved) return resolved.errorResponse;

    const service = getAzureBlobServiceClient();
    if (!service) {
      return NextResponse.json({ error: 'Cloud storage is not configured.' }, { status: 503 });
    }

    const container = service.getContainerClient(AZURE_VIDEOS_CONTAINER);
    const blockBlob = container.getBlockBlobClient(resolved.blobPath);
    const exists = await blockBlob.exists();

    if (!exists) {
      if (resolved.isZip) {
        const clipEntries = await listSortedGenerationClipBlobs(
          resolved.userId,
          resolved.generationId
        );
        if (clipEntries.length > 0) {
          const zipStream = createStreamingZipFromAzureBlobs(clipEntries);
          return new Response(zipStream, {
            status: 200,
            headers: {
              'Content-Type': 'application/zip',
              'Content-Disposition': `attachment; filename="${resolved.safeName}"`,
              'Cache-Control': 'private, no-store',
              'X-Content-Type-Options': 'nosniff',
            },
          });
        }
      }
      return NextResponse.json({ error: 'Video file not found in storage.' }, { status: 404 });
    }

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

    if (!streamRes.readableStream) {
      return NextResponse.json({ error: 'Video file stream unavailable.' }, { status: 404 });
    }

    const disposition = resolved.isPreview
      ? `inline; filename="${resolved.safeName}"`
      : `attachment; filename="${resolved.safeName}"`;

    const headers: Record<string, string> = {
      'Content-Type': resolved.isZip ? 'application/zip' : streamRes.contentType || 'video/mp4',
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
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error('[VideoDownload Route Error]:', err);
    return NextResponse.json({ error: msg || 'Failed to download video.' }, { status: 500 });
  }
}

