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
  triggerFargateWipe,
} from '@/src/lib/clipforge-aws';
import { transferOutputsToAzureAndShutdown } from '@/src/lib/azure-ingestion';
import { generateAzureBlobSasUrl } from '@/src/lib/azure-storage';
import type { LiveJobStatus } from '@/src/shared/types';

export const dynamic = 'force-dynamic';

export async function GET(
  request: Request,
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
        // Permanent Azure generation
        if (savedGen.status === 'completed' || savedGen.stage === 'ready') {
          const userId = savedGen.userId || authUser?.id || '';
          const clips = (savedGen.clips || []).map((c: { index: number; duration?: number }) => {
            const blobPath = `users/${userId}/generations/${jobId}/short_${c.index}.mp4`;
            const sas = generateAzureBlobSasUrl(blobPath, 86400) || '';
            const downloadUrl = `/api/jobs/${jobId}/download/clip/${c.index}`;
            return {
              ...c,
              preview_url: sas || downloadUrl,
              download_url: downloadUrl,
            };
          });

          return NextResponse.json({
            job_id: jobId,
            stage: 'ready',
            status: 'completed',
            message: savedGen.message || 'Generation complete and permanently stored in Azure Blob Storage.',
            requested_shorts: savedGen.requestedShorts,
            generated_shorts: savedGen.generatedShorts || clips.length,
            clips,
            zip_ready: true,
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

        const expMs = savedGen.expiresAt ? Date.parse(savedGen.expiresAt) : null;
        return NextResponse.json({
          job_id: jobId,
          stage: savedGen.status === 'failed' || savedGen.status === 'cancelled' ? savedGen.status : 'wiped',
          message: savedGen.message || 'Generation has concluded.',
          requested_shorts: savedGen.requestedShorts,
          generated_shorts: savedGen.generatedShorts,
          clips: savedGen.clips,
          zip_ready: false,
          wiped: savedGen.status === 'expired' || savedGen.status === 'failed',
          expired: savedGen.status === 'expired',
          ready_at_ms: savedGen.readyAt ? Date.parse(savedGen.readyAt) : null,
          expires_at_ms: expMs,
          retention_seconds: savedGen.retentionSeconds,
          subtitle_settings: savedGen.subtitleSettings,
          self_destruct_remaining_sec: 0,
        });
      }
      return NextResponse.json({
        job_id: jobId,
        stage: 'wiped',
        message: 'Session completed. Access your permanent videos in Your Videos.',
        wiped: false,
        expired: false,
        self_destruct_remaining_sec: 0,
      });
    }

    if (session.userId && (!authUser || session.userId !== authUser.id)) {
      return NextResponse.json({ detail: 'Forbidden.' }, { status: 403 });
    }

    // Active polling refreshes abandonment heartbeat
    session.lastHeartbeatMs = Date.now();

    if (session.wiped) {
      return NextResponse.json({
        job_id: jobId,
        stage: 'wiped',
        message: 'Temporary 5-minute window expired and clips were removed.',
        wiped: true,
        expired: true,
        zip_ready: false,
        self_destruct_remaining_sec: 0,
      });
    }

    // Strict post-ready 5-minute absolute limit check
    if (
      session.stage === 'ready' &&
      session.expiresAtMs &&
      Date.now() >= session.expiresAtMs
    ) {
      await triggerFargateWipe(
        jobId,
        `Post-ready ${session.retentionSeconds}s retention period expired`
      );
      return NextResponse.json({
        job_id: jobId,
        stage: 'wiped',
        message: `Your ${Math.round(session.retentionSeconds / 60)}-minute download window expired and files have been removed.`,
        requested_shorts: session.requestedShorts,
        generated_shorts: savedGen?.generatedShorts ?? session.requestedShorts,
        clips: savedGen?.clips ?? [],
        zip_ready: false,
        wiped: true,
        expired: true,
        ready_at_ms: session.readyAtMs ?? null,
        expires_at_ms: session.expiresAtMs ?? null,
        retention_seconds: session.retentionSeconds,
        subtitle_settings: session.subtitleSettings,
        self_destruct_remaining_sec: 0,
      });
    }

    const cfg = getEnvConfig();
    const ecs = makeEcsClient(cfg);

    // Server-side hard wall-clock runaway guard independent of worker state
    if (
      session.stage !== 'ready' &&
      Date.now() - session.startedAtMs > MAX_JOB_WALL_MS
    ) {
      await stopFargateTaskSafely(
        cfg,
        ecs,
        session.taskArn,
        'Runaway job exceeded 10-minute server wall-clock ceiling'
      );
      if (session.userId) {
        await refundTokensForJob({
          userId: session.userId,
          jobId,
          ratio: 1.0,
          reason: 'Refunded: generation exceeded 10-minute processing limit',
        });
      }
      await updateGenerationRecord(jobId, {
        status: 'failed',
        stage: 'failed',
        zipReady: false,
        message: 'Processing exceeded the 10-minute limit. Your tokens have been refunded.',
      });
      session.stage = 'failed';
      session.wiped = true;
      liveJobs.delete(jobId);
      return NextResponse.json({
        job_id: jobId,
        stage: 'failed',
        requested_shorts: session.requestedShorts,
        generated_shorts: 0,
        cost_guard_triggered: true,
        credits_refund_ratio: 1.0,
        message:
          'Processing could not be completed due to a temporary processing limit. Your tokens have been refunded.',
        error:
          'Processing could not be completed due to a temporary processing limit. Your tokens have been refunded.',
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
          retention_seconds: session.retentionSeconds,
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
          retention_seconds: session.retentionSeconds,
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
        if (!session.azureIngested) {
          session.azureIngested = true;
          // Asynchronously transfer outputs to Azure Blob Storage and shut down Fargate worker
          void transferOutputsToAzureAndShutdown(session, data);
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
        const clips = (data.clips || []).map((c) => {
          const blobPath = `users/${userId}/generations/${jobId}/short_${c.index}.mp4`;
          const sas = generateAzureBlobSasUrl(blobPath, 86400) || '';
          const downloadUrl = `/api/jobs/${jobId}/download/clip/${c.index}`;
          return {
            ...c,
            preview_url: sas || downloadUrl,
            download_url: downloadUrl,
          };
        });

        await updateGenerationRecord(jobId, {
          status: 'completed',
          stage: 'ready',
          message: data.message || 'Generation complete and permanently stored in Azure Blob Storage.',
          generatedShorts: data.generated_shorts ?? clips.length,
          clips,
          zipReady: Boolean(data.zip_ready),
          readyAt: new Date().toISOString(),
        });

        return NextResponse.json({
          ...data,
          stage: 'ready',
          status: 'completed',
          clips,
          zip_ready: true,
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
      } else if (data.stage === 'failed') {
        if (session.userId) {
          await refundTokensForJob({
            userId: session.userId,
            jobId,
            ratio:
              typeof data.credits_refund_ratio === 'number'
                ? data.credits_refund_ratio
                : 1.0,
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
      } else if (data.wiped) {
        session.wiped = true;
        await updateGenerationRecord(jobId, {
          status: 'completed',
          stage: 'ready',
          message: 'Outputs preserved in Azure Blob Storage.',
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
          // Worker stopped intentionally after Azure upload - this is normal completion
          const userId = session.userId || authUser?.id || '';
          const clips = (savedGen?.clips || []).map((c: { index: number; duration?: number }) => {
            const blobPath = `users/${userId}/generations/${jobId}/short_${c.index}.mp4`;
            const sas = generateAzureBlobSasUrl(blobPath, 86400) || '';
            const downloadUrl = `/api/jobs/${jobId}/download/clip/${c.index}`;
            return {
              ...c,
              preview_url: sas || downloadUrl,
              download_url: downloadUrl,
            };
          });

          liveJobs.delete(jobId);
          return NextResponse.json({
            job_id: jobId,
            stage: 'ready',
            status: 'completed',
            clips,
            zip_ready: true,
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
        retention_seconds: session.retentionSeconds,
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
