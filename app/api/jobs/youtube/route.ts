import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import {
  enforceAllGuards,
  estimateJobCost,
  getEnvConfig,
  getMissingEnvVars,
  incrementMonthlyCount,
  isAuthorizedCostTestRequest,
  launchFargateTask,
  liveJobs,
  makeEcsClient,
  normalizeRequestedShorts,
  validateYoutubeUrl,
} from '@/src/lib/clipforge-aws';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

export async function POST(request: Request) {
  try {
    let body: {
      url?: string;
      requested_shorts?: number;
      test_ceiling_usd?: number;
      simulate_over_budget_stage?: string;
    } = {};
    try {
      body = (await request.json()) as typeof body;
    } catch {
      return NextResponse.json({ detail: 'Invalid JSON request body.' }, { status: 400 });
    }

    const rawUrl = (body.url || '').trim();
    if (!rawUrl) {
      return NextResponse.json({ detail: 'Please paste a valid YouTube link.' }, { status: 400 });
    }

    let canonicalUrl: string;
    try {
      canonicalUrl = validateYoutubeUrl(rawUrl);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Invalid YouTube URL.';
      return NextResponse.json({ detail: msg }, { status: 400 });
    }

    const requestedShorts = normalizeRequestedShorts(body.requested_shorts);
    const cfg = getEnvConfig();
    const missing = getMissingEnvVars(cfg);
    if (missing.length > 0) {
      return NextResponse.json(
        { detail: `Server missing required AWS configuration: ${missing.join(', ')}` },
        { status: 503 }
      );
    }

    const authorizedTest = isAuthorizedCostTestRequest(request, cfg);
    const ceilingOverrideUsd =
      authorizedTest && typeof body.test_ceiling_usd === 'number' && body.test_ceiling_usd > 0
        ? body.test_ceiling_usd
        : null;
    const simulateStage =
      authorizedTest && typeof body.simulate_over_budget_stage === 'string'
        ? body.simulate_over_budget_stage.trim().slice(0, 40)
        : null;

    // Pre-flight cost estimation BEFORE launching ECS Fargate
    const costPlan = estimateJobCost({
      requestedShorts,
      inputMode: 'youtube',
      cfg,
      ceilingOverrideUsd,
    });
    if (costPlan.exceedsCeiling) {
      return NextResponse.json(
        {
          detail:
            'Processing could not be started due to a temporary processing cost limit. No credits were charged.',
          credits_refund_ratio: 1.0,
          cost_estimate_usd: costPlan.estimatedUsd,
          cost_ceiling_usd: costPlan.ceilingUsd,
        },
        { status: 429 }
      );
    }

    const ecs = makeEcsClient(cfg);
    try {
      await enforceAllGuards(ecs, cfg);
      incrementMonthlyCount(cfg.maxMonthlyJobs);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'System safety guard halted job.';
      const status = msg.includes('SYSTEM_PAUSED') || msg.includes('SYSTEM_BUSY') ? 429 : 503;
      return NextResponse.json({ detail: msg }, { status });
    }

    // Scenario A: Check if client closed connection before launching ECS task
    if (request.signal.aborted) {
      return NextResponse.json(
        { detail: 'Client cancelled request before Fargate worker launch.', stage: 'cancelled', credits_refund_ratio: 1.0 },
        { status: 499 }
      );
    }

    const jobId = crypto.randomUUID();
    const jobToken = crypto.randomBytes(24).toString('hex');

    const { taskArn, needsCookieStream } = await launchFargateTask({
      cfg,
      ecs,
      jobId,
      jobToken,
      inputMode: 'youtube',
      youtubeUrl: canonicalUrl,
      requestedShorts,
      costCeilingOverrideUsd: ceilingOverrideUsd,
      simulateOverBudgetStage: simulateStage,
    });

    const now = Date.now();
    liveJobs.set(jobId, {
      jobId,
      jobToken,
      taskArn,
      publicIp: null,
      inputMode: 'youtube',
      requestedShorts,
      costEstimateUsd: costPlan.estimatedUsd,
      costCeilingUsd: costPlan.ceilingUsd,
      startedAtMs: now,
      lastHeartbeatMs: now,
      stage: 'ecs_provisioning',
      wiped: false,
      costLogged: false,
      cookiesSynced: !needsCookieStream,
      cancelled: false,
      cancellationInProgress: false,
      creditsRefundRatio: 0,
      statusHistory: [{ stage: 'ecs_provisioning', timestampMs: now }],
    });

    return NextResponse.json({
      job_id: jobId,
      stage: 'ecs_provisioning',
      requested_shorts: requestedShorts,
      cost_estimate_usd: costPlan.estimatedUsd,
      cost_ceiling_usd: costPlan.ceilingUsd,
      message: `Launched ephemeral ARM64 Fargate worker for up to ${requestedShorts} Short${
        requestedShorts === 1 ? '' : 's'
      }...`,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unexpected server error starting YouTube job.';
    return NextResponse.json({ detail: msg }, { status: 500 });
  }
}
