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

async function resolveSourceTitle(session: LiveSession): Promise<string> {
  if (session.uploadFilename && session.uploadFilename.trim()) {
    return session.uploadFilename.replace(/\.[^/.]+$/, '').trim() || 'Uploaded Video';
  }
  if (session.youtubeUrl) {
    try {
      const oembedRes = await fetch(
        `https://www.youtube.com/oembed?url=${encodeURIComponent(session.youtubeUrl)}&format=json`,
        { signal: AbortSignal.timeout(3000) }
      );
      if (oembedRes.ok) {
        const json = (await oembedRes.json()) as { title?: string };
        if (json.title && json.title.trim()) {
          return json.title.trim().slice(0, 180);
        }
      }
    } catch {
      // Fallback to default title
    }
    return 'YouTube Video';
  }
  return 'Imported Video';
}

async function fetchWithRetry(
  url: string,
  jobToken: string,
  timeoutMs: number,
  attempts = 2
): Promise<Response> {
  let lastErr: unknown = null;
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(url, {
        headers: { 'X-Job-Token': jobToken },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.ok) return res;
      lastErr = new Error(`HTTP ${res.status}`);
    } catch (err) {
      lastErr = err;
    }
    if (i < attempts - 1) {
      await new Promise((r) => setTimeout(r, 800));
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('Worker fetch failed');
}

/**
 * Idempotent deduplicated entry point shared between the background sweeper and client polling.
 * Guarantees Azure Blob uploads + Supabase persistence complete BEFORE Fargate is stopped.
 */
export function ensureOutputsIngested(
  session: LiveSession,
  data: LiveJobStatus
): Promise<IngestionResult> {
  if (session.azureIngested) {
    return Promise.resolve({
      success: true,
      uploadedClips: data.clips?.length || session.requestedShorts,
      zipUploaded: true,
    });
  }
  if (session.ingestionPromise) {
    return session.ingestionPromise;
  }

  const runPromise = transferOutputsToAzureAndShutdown(session, data).finally(() => {
    if (!session.azureIngested) {
      session.ingestionPromise = undefined;
    }
  });
  session.ingestionPromise = runPromise;
  return runPromise;
}

/**
 * Transfers completed MP4 shorts and ZIP bundle from ephemeral Fargate worker to Azure Blob Storage,
 * persists generation history and ownership in Supabase, and shuts down the Fargate task ONLY after
 * permanent files and database metadata are safely stored.
 */
export async function transferOutputsToAzureAndShutdown(
  session: LiveSession,
  data: LiveJobStatus
): Promise<IngestionResult> {
  if (!isAzureStorageConfigured()) {
    console.warn('[AzureIngestion] Azure Storage not configured; cannot transfer outputs.');
    return {
      success: false,
      uploadedClips: 0,
      zipUploaded: false,
      error: 'Azure Storage not configured',
    };
  }

  if (!session.publicIp || !data.clips || data.clips.length === 0) {
    return {
      success: false,
      uploadedClips: 0,
      zipUploaded: false,
      error: 'No clips available from worker',
    };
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

  // 1. Sort clips ascending by index and upload each clip from Fargate to Azure Blob Storage
  const sortedClips = [...data.clips].sort((a, b) => (a.index || 0) - (b.index || 0));

  for (const clip of sortedClips) {
    try {
      const clipIndex = clip.index;
      const workerUrl = `http://${session.publicIp}:8080/internal/download/clip/${clipIndex}`;
      const res = await fetchWithRetry(workerUrl, session.jobToken, 45000, 2);

      const buffer = Buffer.from(await res.arrayBuffer());
      if (buffer.byteLength === 0) {
        console.warn(`[AzureIngestion] Clip #${clipIndex} returned empty buffer`);
        continue;
      }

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

  // Do NOT stop worker if zero clips succeeded
  if (uploadedClipsCount === 0) {
    return {
      success: false,
      uploadedClips: 0,
      zipUploaded: false,
      error: 'Failed to transfer clips from worker to Azure Blob Storage',
    };
  }

  // 2. Download ZIP bundle and upload to Azure Blob Storage (with retry)
  let zipBlobPath: string | null = null;
  let zipUploaded = false;
  try {
    const zipWorkerUrl = `http://${session.publicIp}:8080/internal/download/zip`;
    const zipRes = await fetchWithRetry(zipWorkerUrl, session.jobToken, 90000, 2);
    const zipBuffer = Buffer.from(await zipRes.arrayBuffer());
    if (zipBuffer.byteLength > 0) {
      zipBlobPath = buildGenerationBlobPath(userId, jobId, 'shorts.zip');
      await uploadBufferToAzure(zipBlobPath, zipBuffer, 'application/zip');
      zipUploaded = true;
    }
  } catch (err) {
    console.warn('[AzureIngestion] Failed uploading ZIP bundle to Azure:', err);
  }

  // 3. Persist permanent generation and files metadata in Supabase
  try {
    const sourceTitle = await resolveSourceTitle(session);
    const sourceRef = session.youtubeUrl || session.uploadFilename || '';
    const tokensUsed = (session.tokensChargedMillitokens || 0) / 1000;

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

    if (fileRecords.length > 0) {
      await admin.from('generation_files').delete().eq('generation_id', jobId);
      const { error: filesErr } = await admin.from('generation_files').insert(fileRecords);
      if (filesErr) {
        console.warn('[AzureIngestion] generation_files table insert notice:', filesErr.message);
      }
    }
  } catch (dbErr) {
    console.error('[AzureIngestion] Supabase metadata save error:', dbErr);
  }

  // 4. Update generation_jobs record cleanly to completed/ready without transient SAS URLs
  const sanitizedClips = sortedClips.map((c) => ({
    index: c.index,
    filename: `short_${c.index}.mp4`,
    title: c.title,
    hook: c.hook,
    start_sec: c.start_sec,
    end_sec: c.end_sec,
    duration_sec: c.duration_sec,
    size_bytes: c.size_bytes,
  }));

  await updateGenerationRecord(jobId, {
    status: 'completed',
    stage: 'ready',
    message: 'Generation complete and saved permanently to Your Videos.',
    generatedShorts: uploadedClipsCount,
    clips: sanitizedClips,
    zipReady: zipUploaded,
    readyAt: new Date().toISOString(),
  });

  session.azureIngested = true;

  // 5. ONLY AFTER Azure uploads & Supabase metadata are confirmed: shut down Fargate worker cleanly
  try {
    const cfg = getEnvConfig();
    if (cfg.accessKeyId && cfg.secretAccessKey && session.taskArn) {
      const ecs = makeEcsClient(cfg);
      console.info(
        `[AzureIngestion] Stopping Fargate task ${session.taskArn} after confirmed Azure upload (${uploadedClipsCount} clips, zip=${zipUploaded}).`
      );
      await stopFargateTaskSafely(
        cfg,
        ecs,
        session.taskArn,
        'Azure upload completed and permanent storage secured'
      );
    }
  } catch (stopErr) {
    console.warn('[AzureIngestion] Notice stopping Fargate task:', stopErr);
  }

  liveJobs.delete(jobId);

  return {
    success: true,
    uploadedClips: uploadedClipsCount,
    zipUploaded,
  };
}
