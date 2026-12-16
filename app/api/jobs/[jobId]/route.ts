import { NextResponse } from 'next/server';
import {
  getAuthenticatedUserProfile,
  getGenerationRecord,
  refundTokensForJob,
  updateGenerationRecord,
} from '@/src/lib/supabase-store';
import { getSupabaseAdminClient } from '@/src/lib/supabase/admin';
import {
  getEnvConfig,
  getWallClockLimitMs,
  liveJobs,
  makeEcsClient,
  recordCostAudit,
  resolveTaskStatusAndIp,
  stopFargateTaskSafely,
  syncCookiesIfNeeded,
} from '@/src/lib/clipforge-aws';
import { ensureOutputsIngested, reconcileProcessingJob } from '@/src/lib/azure-ingestion';
import { buildGenerationBlobPath, generateAzureBlobSasUrl } from '@/src/lib/azure-storage';
import {
  buildUniqueShortFilename,
  buildUniqueZipFilename,
  extractClipIndex,
} from '@/src/shared/clipthat-config';
import type { LiveJobStatus } from '@/src/shared/types';

export const dynamic = 'force-dynamic';

function buildPermanentClips(
  userId: string,
  jobId: string,
  clips: Array<{
    index: number;
    duration?: number;
    duration_sec?: number;
    filename?: string;
    title?: string;
    hook?: string;
    start_sec?: number;
    end_sec?: number;
    size_bytes?: number;
  }>
) {
  const sorted = [...clips].sort((a, b) => (a.index || 0) - (b.index || 0));
  return sorted.map((c, i) => {
    const idx = c.index || i + 1;
    const blobPath = buildGenerationBlobPath(userId, jobId, `short_${idx}.mp4`);
    const uniqueFilename = buildUniqueShortFilename({
      generationId: jobId,
      clipIndex: idx,
    });
    const proxyUrl = `/api/jobs/${encodeURIComponent(jobId)}/download/clip/${idx}`;
    const proxyPreviewUrl = `${proxyUrl}?preview=1`;
    const sasPreview = generateAzureBlobSasUrl(blobPath, 86400) || '';
    return {
      ...c,
      index: idx,
      duration_sec: c.duration_sec ?? c.duration ?? 0,
      filename: uniqueFilename,
      preview_url: sasPreview || proxyPreviewUrl,
      preview_proxy_url: proxyPreviewUrl,
      download_url: proxyUrl,
      proxy_download_url: proxyUrl,
    };
  });
}

