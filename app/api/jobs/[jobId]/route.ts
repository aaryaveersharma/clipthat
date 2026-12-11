import { NextResponse } from 'next/server';
import {
  getEnvConfig,
  liveJobs,
  makeEcsClient,
  recordCostAudit,
  resolveTaskStatusAndIp,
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

    if (!session.publicIp) {
      const { status, publicIp, stoppedReason } = await resolveTaskStatusAndIp(
        cfg,
        ecs,
        session.taskArn
      );
      if (status === 'STOPPED') {
        session.stage = 'failed';
        return NextResponse.json({
          job_id: jobId,
          stage: 'failed',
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
      return NextResponse.json(data);
    } catch {
      const { status, stoppedReason } = await resolveTaskStatusAndIp(cfg, ecs, session.taskArn);
      if (status === 'STOPPED') {
        if (session.stage === 'ready' || session.stage === 'wiped') {
          session.wiped = true;
          liveJobs.delete(jobId);
          return NextResponse.json({
            job_id: jobId,
            stage: 'wiped',
            message: '10-minute auto-delete timer expired and workspace was wiped.',
            wiped: true,
          });
        }
        return NextResponse.json({
          job_id: jobId,
          stage: 'failed',
          message: stoppedReason || 'Fargate worker exited before completion.',
          error: stoppedReason || 'Fargate worker exited before completion.',
        });
      }

      return NextResponse.json({
        job_id: jobId,
        stage: 'booting_worker',
        message: 'Connecting to Fargate worker on port 8080...',
      });
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to check job status.';
    return NextResponse.json({ detail: msg }, { status: 500 });
  }
}
