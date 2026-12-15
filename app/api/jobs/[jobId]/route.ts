import { NextResponse } from 'next/server';
import {
  getAuthenticatedUserProfile,
  getGenerationRecord,
  refundTokensForJob,
  updateGenerationRecord,
} from '@/src/lib/supabase-store';
import {
  getEnvConfig,
  liveJobs,
  makeEcsClient,
  MAX_JOB_WALL_MS,
  recordCostAudit,
  resolveTaskStatusAndIp,
  stopFargateTaskSafely,
  syncCookiesIfNeeded,
} from '@/src/lib/clipforge-aws';
import { ensureOutputsIngested } from '@/src/lib/azure-ingestion';
import { buildGenerationBlobPath, generateAzureBlobSasUrl } from '@/src/lib/azure-storage';
import { buildUniqueShortFilename, buildUniqueZipFilename } from '@/src/shared/clipthat-config';
import type { LiveJobStatus } from '@/src/shared/types';

export const dynamic = 'force-dynamic';

function buildPermanentClips(
  userId: string,
  jobId: string,
  clips: Array<{ index: number; duration?: number; duration_sec?: number; filename?: string; title?: string; hook?: string }>,
  sourceTitle?: string | null
) {
  const uniqueTag = Date.now().toString(36).slice(-4);
  return clips.map((c) => {
    const idx = c.index || 1;
    const blobPath = buildGenerationBlobPath(userId, jobId, `short_${idx}.mp4`);
    const uniqueFilename = buildUniqueShortFilename({
      generationId: jobId,
      clipIndex: idx,
      sourceTitle,
      uniqueTag,
    });
    const sasPreview = generateAzureBlobSasUrl(blobPath, 86400) || '';
    const sasDownload =
      generateAzureBlobSasUrl(blobPath, 86400, {
        contentDisposition: `attachment; filename="${uniqueFilename}"`,
        contentType: 'video/mp4',
      }) || '';
    const proxyUrl = `/api/jobs/${jobId}/download/clip/${idx}`;
    return {
      ...c,
      index: idx,
      filename: uniqueFilename,
      preview_url: sasPreview || `${proxyUrl}?preview=1`,
      download_url: sasDownload || proxyUrl,
      proxy_download_url: proxyUrl,
    };
  });
}

