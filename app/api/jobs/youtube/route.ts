import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import {
  DEFAULT_MAX_VIDEO_DURATION_SEC,
  formatTokenCount,
  sanitizeSubtitleSettings,
  sanitizeVideoDurationLimitSec,
  shortsToMillitokens,
} from '@/src/shared/clipthat-config';
import {
  assertSameOriginMutation,
  createGenerationRecord,
  deductTokensAtomic,
  getAuthenticatedUserProfile,
  refundTokensForJob,
} from '@/src/lib/supabase-store';
import { isSupabaseServerConfigured } from '@/src/lib/supabase/config';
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
  stopFargateTaskSafely,
  validateYoutubeUrl,
} from '@/src/lib/clipforge-aws';
import type { SubtitleCustomization } from '@/src/shared/types';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

export async function POST(request: Request) {
  if (!assertSameOriginMutation(request)) {
    return NextResponse.json({ detail: 'Invalid request origin.' }, { status: 403 });
  }

  try {
    let body: {
      url?: string;
      requested_shorts?: number;
      subtitle_settings?: Partial<SubtitleCustomization>;
      test_ceiling_usd?: number;
      simulate_over_budget_stage?: string;
    } = {};
    try {
      body = (await request.json()) as typeof body;
    } catch {
      return NextResponse.json({ detail: 'Invalid JSON request body.' }, { status: 400 });
    }

    const cfg = getEnvConfig();
    const authorizedTest = isAuthorizedCostTestRequest(request, cfg);

    if (!authorizedTest && !isSupabaseServerConfigured()) {
      return NextResponse.json(
        {
          code: 'SUPABASE_NOT_CONFIGURED',
          detail: 'Supabase authentication and token ledger are not configured on this server.',
        },
        { status: 503 }
      );
    }

    const user = isSupabaseServerConfigured()
      ? await getAuthenticatedUserProfile().catch(() => null)
      : null;

    if (!user && !authorizedTest) {
      return NextResponse.json(
        { detail: 'Please sign in to create Shorts.' },
        { status: 401 }
      );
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
    const subtitleSettings = sanitizeSubtitleSettings(body.subtitle_settings);
    const requiredMillitokens = shortsToMillitokens(requestedShorts);

    // Server-side authoritative balance check BEFORE any ECS dispatch or deduction
    if (user) {
      const availableMilli = user.purchasedMillitokens + user.promoMillitokens;
      if (availableMilli < requiredMillitokens) {
        return NextResponse.json(
          {
            code: 'INSUFFICIENT_TOKENS',
            title: 'Not Enough Tokens',
            detail: 'Buy some tokens to continue creating Shorts.',
            required_tokens: Number((requiredMillitokens / 1000).toFixed(2)),
            available_tokens: Number((availableMilli / 1000).toFixed(2)),
          },
          { status: 402 }
        );
      }
    }

    const missing = getMissingEnvVars(cfg);
    if (missing.length > 0) {
      return NextResponse.json(
        { detail: `Server missing required AWS configuration: ${missing.join(', ')}` },
        { status: 503 }
      );
    }

    const ceilingOverrideUsd =
      authorizedTest && typeof body.test_ceiling_usd === 'number' && body.test_ceiling_usd > 0
        ? body.test_ceiling_usd
        : null;
    const simulateStage =
      authorizedTest && typeof body.simulate_over_budget_stage === 'string'
        ? body.simulate_over_budget_stage.trim().slice(0, 40)
        : null;

    const userMaxDurationSec = sanitizeVideoDurationLimitSec(
      user?.maxVideoDurationSec ?? DEFAULT_MAX_VIDEO_DURATION_SEC
    );

    // Pre-flight cost estimation BEFORE launching ECS Fargate
    const costPlan = estimateJobCost({
      requestedShorts,
      inputMode: 'youtube',
      maxVideoDurationSec: userMaxDurationSec,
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

    const jobId = crypto.randomUUID();
    const jobToken = crypto.randomBytes(24).toString('hex');

    // Atomically deduct fractional tokens (0.2 per Short) in Supabase PostgreSQL before spawning Fargate task
    if (user) {
      const deductRes = await deductTokensAtomic({
        userId: user.id,
        jobId,
        costMillitokens: requiredMillitokens,
        note: `Generate ${requestedShorts} Short${requestedShorts === 1 ? '' : 's'} (${formatTokenCount(requiredMillitokens)} tokens)`,
      });
      if (!deductRes.ok) {
        return NextResponse.json(
          {
            code: 'INSUFFICIENT_TOKENS',
            title: 'Not Enough Tokens',
            detail: 'Buy some tokens to continue creating Shorts.',
            required_tokens: Number((requiredMillitokens / 1000).toFixed(2)),
            available_tokens: Number((deductRes.balanceMillitokens / 1000).toFixed(2)),
          },
          { status: 402 }
        );
      }
    }

    let taskArn = '';
    let needsCookieStream = false;
    try {
      const launched = await launchFargateTask({
        cfg,
        ecs,
        jobId,
        jobToken,
        inputMode: 'youtube',
        youtubeUrl: canonicalUrl,
        requestedShorts,
        maxVideoDurationSec: userMaxDurationSec,
        subtitleSettings,
        costCeilingOverrideUsd: ceilingOverrideUsd,
        simulateOverBudgetStage: simulateStage,
      });
      taskArn = launched.taskArn;
      needsCookieStream = launched.needsCookieStream;
    } catch (launchErr) {
      if (user) {
        await refundTokensForJob({
          userId: user.id,
          jobId,
          ratio: 1.0,
          reason: 'Refunded: Fargate worker failed to start',
        });
      }
      throw launchErr;
    }

    const now = Date.now();
    liveJobs.set(jobId, {
      jobId,
      userId: user?.id || null,
      jobToken,
      taskArn,
      publicIp: null,
      inputMode: 'youtube',
      maxVideoDurationSec: userMaxDurationSec,
      youtubeUrl: canonicalUrl,
      tokensChargedMillitokens: requiredMillitokens,
      requestedShorts,
      subtitleSettings,
      costEstimateUsd: costPlan.estimatedUsd,
      costCeilingUsd: costPlan.ceilingUsd,
      startedAtMs: now,
      lastHeartbeatMs: now,
      readyAtMs: null,
      expiresAtMs: null,
      retentionSeconds: cfg.postReadyRetentionSeconds,
      stage: 'ecs_provisioning',
      wiped: false,
      costLogged: false,
      cookiesSynced: !needsCookieStream,
    });

    const initMsg = `Launched ephemeral ARM64 Fargate worker for up to ${requestedShorts} Short${
      requestedShorts === 1 ? '' : 's'
    }...`;

    if (user) {
      try {
        await createGenerationRecord({
          jobId,
          userId: user.id,
          youtubeUrl: canonicalUrl,
          requestedShorts,
          tokensChargedMillitokens: requiredMillitokens,
          subtitleSettings,
          message: initMsg,
        });
      } catch (dbErr) {
        liveJobs.delete(jobId);
        await stopFargateTaskSafely(cfg, ecs, taskArn, 'Failed to persist generation record').catch(
          () => {}
        );
        await refundTokensForJob({
          userId: user.id,
          jobId,
          ratio: 1.0,
          reason: 'Refunded: generation job metadata failed to initialize',
        }).catch(() => {});
        throw dbErr;
      }
    }

    const updatedUser = user
      ? await getAuthenticatedUserProfile().catch(() => user)
      : null;

    return NextResponse.json({
      job_id: jobId,
      stage: 'ecs_provisioning',
      requested_shorts: requestedShorts,
      subtitle_settings: subtitleSettings,
      retention_seconds: cfg.postReadyRetentionSeconds,
      cost_estimate_usd: costPlan.estimatedUsd,
      cost_ceiling_usd: costPlan.ceilingUsd,
      tokens_charged: Number((requiredMillitokens / 1000).toFixed(2)),
      user: updatedUser,
      message: initMsg,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unexpected server error starting YouTube job.';
    return NextResponse.json({ detail: msg }, { status: 500 });
  }
}
