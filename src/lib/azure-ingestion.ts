import { getSupabaseAdminClient } from '@/src/lib/supabase/admin';
import {
  uploadBufferToAzure,
  buildGenerationBlobPath,
  isAzureStorageConfigured,
} from '@/src/lib/azure-storage';
import {
  getEnvConfig,
  makeEcsClient,
  stopFargateTaskSafely,
  type LiveSession,
  type LiveJobStatus,
  updateGenerationRecord,
  liveJobs,
} from '@/src/lib/clipforge-aws';

export interface IngestionResult {
  success: boolean;
  uploadedClips: number;
  zipUploaded: boolean;
  error?: string;
}

/**
 * Transfers completed MP4 shorts and ZIP bundle from ephemeral Fargate worker to Azure Blob Storage,
 * persists generation history and ownership in Supabase, and immediately shuts down the Fargate task.
 */
export async function transferOutputsToAzureAndShutdown(
  session: LiveSession,
  data: LiveJobStatus
): Promise<IngestionResult> {
  if (!isAzureStorageConfigured()) {
    console.warn('[AzureIngestion] Azure Storage not configured; cannot transfer outputs.');
    return { success: false, uploadedClips: 0, zipUploaded: false, error: 'Azure Storage not configured' };
  }

  if (!session.publicIp || !data.clips || data.clips.length === 0) {
    return { success: false, uploadedClips: 0, zipUploaded: false, error: 'No clips available from worker' };
  }

  const userId = session.userId || 'anonymous';
  const jobId = session.jobId;
  const admin = getSupabaseAdminClient();

  let uploadedClipsCount = 0;
  const fileRecords: {
    generation_id: string;
    user_id: string;
    blob_path: string;
    file_name: string;
    file_type: string;
    duration: number;
  }[] = [];

  // 1. Download each clip from Fargate and upload directly to Azure Blob Storage
  for (const clip of data.clips) {
    try {
      const clipIndex = clip.index;
      const workerUrl = `http://${session.publicIp}:8080/internal/download/clip/${clipIndex}`;
      const res = await fetch(workerUrl, {
        headers: { 'X-Job-Token': session.jobToken },
        signal: AbortSignal.timeout(30000), // 30s timeout per clip
      });

      if (!res.ok) {
        console.warn(`[AzureIngestion] Worker clip #${clipIndex} download returned ${res.status}`);
        continue;
      }

      const buffer = Buffer.from(await res.arrayBuffer());
      const fileName = `short_${clipIndex}.mp4`;
      const blobPath = buildGenerationBlobPath(userId, jobId, fileName);

      await uploadBufferToAzure(blobPath, buffer, 'video/mp4');
      uploadedClipsCount++;

      fileRecords.push({
        generation_id: jobId,
        user_id: userId,
        blob_path: blobPath,
        file_name: fileName,
        file_type: 'video/mp4',
        duration: clip.duration_sec || 0,
      });
    } catch (err) {
      console.error(`[AzureIngestion] Failed uploading clip #${clip.index} to Azure:`, err);
    }
  }

  // 2. Download ZIP bundle and upload to Azure Blob Storage
  let zipBlobPath: string | null = null;
  let zipUploaded = false;
  try {
    const zipWorkerUrl = `http://${session.publicIp}:8080/internal/download/zip`;
    const zipRes = await fetch(zipWorkerUrl, {
      headers: { 'X-Job-Token': session.jobToken },
      signal: AbortSignal.timeout(60000), // 60s timeout for zip
    });

    if (zipRes.ok) {
      const zipBuffer = Buffer.from(await zipRes.arrayBuffer());
      zipBlobPath = buildGenerationBlobPath(userId, jobId, 'shorts.zip');
      await uploadBufferToAzure(zipBlobPath, zipBuffer, 'application/zip');
      zipUploaded = true;
    }
  } catch (err) {
    console.warn('[AzureIngestion] Failed uploading ZIP bundle to Azure:', err);
  }

  // 3. Persist permanent generation and files metadata in Supabase
  try {
    const sourceTitle = session.youtubeUrl ? `YouTube Video` : 'Imported Video';
    const sourceRef = session.youtubeUrl || '';
    const tokensUsed = (session.tokensChargedMillitokens || 0) / 1000;

    // Insert generation record
    const { error: genErr } = await admin.from('generations').upsert({
      id: jobId,
      user_id: userId,
      source_title: sourceTitle,
      source_reference: sourceRef,
      status: 'completed',
      shorts_count: uploadedClipsCount,
      zip_blob_path: zipBlobPath,
      tokens_used: tokensUsed,
      created_at: new Date(session.startedAtMs).toISOString(),
      completed_at: new Date().toISOString(),
    });

    if (genErr) {
      console.warn('[AzureIngestion] generations table upsert notice:', genErr.message);
    }

    // Insert generation files records
    if (fileRecords.length > 0) {
      const { error: filesErr } = await admin.from('generation_files').upsert(fileRecords);
      if (filesErr) {
        console.warn('[AzureIngestion] generation_files table upsert notice:', filesErr.message);
      }
    }
  } catch (dbErr) {
    console.error('[AzureIngestion] Supabase metadata save error:', dbErr);
  }

  // 4. Update legacy generation_jobs record
  await updateGenerationRecord(jobId, {
    status: 'completed',
    stage: 'ready',
    message: 'Generation completed and permanently stored in Azure Blob Storage.',
    generatedShorts: uploadedClipsCount,
    clips: data.clips,
    zipReady: zipUploaded,
    readyAt: new Date().toISOString(),
  });

  // 5. CRITICAL: Immediately shut down Fargate worker
  // Once files are uploaded to Azure and metadata is saved in Supabase, Fargate task MUST exit immediately.
  try {
    const cfg = getEnvConfig();
    if (cfg.accessKeyId && cfg.secretAccessKey && session.taskArn) {
      const ecs = makeEcsClient(cfg);
      console.info(`[AzureIngestion] Stopping Fargate task ${session.taskArn} immediately after successful Azure upload...`);
      await stopFargateTaskSafely(cfg, ecs, session.taskArn, 'Azure upload completed and permanent storage secured');
    }
  } catch (stopErr) {
    console.warn('[AzureIngestion] Notice stopping Fargate task:', stopErr);
  }

  // Remove from liveJobs tracking so no further polling or retention countdown occurs
  liveJobs.delete(jobId);

  return {
    success: true,
    uploadedClips: uploadedClipsCount,
    zipUploaded,
  };
}
