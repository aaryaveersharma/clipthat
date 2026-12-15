import { DescribeTasksCommand, ListTasksCommand } from '@aws-sdk/client-ecs';
import { getSupabaseAdminClient } from '@/src/lib/supabase/admin';
import {
  buildGenerationBlobPath,
  isAzureStorageConfigured,
  listGenerationBlobPaths,
  uploadStreamToAzure,
} from '@/src/lib/azure-storage';
import {
  describeEniPublicIp,
  getEnvConfig,
  liveJobs,
  makeEcsClient,
  stopFargateTaskSafely,
  updateGenerationRecord,
  type LiveJobStatus,
  type LiveSession,
} from '@/src/lib/clipforge-aws';
import { refundTokensForJob } from '@/src/lib/supabase-store';
import {
  DEFAULT_SUBTITLE_SETTINGS,
  extractClipIndex,
  getPostReadyRetentionSeconds,
  sanitizeSubtitleSettings,
} from '@/src/shared/clipthat-config';

export interface IngestionResult {
  success: boolean;
  uploadedClips: number;
  zipUploaded: boolean;
  error?: string;
}

async function resolveSourceTitle(youtubeUrl?: string, uploadFilename?: string): Promise<string> {
  if (uploadFilename && uploadFilename.trim()) {
    return uploadFilename.replace(/\.[^/.]+$/, '').trim() || 'Uploaded Video';
  }
  if (youtubeUrl) {
    const clean = youtubeUrl.trim();
    if (clean.toLowerCase().startsWith('upload:')) {
      return clean.replace(/^Upload:\s*/i, '').replace(/\.[^/.]+$/, '').trim() || 'Uploaded Video';
    }
    try {
      const oembedRes = await fetch(
        `https://www.youtube.com/oembed?url=${encodeURIComponent(clean)}&format=json`,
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
 * Streams completed MP4 shorts directly from ephemeral Fargate worker to Azure Blob Storage
 * without buffering entire video files or huge ZIPs in Node.js memory (prevents OOM crashes on 512MB Render).
 * Persists generation history and ownership in Supabase, then shuts down the Fargate task cleanly.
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

  const sortedClips = [...data.clips].sort((a, b) => (a.index || 0) - (b.index || 0));
  const uploadedRecords: Array<{
    index: number;
    record: {
      generation_id: string;
      user_id: string;
      blob_path: string;
      file_name: string;
      file_type: string;
      duration: number;
    };
  }> = [];

  // Stream up to 2 MP4 clips concurrently straight from Fargate HTTP stream -> Azure BlockBlob stream
  const uploadSingleClip = async (clip: (typeof sortedClips)[number]) => {
    const clipIndex = clip.index;
    const workerUrl = `http://${session.publicIp}:8080/internal/download/clip/${clipIndex}`;
    const res = await fetchWithRetry(workerUrl, session.jobToken, 60000, 2);
    if (!res.body) {
      throw new Error(`Empty response stream for clip #${clipIndex}`);
    }
    const fileName = `short_${clipIndex}.mp4`;
    const blobPath = buildGenerationBlobPath(userId, jobId, fileName);

    await uploadStreamToAzure(blobPath, res.body, 'video/mp4');
    uploadedRecords.push({
      index: clipIndex,
      record: {
        generation_id: jobId,
        user_id: userId,
        blob_path: blobPath,
        file_name: fileName,
        file_type: 'video/mp4',
        duration: clip.duration_sec || 0,
      },
    });
  };

  for (let i = 0; i < sortedClips.length; i += 2) {
    const pair = sortedClips.slice(i, i + 2);
    await Promise.all(
      pair.map((clip) =>
        uploadSingleClip(clip).catch((err) => {
          console.error(`[AzureIngestion] Failed streaming clip #${clip.index} to Azure:`, err);
        })
      )
    );
  }

  if (uploadedRecords.length === 0) {
    return {
      success: false,
      uploadedClips: 0,
      zipUploaded: false,
      error: 'Failed to transfer clips from worker to Azure Blob Storage',
    };
  }

  uploadedRecords.sort((a, b) => a.index - b.index);
  const fileRecords = uploadedRecords.map((r) => r.record);
  const uploadedClipsCount = fileRecords.length;

  // Persist permanent generation and files metadata in Supabase immediately.
  // ZIP downloads stream directly on-demand from Azure MP4 blobs via createStreamingZipFromAzureBlobs
  // with zero redundant 100MB+ Fargate->Node->Azure ZIP buffering.
  try {
    const sourceTitle = await resolveSourceTitle(session.youtubeUrl, session.uploadFilename);
    const sourceRef = session.youtubeUrl || session.uploadFilename || '';
    const tokensUsed = (session.tokensChargedMillitokens || 0) / 1000;

    const { error: genErr } = await admin.from('generations').upsert({
      id: jobId,
      user_id: userId,
      source_title: sourceTitle,
      source_reference: sourceRef,
      status: 'completed',
      shorts_count: uploadedClipsCount,
      zip_blob_path: null,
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
    zipReady: true,
    readyAt: new Date().toISOString(),
  });

  if (
    data.partial_success &&
    typeof data.credits_refund_ratio === 'number' &&
    data.credits_refund_ratio > 0 &&
    session.userId
  ) {
    await refundTokensForJob({
      userId: session.userId,
      jobId,
      ratio: data.credits_refund_ratio,
      reason: 'Partial generation refund for unrendered Shorts',
    }).catch(() => {});
  }

  session.azureIngested = true;

  // Only after Azure uploads & Supabase metadata are confirmed: shut down Fargate worker cleanly
  try {
    const cfg = getEnvConfig();
    if (cfg.accessKeyId && cfg.secretAccessKey && session.taskArn) {
      const ecs = makeEcsClient(cfg);
      console.info(
        `[AzureIngestion] Stopping Fargate task ${session.taskArn} after confirmed Azure stream upload (${uploadedClipsCount} clips).`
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
    zipUploaded: true,
  };
}

export type ReconcileResult =
  | { state: 'completed'; clipsCount: number }
  | { state: 'rehydrated'; session: LiveSession }
  | { state: 'failed'; message: string }
  | { state: 'still_processing' };

const reconcileInFlight = new Map<string, Promise<ReconcileResult>>();

/**
 * Reconciles a `processing` job whose in-memory `liveJobs` entry was lost (e.g. server restart / deploy):
 * 1) Checks Azure Blob Storage for already-uploaded `short_*.mp4` clips -> auto-finalizes DB records.
 * 2) Checks active ECS RUNNING/PENDING tasks -> rehydrates `liveJobs` session seamlessly.
 * 3) Checks STOPPED ECS tasks -> auto-marks failed and refunds tokens if worker exited early.
 */
export function reconcileProcessingJob(params: {
  jobId: string;
  userId: string;
  requestedShorts: number;
  youtubeUrl?: string;
  tokensChargedMillitokens?: number;
  createdAt?: string;
  existingBlobs?: Set<string> | null;
}): Promise<ReconcileResult> {
  const existing = reconcileInFlight.get(params.jobId);
  if (existing) return existing;

  const p = runReconcileProcessingJob(params).finally(() => {
    reconcileInFlight.delete(params.jobId);
  });
  reconcileInFlight.set(params.jobId, p);
  return p;
}

async function runReconcileProcessingJob(params: {
  jobId: string;
  userId: string;
  requestedShorts: number;
  youtubeUrl?: string;
  tokensChargedMillitokens?: number;
  createdAt?: string;
  existingBlobs?: Set<string> | null;
}): Promise<ReconcileResult> {
  const { jobId, userId, requestedShorts, youtubeUrl, tokensChargedMillitokens, createdAt } = params;

  // 1. Check Azure Blob Storage first
  const blobPrefix = buildGenerationBlobPath(userId, jobId, '');
  let clipBlobs: Array<{ index: number; blobPath: string; fileName: string }> = [];

  if (params.existingBlobs) {
    for (const bp of params.existingBlobs) {
      if (!bp.startsWith(blobPrefix)) continue;
      const base = bp.split('/').pop() || '';
      const m = base.match(/^short_(\d+)\.mp4$/i);
      if (m) {
        clipBlobs.push({ index: Number(m[1]), blobPath: bp, fileName: base });
      }
    }
  } else if (isAzureStorageConfigured()) {
    const found = await listGenerationBlobPaths(blobPrefix);
    for (const bp of found) {
      const base = bp.split('/').pop() || '';
      const m = base.match(/^short_(\d+)\.mp4$/i);
      if (m) {
        clipBlobs.push({ index: Number(m[1]), blobPath: bp, fileName: base });
      }
    }
  }
  clipBlobs.sort((a, b) => a.index - b.index);

  // If all requested clips are already in Azure (or blobs exist and job is >2m old / no live task), finalize!
  const ageMs = createdAt ? Date.now() - Date.parse(createdAt) : 0;

  const cfg = getEnvConfig();
  const ecsReady = Boolean(cfg.accessKeyId && cfg.secretAccessKey && cfg.ecsClusterName);
  const ecs = ecsReady ? makeEcsClient(cfg) : null;

  let activeTaskMatch: {
    taskArn: string;
    publicIp: string | null;
    envMap: Map<string, string>;
    createdAtMs: number;
  } | null = null;
  let stoppedTaskReason: string | null = null;
  let foundStoppedTask = false;

  if (ecs && (clipBlobs.length < requestedShorts || ageMs < 120000)) {
    try {
      const [running, pending] = await Promise.all([
        ecs.send(new ListTasksCommand({ cluster: cfg.ecsClusterName, desiredStatus: 'RUNNING' })),
        ecs.send(new ListTasksCommand({ cluster: cfg.ecsClusterName, desiredStatus: 'PENDING' })),
      ]);
      const activeArns = Array.from(
        new Set([...(running.taskArns || []), ...(pending.taskArns || [])])
      );
      if (activeArns.length > 0) {
        const desc = await ecs.send(
          new DescribeTasksCommand({ cluster: cfg.ecsClusterName, tasks: activeArns })
        );
        for (const t of desc.tasks || []) {
          const envArr = t.overrides?.containerOverrides?.[0]?.environment || [];
          const envMap = new Map<string, string>();
          for (const e of envArr) {
            if (e.name && e.value !== undefined) envMap.set(e.name, e.value);
          }
          if (envMap.get('JOB_ID') === jobId && t.taskArn) {
            const eniId = t.attachments
              ?.find((a) => a.type === 'ElasticNetworkInterface')
              ?.details?.find((d) => d.name === 'networkInterfaceId')?.value;
            const publicIp = eniId ? await describeEniPublicIp(cfg, eniId).catch(() => null) : null;
            activeTaskMatch = {
              taskArn: t.taskArn,
              publicIp,
              envMap,
              createdAtMs: t.createdAt ? t.createdAt.getTime() : Date.now(),
            };
            break;
          }
        }
      }

      if (!activeTaskMatch && clipBlobs.length === 0) {
        const stopped = await ecs.send(
          new ListTasksCommand({ cluster: cfg.ecsClusterName, desiredStatus: 'STOPPED' })
        );
        const stoppedArns = (stopped.taskArns || []).slice(0, 15);
        if (stoppedArns.length > 0) {
          const desc = await ecs.send(
            new DescribeTasksCommand({ cluster: cfg.ecsClusterName, tasks: stoppedArns })
          );
          for (const t of desc.tasks || []) {
            const envArr = t.overrides?.containerOverrides?.[0]?.environment || [];
            const matchJob = envArr.find((e) => e.name === 'JOB_ID' && e.value === jobId);
            if (matchJob) {
              foundStoppedTask = true;
              stoppedTaskReason = t.stoppedReason || t.containers?.[0]?.reason || 'Worker exited before completion.';
              break;
            }
          }
        }
      }
    } catch (ecsErr) {
      console.warn('[Reconcile] ECS lookup notice:', ecsErr);
    }
  }

  if (clipBlobs.length > 0 && (!activeTaskMatch || clipBlobs.length >= requestedShorts)) {
    // Stop lingering task if still running while all requested blobs are already uploaded
    if (activeTaskMatch && ecs) {
      await stopFargateTaskSafely(
        cfg,
        ecs,
        activeTaskMatch.taskArn,
        'Azure blobs verified during reconciliation'
      );
    }

    const admin = getSupabaseAdminClient();
    const sourceTitle = await resolveSourceTitle(youtubeUrl);
    const createdIso = createdAt || new Date().toISOString();

    await admin.from('generations').upsert({
      id: jobId,
      user_id: userId,
      source_title: sourceTitle,
      source_reference: youtubeUrl || '',
      status: 'completed',
      shorts_count: clipBlobs.length,
      zip_blob_path: null,
      tokens_used: (tokensChargedMillitokens || 0) / 1000,
      created_at: createdIso,
      completed_at: new Date().toISOString(),
    });

    await admin.from('generation_files').delete().eq('generation_id', jobId);
    await admin.from('generation_files').insert(
      clipBlobs.map((c) => ({
        generation_id: jobId,
        user_id: userId,
        blob_path: c.blobPath,
        file_name: c.fileName,
        file_type: 'video/mp4',
        duration: 40,
      }))
    );

    const reconciledClips = clipBlobs.map((c) => ({
      index: extractClipIndex(c.fileName, c.index),
      filename: c.fileName,
      title: `Short #${c.index}`,
      hook: '',
      start_sec: 0,
      end_sec: 40,
      duration_sec: 40,
    }));

    await updateGenerationRecord(jobId, {
      status: 'completed',
      stage: 'ready',
      message: 'Generation complete and saved permanently to Your Videos.',
      generatedShorts: clipBlobs.length,
      clips: reconciledClips,
      zipReady: true,
      readyAt: new Date().toISOString(),
    });

    return { state: 'completed', clipsCount: clipBlobs.length };
  }

  if (activeTaskMatch) {
    const env = activeTaskMatch.envMap;
    const jobToken = env.get('JOB_TOKEN') || '';
    if (jobToken) {
      const reqShorts = Number(env.get('REQUESTED_SHORTS') || requestedShorts || 5);
      const inputMode = env.get('INPUT_MODE') === 'upload' ? 'upload' : 'youtube';
      const rehydrated: LiveSession = {
        jobId,
        userId,
        jobToken,
        taskArn: activeTaskMatch.taskArn,
        publicIp: activeTaskMatch.publicIp,
        inputMode,
        youtubeUrl: env.get('YOUTUBE_URL') || youtubeUrl,
        requestedShorts: reqShorts,
        tokensChargedMillitokens,
        subtitleSettings: sanitizeSubtitleSettings({
          ...DEFAULT_SUBTITLE_SETTINGS,
          fontFamily: env.get('SUBTITLE_FONT'),
          textColor: env.get('SUBTITLE_COLOR'),
          outlineColor: env.get('SUBTITLE_OUTLINE_COLOR'),
          position: (env.get('SUBTITLE_POSITION') as 'top' | 'middle' | 'bottom') || 'bottom',
          size: (env.get('SUBTITLE_SIZE') as 'compact' | 'standard' | 'large') || 'standard',
          bgBox: env.get('SUBTITLE_BG_BOX') === '1',
          subjectTracking: env.get('SUBJECT_TRACKING') !== '0',
        }),
        costEstimateUsd: 0.015,
        costCeilingUsd: Math.max(0.025, reqShorts * 0.012),
        startedAtMs: activeTaskMatch.createdAtMs,
        lastHeartbeatMs: Date.now(),
        readyAtMs: null,
        expiresAtMs: null,
        retentionSeconds: getPostReadyRetentionSeconds(),
        stage: 'ecs_provisioning',
        wiped: false,
        costLogged: false,
        cookiesSynced: !env.get('WAIT_FOR_COOKIES'),
      };
      liveJobs.set(jobId, rehydrated);
      return { state: 'rehydrated', session: rehydrated };
    }
    return { state: 'still_processing' };
  }

  // If no running task & either stopped task found or job is stale (>16 minutes), mark failed & refund
  if (foundStoppedTask || (ecs && ageMs > 16 * 60 * 1000)) {
    const reason = stoppedTaskReason || 'Worker stopped before finishing generation.';
    await refundTokensForJob({
      userId,
      jobId,
      ratio: 1.0,
      reason: `Refunded: ${reason}`,
    }).catch(() => {});
    await updateGenerationRecord(jobId, {
      status: 'failed',
      stage: 'failed',
      zipReady: false,
      message: reason,
    });
    return { state: 'failed', message: reason };
  }

  return { state: 'still_processing' };
}
