import { NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/src/lib/supabase/server';
import { getSupabaseAdminClient } from '@/src/lib/supabase/admin';
import {
  buildGenerationBlobPath,
  generateAzureBlobSasUrl,
} from '@/src/lib/azure-storage';
import { liveJobs } from '@/src/lib/clipforge-aws';
import { buildUniqueShortFilename, buildUniqueZipFilename } from '@/src/shared/clipthat-config';

export const dynamic = 'force-dynamic';

export interface GenerationFileItem {
  id: string;
  generationId: string;
  fileName: string;
  blobPath: string;
  duration?: number;
  downloadUrl: string;
  proxyDownloadUrl?: string;
  previewUrl: string;
}

export interface UserGenerationItem {
  id: string;
  userId: string;
  sourceTitle: string;
  sourceReference: string;
  status: string;
  stage?: string;
  progressMessage?: string;
  requestedShorts?: number;
  shortsCount: number;
  zipBlobPath?: string;
  zipFileName?: string;
  zipDownloadUrl?: string;
  zipProxyUrl?: string;
  tokensUsed?: number;
  createdAt: string;
  completedAt?: string;
  files: GenerationFileItem[];
}

export async function GET() {
  try {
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
    const requestUniqueTag = Date.now().toString(36).slice(-4);
    const results: UserGenerationItem[] = [];
    const seenIds = new Set<string>();

    // 1. Active in-progress background jobs from liveJobs (immediate visibility even before DB lags)
    for (const [jobId, session] of liveJobs.entries()) {
      if (session.userId !== user.id) continue;
      if (session.azureIngested || session.stage === 'cancelled') continue;

      seenIds.add(jobId);
      const isFailed = session.stage === 'failed';
      results.push({
        id: jobId,
        userId: user.id,
        sourceTitle: session.uploadFilename
          ? session.uploadFilename.replace(/\.[^/.]+$/, '')
          : session.youtubeUrl
            ? `YouTube Video`
            : 'Processing Video',
        sourceReference: session.youtubeUrl || session.uploadFilename || '',
        status: isFailed ? 'failed' : 'processing',
        stage: session.stage,
        progressMessage: isFailed
          ? 'Generation failed. Tokens have been refunded.'
          : 'Your video is being generated. Please wait.',
        requestedShorts: session.requestedShorts,
        shortsCount: session.requestedShorts,
        tokensUsed: (session.tokensChargedMillitokens || 0) / 1000,
        createdAt: new Date(session.startedAtMs).toISOString(),
        files: [],
      });
    }

    // 2. Permanent `generations` table (Azure Blob Storage assets)
    try {
      const { data: dbGenerations, error: genErr } = await admin
        .from('generations')
        .select(`
          id,
          user_id,
          source_title,
          source_reference,
          status,
          shorts_count,
          zip_blob_path,
          tokens_used,
          created_at,
          completed_at,
          generation_files (
            id,
            generation_id,
            blob_path,
            file_name,
            file_type,
            duration
          )
        `)
        .eq('user_id', user.id)
        .order('created_at', { ascending: false });

      if (!genErr && dbGenerations) {
        for (const gen of dbGenerations) {
          if (seenIds.has(gen.id)) {
            // Completed record overrides live processing preview
            const idx = results.findIndex((r) => r.id === gen.id);
            if (idx !== -1) results.splice(idx, 1);
          }
          seenIds.add(gen.id);

          const sourceTitle = gen.source_title || 'Untitled Video';
          const rawFiles = Array.isArray(gen.generation_files) ? gen.generation_files : [];
          const files: GenerationFileItem[] = rawFiles.map(
            (
              f: {
                id: string;
                generation_id: string;
                file_name: string;
                blob_path: string;
                duration?: number;
              },
              idx: number
            ) => {
              const uniqueDownloadName = buildUniqueShortFilename({
                generationId: gen.id,
                clipIndex: idx + 1,
                originalFileName: f.file_name,
                sourceTitle,
                uniqueTag: requestUniqueTag,
              });
              const sasPreview = generateAzureBlobSasUrl(f.blob_path, 86400) || '';
              const sasDownload =
                generateAzureBlobSasUrl(f.blob_path, 86400, {
                  contentDisposition: `attachment; filename="${uniqueDownloadName}"`,
                  contentType: 'video/mp4',
                }) || '';
              const proxyDownload = `/api/videos/${gen.id}/download?file=${encodeURIComponent(f.file_name)}`;
              return {
                id: f.id,
                generationId: gen.id,
                fileName: uniqueDownloadName,
                blobPath: f.blob_path,
                duration: f.duration,
                previewUrl: sasPreview || `${proxyDownload}&preview=1`,
                downloadUrl: sasDownload || proxyDownload,
                proxyDownloadUrl: proxyDownload,
              };
            }
          );

          const uniqueZipName = buildUniqueZipFilename({
            generationId: gen.id,
            sourceTitle,
            uniqueTag: requestUniqueTag,
          });
          const zipBlobPath =
            gen.zip_blob_path || buildGenerationBlobPath(gen.user_id, gen.id, 'shorts.zip');
          const sasZipDownload =
            generateAzureBlobSasUrl(zipBlobPath, 86400, {
              contentDisposition: `attachment; filename="${uniqueZipName}"`,
              contentType: 'application/zip',
            }) || '';
          const zipProxyUrl = `/api/videos/${gen.id}/download?type=zip`;

          results.push({
            id: gen.id,
            userId: gen.user_id,
            sourceTitle,
            sourceReference: gen.source_reference || '',
            status: gen.status || 'completed',
            stage: 'ready',
            shortsCount: gen.shorts_count || files.length,
            zipBlobPath: gen.zip_blob_path || undefined,
            zipFileName: uniqueZipName,
            zipDownloadUrl: sasZipDownload || zipProxyUrl,
            zipProxyUrl,
            tokensUsed: gen.tokens_used,
            createdAt: gen.created_at,
            completedAt: gen.completed_at,
            files,
          });
        }
      }
    } catch (err) {
      console.warn('[VideosHistory] Failed querying generations table:', err);
    }

    // 3. Also inspect `generation_jobs` for active processing, recent failed, or completed legacy jobs
    try {
      const { data: legacyJobs } = await admin
        .from('generation_jobs')
        .select('*')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(30);

      if (legacyJobs) {
        for (const job of legacyJobs) {
          if (seenIds.has(job.job_id)) continue;

          const clips = Array.isArray(job.clips) ? job.clips : [];
          const isProcessing = job.status === 'processing';
          const isCompleted = job.status === 'completed' || job.stage === 'ready' || clips.length > 0;
          const isFailed = job.status === 'failed';

          // Only show failed jobs from last 24h so failed history doesn't clutter permanently
          if (isFailed) {
            const ageMs = Date.now() - Date.parse(job.updated_at || job.created_at || '');
            if (!Number.isFinite(ageMs) || ageMs > 24 * 60 * 60 * 1000) continue;
          }

          if (!isProcessing && !isCompleted && !isFailed) continue;

          seenIds.add(job.job_id);
          const legacyTitle = job.youtube_url
            ? String(job.youtube_url).replace(/^Upload:\s*/i, '').replace(/\.[^/.]+$/, '')
            : 'Imported Video';
          const files: GenerationFileItem[] = clips.map(
            (c: { index: number; duration?: number }, i: number) => {
              const clipIdx = c.index || i + 1;
              const blobFileName = `short_${clipIdx}.mp4`;
              const uniqueDownloadName = buildUniqueShortFilename({
                generationId: job.job_id,
                clipIndex: clipIdx,
                originalFileName: blobFileName,
                sourceTitle: legacyTitle,
                uniqueTag: requestUniqueTag,
              });
              const blobPath = `users/${user.id}/generations/${job.job_id}/${blobFileName}`;
              const sasPreview = generateAzureBlobSasUrl(blobPath, 86400) || '';
              const sasDownload =
                generateAzureBlobSasUrl(blobPath, 86400, {
                  contentDisposition: `attachment; filename="${uniqueDownloadName}"`,
                  contentType: 'video/mp4',
                }) || '';
              const proxyUrl = `/api/jobs/${job.job_id}/download/clip/${clipIdx}`;
              return {
                id: `${job.job_id}_clip_${i + 1}`,
                generationId: job.job_id,
                fileName: uniqueDownloadName,
                blobPath,
                duration: c.duration,
                previewUrl: sasPreview || `${proxyUrl}?preview=1`,
                downloadUrl: sasDownload || proxyUrl,
                proxyDownloadUrl: proxyUrl,
              };
            }
          );

          const uniqueZipName = buildUniqueZipFilename({
            generationId: job.job_id,
            sourceTitle: legacyTitle,
            uniqueTag: requestUniqueTag,
          });
          const zipBlobPath = buildGenerationBlobPath(user.id, job.job_id, 'shorts.zip');
          const sasZipDownload =
            isCompleted
              ? generateAzureBlobSasUrl(zipBlobPath, 86400, {
                  contentDisposition: `attachment; filename="${uniqueZipName}"`,
                  contentType: 'application/zip',
                }) || ''
              : '';
          const zipProxyUrl = isCompleted ? `/api/jobs/${job.job_id}/download/zip` : undefined;

          results.push({
            id: job.job_id,
            userId: job.user_id,
            sourceTitle: legacyTitle,
            sourceReference: job.youtube_url || '',
            status: isProcessing ? 'processing' : isFailed ? 'failed' : 'completed',
            stage: job.stage || (isProcessing ? 'initializing' : 'ready'),
            progressMessage: job.message || (isProcessing ? 'Your video is being generated. Please wait.' : ''),
            requestedShorts: job.requested_shorts || 5,
            shortsCount: isProcessing
              ? job.requested_shorts || 5
              : job.generated_shorts || files.length,
            zipFileName: uniqueZipName,
            zipDownloadUrl: isCompleted ? sasZipDownload || zipProxyUrl : undefined,
            zipProxyUrl,
            tokensUsed: job.tokens_charged_millitokens ? job.tokens_charged_millitokens / 1000 : 0,
            createdAt: job.created_at,
            completedAt: job.ready_at || job.updated_at,
            files,
          });
        }
      }
    } catch {
      // Ignore legacy job query errors
    }

    // Sort newest first across combined sources
    results.sort((a, b) => Date.parse(b.createdAt || '') - Date.parse(a.createdAt || ''));

    return NextResponse.json({ generations: results });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error('[VideosHistory Route Error]:', err);
    return NextResponse.json({ error: msg || 'Failed to retrieve video history.' }, { status: 500 });
  }
}
