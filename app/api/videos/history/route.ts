import { NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/src/lib/supabase/server';
import { getSupabaseAdminClient } from '@/src/lib/supabase/admin';
import { generateAzureBlobSasUrl } from '@/src/lib/azure-storage';

export interface GenerationFileItem {
  id: string;
  generationId: string;
  fileName: string;
  blobPath: string;
  duration?: number;
  downloadUrl: string;
  previewUrl: string;
}

export interface UserGenerationItem {
  id: string;
  userId: string;
  sourceTitle: string;
  sourceReference: string;
  status: string;
  shortsCount: number;
  zipBlobPath?: string;
  zipDownloadUrl?: string;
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
    const results: UserGenerationItem[] = [];

    // 1. Query permanent `generations` table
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
          const rawFiles = Array.isArray(gen.generation_files) ? gen.generation_files : [];
          const files: GenerationFileItem[] = rawFiles.map((f: {
            id: string;
            generation_id: string;
            file_name: string;
            blob_path: string;
            duration?: number;
          }) => {
            const sas = generateAzureBlobSasUrl(f.blob_path, 86400) || '';
            const proxyDownload = `/api/videos/${gen.id}/download?file=${encodeURIComponent(f.file_name)}`;
            return {
              id: f.id,
              generationId: gen.id,
              fileName: f.file_name,
              blobPath: f.blob_path,
              duration: f.duration,
              previewUrl: sas || proxyDownload,
              downloadUrl: proxyDownload,
            };
          });

          const zipSas = gen.zip_blob_path ? generateAzureBlobSasUrl(gen.zip_blob_path, 86400) : null;
          const zipDownloadUrl = `/api/videos/${gen.id}/download?type=zip`;

          results.push({
            id: gen.id,
            userId: gen.user_id,
            sourceTitle: gen.source_title || 'Untitled Video',
            sourceReference: gen.source_reference || '',
            status: gen.status || 'completed',
            shortsCount: gen.shorts_count || files.length,
            zipBlobPath: gen.zip_blob_path || undefined,
            zipDownloadUrl: zipSas || zipDownloadUrl,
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

    // 2. Also check `generation_jobs` table for any completed jobs with clips
    try {
      const { data: legacyJobs } = await admin
        .from('generation_jobs')
        .select('*')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(20);

      if (legacyJobs) {
        for (const job of legacyJobs) {
          // Avoid duplicate if already converted to generations
          if (results.some((r) => r.id === job.job_id)) continue;

          const clips = Array.isArray(job.clips) ? job.clips : [];
          if (clips.length === 0 && job.stage !== 'ready') continue;

          const files: GenerationFileItem[] = clips.map((c: { index: number; duration?: number }, i: number) => {
            const fileName = `short_${c.index || i + 1}.mp4`;
            const blobPath = `users/${user.id}/generations/${job.job_id}/${fileName}`;
            const sas = generateAzureBlobSasUrl(blobPath, 86400) || '';
            const downloadUrl = `/api/jobs/${job.job_id}/download/clip/${c.index || i + 1}`;
            return {
              id: `${job.job_id}_clip_${i + 1}`,
              generationId: job.job_id,
              fileName,
              blobPath,
              duration: c.duration,
              previewUrl: sas || downloadUrl,
              downloadUrl,
            };
          });

          results.push({
            id: job.job_id,
            userId: job.user_id,
            sourceTitle: job.youtube_url ? `YouTube Video: ${job.youtube_url}` : 'Imported Video',
            sourceReference: job.youtube_url || '',
            status: job.status || 'ready',
            shortsCount: job.generated_shorts || files.length,
            zipDownloadUrl: `/api/jobs/${job.job_id}/download/zip`,
            tokensUsed: job.tokens_charged_millitokens ? job.tokens_charged_millitokens / 1000 : 0,
            createdAt: job.created_at,
            completedAt: job.ready_at || job.updated_at,
            files,
          });
        }
      }
    } catch {
      // Ignore legacy job errors
    }

    return NextResponse.json({ generations: results });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error('[VideosHistory Route Error]:', err);
    return NextResponse.json({ error: msg || 'Failed to retrieve video history.' }, { status: 500 });
  }
}
