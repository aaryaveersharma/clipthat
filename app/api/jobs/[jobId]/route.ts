import { NextResponse } from 'next/server';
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
import type { LiveJobStatus } from '@/src/shared/types';

export const dynamic = 'force-dynamic';

export async function GET(
  _request: Request,
  context: { params: Promise<{ jobId: string }> }
) {
  try {
    const { jobId } = await context.params;
    const session = liveJobs.get(jobId);
    if (!session) {
      return NextResponse.json({
        job_id: jobId,
        stage: 'wiped',
        message: 'Session wiped or expired. Paste a link to start a fresh live generation.',
        wiped: true,
      });
    }

    if (session.wiped) {
      return NextResponse.json({
        job_id: jobId,
        stage: 'wiped',
        message: 'Temporary clips wiped cleanly.',
        wiped: true,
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
          'Processing could not be completed due to a temporary processing limit. Your credits have been preserved.',
        error:
          'Processing could not be completed due to a temporary processing limit. Your credits have been preserved.',
      });
    }

    if (!session.publicIp) {
      const { status, publicIp, stoppedReason } = await resolveTaskStatusAndIp(
        cfg,
        ecs,
        session.taskArn
      );
      if (status === 'STOPPED') {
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
          cost_estimate_usd: session.costEstimateUsd,
          cost_ceiling_usd: session.costCeilingUsd,
          message: 'Worker warming up faster-whisper speech engine...',
        });
      }
      const data = (await res.json()) as LiveJobStatus;
      session.stage = data.stage || session.stage;
      recordCostAudit(data, session);
      if (data.wiped) {
        session.wiped = true;
        liveJobs.delete(jobId);
      }
      return NextResponse.json({
        ...data,
        cost_estimate_usd: session.costEstimateUsd,
        cost_ceiling_usd: data.cost_ceiling_usd ?? session.costCeilingUsd,
      });
    } catch {
      const { status, stoppedReason } = await resolveTaskStatusAndIp(cfg, ecs, session.taskArn);
      if (status === 'STOPPED') {
        if (session.stage === 'ready' || session.stage === 'wiped') {
          session.wiped = true;
          liveJobs.delete(jobId);
          return NextResponse.json({
            job_id: jobId,
            stage: 'wiped',
            message: 'Auto-delete timer expired and temporary workspace was wiped.',
            wiped: true,
          });
        }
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