function buildPermanentZip(jobId: string) {
  const uniqueZipName = buildUniqueZipFilename({ generationId: jobId });
  const zipProxyUrl = `/api/jobs/${encodeURIComponent(jobId)}/download/zip`;
  return {
    zip_filename: uniqueZipName,
    zip_download_url: zipProxyUrl,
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
    if (!authUser) {
      return NextResponse.json({ detail: 'Authentication required.' }, { status: 401 });
    }

    const savedGen = await getGenerationRecord(jobId);

    if (savedGen && savedGen.userId !== authUser.id) {
      return NextResponse.json(
        { detail: 'Please sign in with the account that created this generation.' },
        { status: 403 }
      );
    }

    let session = liveJobs.get(jobId);
    if (!session) {
      if (savedGen) {
        if (
          (savedGen.status === 'completed' || savedGen.stage === 'ready') &&
          savedGen.clips &&
          savedGen.clips.length > 0
        ) {
          const userId = savedGen.userId || authUser.id;
          const sourceTitle = savedGen.youtubeUrl || null;
          const clips = buildPermanentClips(userId, jobId, savedGen.clips);
          const zipMeta = buildPermanentZip(jobId);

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
            zip_ready: clips.length > 0,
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

        if (savedGen.status === 'processing') {
          const reconciled = await reconcileProcessingJob({
            jobId,
            userId: savedGen.userId || authUser.id,
            requestedShorts: savedGen.requestedShorts,
            youtubeUrl: savedGen.youtubeUrl,
            tokensChargedMillitokens: savedGen.tokensChargedMillitokens,
            createdAt: savedGen.createdAt,
          });

          if (reconciled.state === 'rehydrated') {
            session = reconciled.session;
          } else if (reconciled.state === 'completed') {
            const refreshed = await getGenerationRecord(jobId);
            const userId = refreshed?.userId || savedGen.userId || authUser.id;
            const rawClips =
              refreshed?.clips && refreshed.clips.length > 0
                ? refreshed.clips
                : Array.from({ length: reconciled.clipsCount }, (_, idx) => ({
                    index: idx + 1,
                    title: `Short #${idx + 1}`,
                    duration_sec: 40,
                  }));
            const clips = buildPermanentClips(userId, jobId, rawClips);
            const zipMeta = buildPermanentZip(jobId);

            return NextResponse.json({
              job_id: jobId,
              stage: 'ready',
              status: 'completed',
              message:
                refreshed?.message ||
                'Generation completed and stored permanently in Azure Blob Storage.',
              requested_shorts: refreshed?.requestedShorts || savedGen.requestedShorts,
              generated_shorts: refreshed?.generatedShorts || clips.length,
              clips,
              zip_ready: clips.length > 0,
              ...zipMeta,
              source_title: refreshed?.youtubeUrl || savedGen.youtubeUrl || undefined,
              wiped: false,
              expired: false,
              permanent: true,
              self_destruct_remaining_sec: 0,
              ready_at_ms: refreshed?.readyAt ? Date.parse(refreshed.readyAt) : Date.now(),
              expires_at_ms: null,
              retention_seconds: null,
              subtitle_settings: refreshed?.subtitleSettings || savedGen.subtitleSettings,
            });
          } else if (reconciled.state === 'failed') {
            return NextResponse.json({
              job_id: jobId,
              stage: 'failed',
              status: 'failed',
              message: reconciled.message,
              error: reconciled.message,
              requested_shorts: savedGen.requestedShorts,
              generated_shorts: 0,
              clips: [],
              zip_ready: false,
              wiped: false,
              expired: false,
              subtitle_settings: savedGen.subtitleSettings,
              self_destruct_remaining_sec: 0,
            });
          } else {
            return NextResponse.json({
              job_id: jobId,
              stage: savedGen.stage || 'initializing',
              status: 'processing',
              message:
                savedGen.message || 'Your video is being generated in the background. Please wait.',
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
        }

        if (!session && savedGen.status !== 'completed' && savedGen.stage !== 'ready') {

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
      }

      // Check permanent `generations` + `generation_files` tables directly
      const admin = getSupabaseAdminClient();
      const { data: permGen } = await admin
        .from('generations')
        .select(
          `
          id,
          user_id,
          source_title,
          source_reference,
          status,
          shorts_count,
          created_at,
          completed_at,
          generation_files (id, file_name, blob_path, duration)
        `
        )
        .eq('id', jobId)
        .maybeSingle();

      if (permGen) {
        if (permGen.user_id !== authUser.id) {
          return NextResponse.json({ detail: 'Forbidden.' }, { status: 403 });
        }
        const rawFiles = Array.isArray(permGen.generation_files) ? permGen.generation_files : [];
        const rawClips = rawFiles.map((f: { file_name?: string; duration?: number }, i: number) => ({
          index: extractClipIndex(f.file_name, i + 1),
          title: `Short #${extractClipIndex(f.file_name, i + 1)}`,
          hook: '',
          duration_sec: f.duration ?? 0,
        }));
        const clips = buildPermanentClips(permGen.user_id, jobId, rawClips);
        const zipMeta = buildPermanentZip(jobId);

        return NextResponse.json({
          job_id: jobId,
          stage: 'ready',
          status: permGen.status || 'completed',
          message: 'Generation completed and stored permanently in Azure Blob Storage.',
          requested_shorts: permGen.shorts_count || clips.length,
          generated_shorts: clips.length,
          clips,
          zip_ready: clips.length > 0,
          ...zipMeta,
          source_title: permGen.source_title || undefined,
          wiped: false,
          expired: false,
          permanent: true,
          self_destruct_remaining_sec: 0,
          ready_at_ms: permGen.completed_at ? Date.parse(permGen.completed_at) : Date.now(),
          expires_at_ms: null,
          retention_seconds: null,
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

    if (session.userId && session.userId !== authUser.id) {
      return NextResponse.json({ detail: 'Forbidden.' }, { status: 403 });
    }

    session.lastHeartbeatMs = Date.now();

    const cfg = getEnvConfig();
    const ecs = makeEcsClient(cfg);

    // Hard server-side wall-clock ceiling guard
    const wallClockLimitMs = getWallClockLimitMs(session.maxVideoDurationSec);
    if (
      session.stage !== 'ready' &&
      !session.azureIngested &&
      Date.now() - session.startedAtMs > wallClockLimitMs
    ) {
      const limitMins = Math.round(wallClockLimitMs / 60000);
      await stopFargateTaskSafely(
        cfg,
        ecs,
        session.taskArn,
        `Runaway job exceeded ${limitMins}-minute server wall-clock ceiling`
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
        message: `Processing exceeded the ${limitMins}-minute limit. Your tokens have been refunded.`,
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
        // Trigger deduplicated streaming upload to Azure without blocking the HTTP status poll past 1.5s
        // so Render never hits 502/504 gateway timeouts during large multi-clip transfers.
        const ingestPromise = ensureOutputsIngested(session, data);
        const raceResult = await Promise.race([
          ingestPromise.then((res) => ({ done: true as const, res })),
          new Promise<{ done: false }>((resolve) =>
            setTimeout(() => resolve({ done: false }), 1500)
          ),
        ]);

        if (!raceResult.done || !raceResult.res.success) {
          session.stage = 'preparing_downloads';
          return NextResponse.json({
            job_id: jobId,
            stage: 'preparing_downloads',
            status: 'processing',
            message: 'Saving generated Shorts permanently to Your Videos...',
            requested_shorts: session.requestedShorts,
            generated_shorts: data.generated_shorts ?? data.clips?.length ?? 0,
            subtitle_settings: session.subtitleSettings,
            cost_estimate_usd: session.costEstimateUsd,
            cost_ceiling_usd: data.cost_ceiling_usd ?? session.costCeilingUsd,
            elapsed_sec: data.elapsed_sec,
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
        const clips = buildPermanentClips(userId, jobId, data.clips || []);
        const zipMeta = buildPermanentZip(jobId);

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
      if (session.ingestionPromise && !session.azureIngested) {
        return NextResponse.json({
          job_id: jobId,
          stage: 'preparing_downloads',
          status: 'processing',
          message: 'Saving generated Shorts permanently to Your Videos...',
          requested_shorts: session.requestedShorts,
          subtitle_settings: session.subtitleSettings,
          cost_estimate_usd: session.costEstimateUsd,
          cost_ceiling_usd: session.costCeilingUsd,
        });
      }

      const { status, stoppedReason } = await resolveTaskStatusAndIp(cfg, ecs, session.taskArn);
      if (status === 'STOPPED') {
        if (session.stage === 'ready' || session.azureIngested) {
          const userId = session.userId || authUser?.id || '';
          const freshGen = await getGenerationRecord(jobId).catch(() => savedGen);
          const sourceTitle = session.uploadFilename || freshGen?.youtubeUrl || null;
          const clips = buildPermanentClips(userId, jobId, freshGen?.clips || []);
          const zipMeta = buildPermanentZip(jobId);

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
        const reconciled = await reconcileProcessingJob({
          jobId,
          userId: session.userId || authUser.id,
          requestedShorts: session.requestedShorts,
          youtubeUrl: session.youtubeUrl || session.uploadFilename,
          tokensChargedMillitokens: session.tokensChargedMillitokens,
        });
        if (reconciled.state === 'completed') {
          const freshGen = await getGenerationRecord(jobId).catch(() => savedGen);
          const userId = session.userId || authUser.id;
          const rawClips =
            freshGen?.clips && freshGen.clips.length > 0
              ? freshGen.clips
              : Array.from({ length: reconciled.clipsCount }, (_, idx) => ({
                  index: idx + 1,
                  title: `Short #${idx + 1}`,
                  duration_sec: 40,
                }));
          const clips = buildPermanentClips(userId, jobId, rawClips);
          const zipMeta = buildPermanentZip(jobId);
          liveJobs.delete(jobId);
          return NextResponse.json({
            job_id: jobId,
            stage: 'ready',
            status: 'completed',
            clips,
            zip_ready: true,
            ...zipMeta,
            source_title: session.uploadFilename || freshGen?.youtubeUrl || undefined,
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
