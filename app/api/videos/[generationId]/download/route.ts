import { NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/src/lib/supabase/server';
import { getSupabaseAdminClient } from '@/src/lib/supabase/admin';
import {
  generateAzureBlobSasUrl,
  downloadBlobStream,
  buildGenerationBlobPath,
} from '@/src/lib/azure-storage';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ generationId: string }> }
) {
  try {
    const { generationId } = await params;
    const url = new URL(request.url);
    const fileParam = url.searchParams.get('file');
    const isZip = url.searchParams.get('type') === 'zip';

    const supabase = await createSupabaseServerClient();
    if (!supabase) {
      return NextResponse.json({ error: 'Supabase server not configured.' }, { status: 503 });
    }

    const {
      data: { user },
      error: userErr,
    } = await supabase.auth.getUser();

    if (userErr || !user) {
      return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
    }

    const admin = getSupabaseAdminClient();

    // Verify ownership in generations or generation_jobs
    const { data: gen } = await admin
      .from('generations')
      .select('id, user_id, zip_blob_path')
      .eq('id', generationId)
      .maybeSingle();

    if (gen && gen.user_id !== user.id) {
      return NextResponse.json({ error: 'Access denied.' }, { status: 403 });
    }

    if (!gen) {
      // Check legacy generation_jobs
      const { data: job } = await admin
        .from('generation_jobs')
        .select('job_id, user_id')
        .eq('job_id', generationId)
        .maybeSingle();

      if (job && job.user_id !== user.id) {
        return NextResponse.json({ error: 'Access denied.' }, { status: 403 });
      }
    }

    const fileName = isZip ? 'shorts.zip' : (fileParam || 'short_1.mp4').replace(/[^a-zA-Z0-9._-]/g, '');
    const blobPath = buildGenerationBlobPath(user.id, generationId, fileName);

    // Try SAS redirect first for fast direct CDN delivery
    const sasUrl = generateAzureBlobSasUrl(blobPath, 3600);
    if (sasUrl) {
      return NextResponse.redirect(sasUrl, 307);
    }

    // Direct stream fallback
    const { readableStream, contentLength, contentType } = await downloadBlobStream(blobPath);
    if (!readableStream) {
      return NextResponse.json({ error: 'Video file not found in storage.' }, { status: 404 });
    }

    // @ts-expect-error Node.js Readable stream into Response
    return new Response(readableStream, {
      headers: {
        'Content-Type': contentType || (isZip ? 'application/zip' : 'video/mp4'),
        'Content-Length': contentLength ? String(contentLength) : '',
        'Content-Disposition': `attachment; filename="${fileName}"`,
      },
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error('[VideoDownload Route Error]:', err);
    return NextResponse.json({ error: msg || 'Failed to download video.' }, { status: 500 });
  }
}
