import { NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/src/lib/supabase/server';
import { getSupabaseAdminClient } from '@/src/lib/supabase/admin';
import {
  buildGenerationBlobPath,
  generateAzureBlobSasUrl,
  isAzureStorageConfigured,
  listGenerationBlobPaths,
} from '@/src/lib/azure-storage';
import { liveJobs } from '@/src/lib/clipforge-aws';
import { reconcileProcessingJob, type ReconcileResult } from '@/src/lib/azure-ingestion';
import {
  buildUniqueShortFilename,
  buildUniqueZipFilename,
  extractClipIndex,
} from '@/src/shared/clipthat-config';

export const dynamic = 'force-dynamic';

export interface GenerationFileItem {
  id: string;
  generationId: string;
  clipIndex: number;
  fileName: string;
  blobPath: string;
  duration?: number;
  downloadUrl: string;
  proxyDownloadUrl?: string;
  previewUrl: string;
  previewProxyUrl?: string;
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
    const azureEnabled = isAzureStorageConfigured();
    const existingBlobs = azureEnabled
      ? await listGenerationBlobPaths(`users/${user.id}/generations/`)
      : null;

    const results: UserGenerationItem[] = [];
    const seenIds = new Set<string>();

    // 1. Active in-progress background jobs from liveJobs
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
            ? 'YouTube Video'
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
            duration,
            created_at
          )
        `)
        .eq('user_id', user.id)
        .order('created_at', { ascending: false });

      if (!genErr && dbGenerations) {
        for (const gen of dbGenerations) {
          if (seenIds.has(gen.id)) {
            const idx = results.findIndex((r) => r.id === gen.id);
            if (idx !== -1) results.splice(idx, 1);
          }
          seenIds.add(gen.id);

          const sourceTitle = gen.source_title || 'Untitled Video';
          const rawFiles = Array.isArray(gen.generation_files) ? gen.generation_files : [];

          const sortedRawFiles = [...rawFiles]
            .map((f, idx) => ({
              row: f as {
                id: string;
                generation_id: string;
                file_name: string;
                blob_path: string;
                duration?: number;
              },
              clipIndex: extractClipIndex((f as { file_name?: string }).file_name, idx + 1),
            }))
            .filter(({ row }) => !existingBlobs || existingBlobs.has(row.blob_path))
            .sort((a, b) => a.clipIndex - b.clipIndex);

          const files: GenerationFileItem[] = sortedRawFiles.map(({ row: f, clipIndex }) => {
            const uniqueDownloadName = buildUniqueShortFilename({
              generationId: gen.id,
              clipIndex,
              originalFileName: f.file_name,
            });
            const sameOriginDownload = `/api/videos/${encodeURIComponent(gen.id)}/download?fileId=${encodeURIComponent(f.id)}&file=${encodeURIComponent(f.file_name)}`;
            const previewProxyUrl = `${sameOriginDownload}&preview=1`;
            const sasPreview = generateAzureBlobSasUrl(f.blob_path, 86400) || '';
            return {
              id: f.id,
              generationId: gen.id,
              clipIndex,
              fileName: uniqueDownloadName,
              blobPath: f.blob_path,
              duration: f.duration,
              previewUrl: sasPreview || previewProxyUrl,
              previewProxyUrl,
              downloadUrl: sameOriginDownload,
              proxyDownloadUrl: sameOriginDownload,
            };
          });

          const uniqueZipName = buildUniqueZipFilename({ generationId: gen.id });
          const zipBlobPath =
            gen.zip_blob_path || buildGenerationBlobPath(gen.user_id, gen.id, 'shorts.zip');
          const hasStoredZip = !existingBlobs || existingBlobs.has(zipBlobPath);
          const zipAvailable = hasStoredZip || files.length > 0;
          const sameOriginZipUrl = zipAvailable
            ? `/api/videos/${encodeURIComponent(gen.id)}/download?type=zip`
            : undefined;

          results.push({
            id: gen.id,
            userId: gen.user_id,
            sourceTitle,
            sourceReference: gen.source_reference || '',
            status: gen.status || 'completed',
            stage: 'ready',
            shortsCount: files.length || gen.shorts_count || 0,
            zipBlobPath: hasStoredZip ? zipBlobPath : undefined,
            zipFileName: uniqueZipName,
            zipDownloadUrl: sameOriginZipUrl,
            zipProxyUrl: sameOriginZipUrl,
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
        const orphanedProcessing = legacyJobs
          .filter((job) => !seenIds.has(job.job_id) && job.status === 'processing')
          .slice(0, 6);

        const reconcileResults = new Map<string, ReconcileResult>();
        for (let i = 0; i < orphanedProcessing.length; i += 3) {
          const batch = orphanedProcessing.slice(i, i + 3);
          await Promise.all(
            batch.map(async (job) => {
              try {
                const res = await reconcileProcessingJob({
                  jobId: job.job_id,
                  userId: user.id,
                  requestedShorts: job.requested_shorts || 5,
                  youtubeUrl: job.youtube_url,
                  tokensChargedMillitokens: job.tokens_charged_millitokens,
                  createdAt: job.created_at,
                  existingBlobs,
                });
                reconcileResults.set(job.job_id, res);
              } catch {
                // Non-fatal; keep processing state
              }
            })
          );
        }

        for (const job of legacyJobs) {
          if (seenIds.has(job.job_id)) continue;

          const rec = reconcileResults.get(job.job_id);
          const clips = Array.isArray(job.clips) ? job.clips : [];
          let isProcessing = job.status === 'processing';
          let isCompleted = job.status === 'completed' || job.stage === 'ready' || clips.length > 0;
          let isFailed = job.status === 'failed';
          let progressMessage = job.message || '';

          if (isProcessing && rec) {
            if (rec.state === 'completed') {
              isProcessing = false;
              isCompleted = true;
              progressMessage = 'Generation complete and saved permanently to Your Videos.';
            } else if (rec.state === 'failed') {
              isProcessing = false;
              isCompleted = false;
              isFailed = true;
              progressMessage = rec.message;
            }
          }

          if (isFailed) {
            const ageMs = Date.now() - Date.parse(job.updated_at || job.created_at || '');
            if (!Number.isFinite(ageMs) || ageMs > 24 * 60 * 60 * 1000) continue;
          }

          if (!isProcessing && !isCompleted && !isFailed) continue;

          const legacyTitle = job.youtube_url
            ? String(job.youtube_url).replace(/^Upload:\s*/i, '').replace(/\.[^/.]+$/, '')
            : 'Imported Video';

          let sortedClips = [...clips]
            .map((c: { index?: number; duration?: number; duration_sec?: number }, i: number) => ({
              clip: c,
              clipIdx: c.index || i + 1,
            }))
            .filter(({ clipIdx }) => {
              if (!isCompleted || !existingBlobs) return true;
              const bp = buildGenerationBlobPath(user.id, job.job_id, `short_${clipIdx}.mp4`);
              return existingBlobs.has(bp);
            })
            .sort((a, b) => a.clipIdx - b.clipIdx);

          if (isCompleted && sortedClips.length === 0 && existingBlobs) {
            const jobPrefix = buildGenerationBlobPath(user.id, job.job_id, '');
            const discovered: Array<{
              clip: { index?: number; duration?: number; duration_sec?: number };
              clipIdx: number;
            }> = [];
            for (const bp of existingBlobs) {
              if (!bp.startsWith(jobPrefix)) continue;
              const base = bp.split('/').pop() || '';
              const m = base.match(/^short_(\d+)\.mp4$/i);
              if (m) {
                const idx = Number(m[1]);
                discovered.push({ clip: { index: idx, duration_sec: 40 }, clipIdx: idx });
              }
            }
            sortedClips = discovered.sort((a, b) => a.clipIdx - b.clipIdx);
          }

          // Skip legacy completed records whose files no longer exist in storage
          if (isCompleted && !isProcessing && existingBlobs && sortedClips.length === 0) {
            continue;
          }

          seenIds.add(job.job_id);

          const files: GenerationFileItem[] = sortedClips.map(({ clip: c, clipIdx }) => {
            const blobFileName = `short_${clipIdx}.mp4`;
            const uniqueDownloadName = buildUniqueShortFilename({
              generationId: job.job_id,
              clipIndex: clipIdx,
              originalFileName: blobFileName,
            });
            const blobPath = buildGenerationBlobPath(user.id, job.job_id, blobFileName);
            const sameOriginDownload = `/api/jobs/${encodeURIComponent(job.job_id)}/download/clip/${clipIdx}`;
            const previewProxyUrl = `${sameOriginDownload}?preview=1`;
            const sasPreview = generateAzureBlobSasUrl(blobPath, 86400) || '';
            return {
              id: `${job.job_id}_clip_${clipIdx}`,
              generationId: job.job_id,
              clipIndex: clipIdx,
              fileName: uniqueDownloadName,
              blobPath,
              duration: c.duration ?? c.duration_sec,
              previewUrl: sasPreview || previewProxyUrl,
              previewProxyUrl,
              downloadUrl: sameOriginDownload,
              proxyDownloadUrl: sameOriginDownload,
            };
          });

          const uniqueZipName = buildUniqueZipFilename({ generationId: job.job_id });
          const zipAvailable = isCompleted && files.length > 0;
          const sameOriginZipUrl = zipAvailable
            ? `/api/jobs/${encodeURIComponent(job.job_id)}/download/zip`
            : undefined;

          results.push({
            id: job.job_id,
            userId: job.user_id,
            sourceTitle: legacyTitle,
            sourceReference: job.youtube_url || '',
            status: isProcessing ? 'processing' : isFailed ? 'failed' : 'completed',
            stage: isCompleted ? 'ready' : isFailed ? 'failed' : job.stage || 'initializing',
            progressMessage:
              progressMessage || (isProcessing ? 'Your video is being generated. Please wait.' : ''),
            requestedShorts: job.requested_shorts || 5,
            shortsCount: isProcessing
              ? job.requested_shorts || 5
              : files.length || job.generated_shorts || 0,
            zipFileName: uniqueZipName,
            zipDownloadUrl: sameOriginZipUrl,
            zipProxyUrl: sameOriginZipUrl,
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