function buildPermanentZip(userId: string, jobId: string, sourceTitle?: string | null) {
  const uniqueTag = Date.now().toString(36).slice(-4);
  const uniqueZipName = buildUniqueZipFilename({ generationId: jobId, sourceTitle, uniqueTag });
  const zipBlobPath = buildGenerationBlobPath(userId, jobId, 'shorts.zip');
  const sasZip =
    generateAzureBlobSasUrl(zipBlobPath, 86400, {
      contentDisposition: `attachment; filename="${uniqueZipName}"`,
      contentType: 'application/zip',
    }) || '';
  const zipProxyUrl = `/api/jobs/${jobId}/download/zip`;
  return {
    zip_filename: uniqueZipName,
    zip_download_url: sasZip || zipProxyUrl,
    zip_proxy_url: zipProxyUrl,
  };
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ jobId: string }> }
) {
  try {
    const { jobId } = await context.params;
    const authUser = await getAuthenticatedUserProfile().catch(() => null);
    const savedGen = await getGenerationRecord(jobId);

    if (savedGen && (!authUser || savedGen.userId !== authUser.id)) {
      return NextResponse.json(
        { detail: 'Please sign in with the account that created this generation.' },
        { status: 403 }
      );
    }

    const session = liveJobs.get(jobId);
    if (!session) {
      if (savedGen) {
        // Completed permanent Azure generation
        if (savedGen.status === 'completed' || savedGen.stage === 'ready') {
          const userId = savedGen.userId || authUser?.id || '';
          const sourceTitle = savedGen.youtubeUrl || null;
          const clips = buildPermanentClips(userId, jobId, savedGen.clips || [], sourceTitle);
          const zipMeta = buildPermanentZip(userId, jobId, sourceTitle);

          return NextResponse.json({
            job_id: jobId,
            stage: 'ready',
            status: 'completed',
            message:
              savedGen.message ||
              'Generation completed and stored permanently in Azure Blob Storage.',
            requested_shorts: savedGen.requestedShorts,
            generated_shorts: savedGen.generatedShorts || clips.length,
            clips,
            zip_ready: true,
            ...zipMeta,
            source_title: sourceTitle || undefined,
            wiped: false,
            expired: false,
            permanent: true,
            self_destruct_remaining_sec: 0,
            ready_at_ms: savedGen.readyAt ? Date.parse(savedGen.readyAt) : Date.now(),
            expires_at_ms: null,
            retention_seconds: null,
            subtitle_settings: savedGen.subtitleSettings,
          });
        }

        // Job still in progress across server restart or background navigation
        if (savedGen.status === 'processing') {
          return NextResponse.json({
            job_id: jobId,
            stage: savedGen.stage || 'initializing',
            status: 'processing',
            message: savedGen.message || 'Your video is being generated in the background. Please wait.',
            requested_shorts: savedGen.requestedShorts,
            generated_shorts: savedGen.generatedShorts || 0,
            clips: savedGen.clips || [],
            zip_ready: false,
            wiped: false,
            expired: false,
            self_destruct_remaining_sec: 0,
            subtitle_settings: savedGen.subtitleSettings,
          });
        }

        return NextResponse.json({
          job_id: jobId,
          stage: savedGen.status === 'failed' || savedGen.status === 'cancelled' ? savedGen.status : 'failed',
          status: savedGen.status,
          message: savedGen.message || 'Generation did not complete.',
          error: savedGen.message || 'Generation did not complete.',
          requested_shorts: savedGen.requestedShorts,
          generated_shorts: savedGen.generatedShorts,
          clips: savedGen.clips,
          zip_ready: false,
          wiped: false,
          expired: false,
          subtitle_settings: savedGen.subtitleSettings,
          self_destruct_remaining_sec: 0,
        });
      }

      return NextResponse.json(
        {
          job_id: jobId,
          stage: 'failed',
          message: 'Generation session not found. Check Your Videos for saved generations.',
          error: 'Generation session not found.',
          wiped: false,
          expired: false,
          self_destruct_remaining_sec: 0,
        },
        { status: 404 }
      );
    }

    if (session.userId && (!authUser || session.userId !== authUser.id)) {
      return NextResponse.json({ detail: 'Forbidden.' }, { status: 403 });
    }

    session.lastHeartbeatMs = Date.now();

    const cfg = getEnvConfig();
    const ecs = makeEcsClient(cfg);

    // Hard server-side wall-clock ceiling guard
    if (
      session.stage !== 'ready' &&
      !session.azureIngested &&
      Date.now() - session.startedAtMs > MAX_JOB_WALL_MS
    ) {
      await stopFargateTaskSafely(
        cfg,
        ecs,
        session.taskArn,
        'Runaway job exceeded 15-minute server wall-clock ceiling'
      );
      if (session.userId) {
        await refundTokensForJob({
          userId: session.userId,
          jobId,
          ratio: 1.0,
          reason: 'Refunded: generation exceeded processing time limit',
        });
      }
      await updateGenerationRecord(jobId, {
        status: 'failed',
        stage: 'failed',
        zipReady: false,
        message: 'Processing exceeded the 15-minute limit. Your tokens have been refunded.',
      });
      session.stage = 'failed';
      liveJobs.delete(jobId);
      return NextResponse.json({
        job_id: jobId,
        stage: 'failed',
        requested_shorts: session.requestedShorts,
        generated_shorts: 0,
        cost_guard_triggered: true,
        credits_refund_ratio: 1.0,
        message:
          'Processing could not be completed within the time limit. Your tokens have been refunded.',
        error:
          'Processing could not be completed within the time limit. Your tokens have been refunded.',
      });
    }

    if (!session.publicIp) {
      const { status, publicIp, stoppedReason } = await resolveTaskStatusAndIp(
        cfg,
        ecs,
        session.taskArn
      );
      if (status === 'STOPPED') {
        if (session.userId) {
          await refundTokensForJob({
            userId: session.userId,
            jobId,
            ratio: 1.0,
            reason: `Refunded: ${stoppedReason || 'Fargate task stopped unexpectedly'}`,
          });
        }
        await updateGenerationRecord(jobId, {
          status: 'failed',
          stage: 'failed',
          zipReady: false,
          message: stoppedReason || 'Worker stopped unexpectedly.',
        });
        session.stage = 'failed';
        liveJobs.delete(jobId);
        return NextResponse.json({
          job_id: jobId,
          stage: 'failed',
          requested_shorts: session.requestedShorts,
          generated_shorts: 0,
          credits_refund_ratio: 1.0,
          message: stoppedReason || 'Fargate task stopped unexpectedly.',
          error: stoppedReason || 'Fargate task stopped unexpectedly.',
        });
      }
      if (publicIp) {
        session.publicIp = publicIp;
      } else {
        return NextResponse.json({
          job_id: jobId,
          stage: 'ecs_provisioning',
          requested_shorts: session.requestedShorts,
          subtitle_settings: session.subtitleSettings,
          cost_estimate_usd: session.costEstimateUsd,
          cost_ceiling_usd: session.costCeilingUsd,
          message: `Launching ephemeral AWS Fargate worker (${status.toLowerCase()})...`,
        });
      }
    }

    if (session.inputMode === 'youtube' && !session.cookiesSynced) {
      await syncCookiesIfNeeded(session, cfg);
    }

    try {
      const res = await fetch(`http://${session.publicIp}:8080/internal/status`, {
        headers: { 'X-Job-Token': session.jobToken },
        signal: AbortSignal.timeout(4000),
      });
      if (!res.ok) {
        return NextResponse.json({
          job_id: jobId,
          stage: 'booting_worker',
          requested_shorts: session.requestedShorts,
          subtitle_settings: session.subtitleSettings,
          cost_estimate_usd: session.costEstimateUsd,
          cost_ceiling_usd: session.costCeilingUsd,
          message: 'Worker warming up faster-whisper speech engine...',
        });
      }
      const data = (await res.json()) as LiveJobStatus;
      session.stage = data.stage || session.stage;
      recordCostAudit(data, session);

      if (data.stage === 'ready') {
        // Wait for Azure ingestion & Supabase save so all MP4s & ZIP are confirmed stored before marking ready & stopping Fargate
        const ingestResult = await ensureOutputsIngested(session, data);
        if (!ingestResult.success) {
          return NextResponse.json({
            job_id: jobId,
            stage: 'preparing_downloads',
            message: 'Finalizing cloud upload to Azure Blob Storage...',
            requested_shorts: session.requestedShorts,
            generated_shorts: data.generated_shorts ?? 0,
            subtitle_settings: session.subtitleSettings,
          });
        }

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
          });
        }

        const userId = session.userId || authUser?.id || '';
        const sourceTitle = session.uploadFilename || savedGen?.youtubeUrl || null;
        const clips = buildPermanentClips(userId, jobId, data.clips || [], sourceTitle);
        const zipMeta = buildPermanentZip(userId, jobId, sourceTitle);

        return NextResponse.json({
          ...data,
          stage: 'ready',
          status: 'completed',
          clips,
          zip_ready: true,
          ...zipMeta,
          source_title: sourceTitle || undefined,
          wiped: false,
          expired: false,
          permanent: true,
          self_destruct_remaining_sec: 0,
          ready_at_ms: session.readyAtMs ?? Date.now(),
          expires_at_ms: null,
          retention_seconds: null,
          subtitle_settings: session.subtitleSettings,
          cost_estimate_usd: session.costEstimateUsd,
          cost_ceiling_usd: data.cost_ceiling_usd ?? session.costCeilingUsd,
        });
      }

      if (data.stage === 'failed') {
        if (session.userId) {
          await refundTokensForJob({
            userId: session.userId,
            jobId,
            ratio:
              typeof data.credits_refund_ratio === 'number' ? data.credits_refund_ratio : 1.0,
            reason: `Refunded: ${data.error || data.message || 'Generation failed'}`,
          });
        }
        await updateGenerationRecord(jobId, {
          status: 'failed',
          stage: 'failed',
          zipReady: false,
          message: data.error || data.message || 'Generation failed.',
        });
        liveJobs.delete(jobId);
      } else {
        await updateGenerationRecord(jobId, {
          stage: session.stage,
          message: data.message,
          generatedShorts: data.generated_shorts ?? 0,
        });
      }

      return NextResponse.json({
        ...data,
        ready_at_ms: session.readyAtMs ?? null,
        expires_at_ms: null,
        retention_seconds: null,
        subtitle_settings: session.subtitleSettings,
        self_destruct_remaining_sec: 0,
        cost_estimate_usd: session.costEstimateUsd,
        cost_ceiling_usd: data.cost_ceiling_usd ?? session.costCeilingUsd,
      });
    } catch {
      const { status, stoppedReason } = await resolveTaskStatusAndIp(cfg, ecs, session.taskArn);
      if (status === 'STOPPED') {
        if (session.stage === 'ready' || session.azureIngested) {
          const userId = session.userId || authUser?.id || '';
          const freshGen = await getGenerationRecord(jobId).catch(() => savedGen);
          const sourceTitle = session.uploadFilename || freshGen?.youtubeUrl || null;
          const clips = buildPermanentClips(userId, jobId, freshGen?.clips || [], sourceTitle);
          const zipMeta = buildPermanentZip(userId, jobId, sourceTitle);

          liveJobs.delete(jobId);
          return NextResponse.json({
            job_id: jobId,
            stage: 'ready',
            status: 'completed',
            clips,
            zip_ready: true,
            ...zipMeta,
            source_title: sourceTitle || undefined,
            message: 'Outputs permanently stored in Azure Blob Storage.',
            wiped: false,
            expired: false,
            permanent: true,
            self_destruct_remaining_sec: 0,
          });
        }
        if (session.userId) {
          await refundTokensForJob({
            userId: session.userId,
            jobId,
            ratio: 1.0,
            reason: `Refunded: ${stoppedReason || 'Worker exited before completion'}`,
          });
        }
        await updateGenerationRecord(jobId, {
          status: 'failed',
          stage: 'failed',
          zipReady: false,
          message: stoppedReason || 'Worker exited before completion.',
        });
        liveJobs.delete(jobId);
        return NextResponse.json({
          job_id: jobId,
          stage: 'failed',
          requested_shorts: session.requestedShorts,
          generated_shorts: 0,
          credits_refund_ratio: 1.0,
          message: stoppedReason || 'Fargate worker exited before completion.',
          error: stoppedReason || 'Fargate worker exited before completion.',
        });
      }

      return NextResponse.json({
        job_id: jobId,
        stage: 'booting_worker',
        requested_shorts: session.requestedShorts,
        subtitle_settings: session.subtitleSettings,
        cost_estimate_usd: session.costEstimateUsd,
        cost_ceiling_usd: session.costCeilingUsd,
        message: 'Connecting to Fargate worker on port 8080...',
      });
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to check job status.';
    return NextResponse.json({ detail: msg }, { status: 500 });
  }
}
