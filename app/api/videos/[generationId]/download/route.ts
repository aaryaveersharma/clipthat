import { NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/src/lib/supabase/server';
import { getSupabaseAdminClient } from '@/src/lib/supabase/admin';
import {
  AZURE_VIDEOS_CONTAINER,
  buildGenerationBlobPath,
  downloadBlobStream,
  generateAzureBlobSasUrl,
  getAzureBlobServiceClient,
} from '@/src/lib/azure-storage';

import { buildUniqueShortFilename, buildUniqueZipFilename } from '@/src/shared/clipthat-config';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

async function resolveAuthorizedBlob(request: Request, generationId: string) {
  const url = new URL(request.url);
  const fileParam = url.searchParams.get('file');
  const isZip = url.searchParams.get('type') === 'zip';
  const isPreview = url.searchParams.get('preview') === '1';

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return { errorResponse: NextResponse.json({ error: 'Supabase server not configured.' }, { status: 503 }) };
  }

  const {
    data: { user },
    error: userErr,
  } = await supabase.auth.getUser();

  if (userErr || !user) {
    return { errorResponse: NextResponse.json({ error: 'Authentication required.' }, { status: 401 }) };
  }

  const admin = getSupabaseAdminClient();
  const { data: gen } = await admin
    .from('generations')
    .select('id, user_id, source_title, zip_blob_path')
    .eq('id', generationId)
    .maybeSingle();

  if (gen && gen.user_id !== user.id) {
    return { errorResponse: NextResponse.json({ error: 'Access denied.' }, { status: 403 }) };
  }

  let sourceTitle: string | null = gen?.source_title || null;

  if (!gen) {
    const { data: job } = await admin
      .from('generation_jobs')
      .select('job_id, user_id, youtube_url')
      .eq('job_id', generationId)
      .maybeSingle();

    if (job && job.user_id !== user.id) {
      return { errorResponse: NextResponse.json({ error: 'Access denied.' }, { status: 403 }) };
    }
    if (!sourceTitle && job?.youtube_url) {
      sourceTitle = String(job.youtube_url);
    }
  }

  const rawFileName = (fileParam || 'short_1.mp4').replace(/[^a-zA-Z0-9._-]/g, '');
  const blobFileName = isZip ? 'shorts.zip' : rawFileName;
  const dlParam = url.searchParams.get('dl');
  const uniqueTag = (dlParam || Date.now().toString(36).slice(-4))
    .replace(/[^a-zA-Z0-9]/g, '')
    .slice(0, 8);

  const safeName = isZip
    ? buildUniqueZipFilename({ generationId, sourceTitle, uniqueTag })
    : buildUniqueShortFilename({
        generationId,
        originalFileName: rawFileName,
        sourceTitle,
        uniqueTag,
      });

  const blobPath =
    isZip && gen?.zip_blob_path
      ? gen.zip_blob_path
      : buildGenerationBlobPath(user.id, generationId, blobFileName);

  return {
    user,
    isZip,
    isPreview,
    safeName,
    blobPath,
  };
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
      return new Response(null, { status: 404 });
    }
    const props = await blockBlob.getProperties();
    return new Response(null, {
      status: 200,
      headers: {
        'Content-Type': resolved.isZip ? 'application/zip' : props.contentType || 'video/mp4',
        ...(props.contentLength ? { 'Content-Length': String(props.contentLength) } : {}),
        'Content-Disposition': `attachment; filename="${resolved.safeName}"`,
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
    if (service) {
      const container = service.getContainerClient(AZURE_VIDEOS_CONTAINER);
      const blockBlob = container.getBlockBlobClient(resolved.blobPath);
      const exists = await blockBlob.exists();
      if (!exists) {
        return NextResponse.json({ error: 'Video file not found in storage.' }, { status: 404 });
      }

      if (resolved.isPreview && !resolved.isZip) {
        const previewSasUrl = generateAzureBlobSasUrl(resolved.blobPath, 3600);
        if (previewSasUrl) {
          return NextResponse.redirect(previewSasUrl, 307);
        }
      } else {
        const downloadSasUrl = generateAzureBlobSasUrl(resolved.blobPath, 3600, {
          contentDisposition: `attachment; filename="${resolved.safeName}"`,
          contentType: resolved.isZip ? 'application/zip' : 'video/mp4',
        });
        if (downloadSasUrl) {
          return NextResponse.redirect(downloadSasUrl, 307);
        }
      }
    }

    // Fallback stream from private Azure Blob Storage with attachment headers
    const { readableStream, contentLength, contentType } = await downloadBlobStream(resolved.blobPath);
    if (!readableStream) {
      return NextResponse.json({ error: 'Video file not found in storage.' }, { status: 404 });
    }

    const disposition = resolved.isPreview
      ? `inline; filename="${resolved.safeName}"`
      : `attachment; filename="${resolved.safeName}"`;

    // @ts-expect-error Node.js Readable stream into Response
    return new Response(readableStream, {
      status: 200,
      headers: {
        'Content-Type': resolved.isZip ? 'application/zip' : contentType || 'video/mp4',
        ...(contentLength ? { 'Content-Length': String(contentLength) } : {}),
        'Content-Disposition': disposition,
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error('[VideoDownload Route Error]:', err);
    return NextResponse.json({ error: msg || 'Failed to download video.' }, { status: 500 });
  }
}
