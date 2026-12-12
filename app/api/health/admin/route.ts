import { NextResponse } from 'next/server';
import {
  costMetrics,
  getActiveFargateTaskCount,
  getEnvConfig,
  getMissingEnvVars,
  getTmpFreeBytes,
  makeEcsClient,
  MAX_CONCURRENT_TASKS,
  readMonthlyCount,
} from '@/src/lib/clipforge-aws';

export const dynamic = 'force-dynamic';

export async function GET() {
  const cfg = getEnvConfig();
  const missing = getMissingEnvVars(cfg);
  const usage = readMonthlyCount();
  const freeGb = Number((getTmpFreeBytes() / 1024 ** 3).toFixed(2));
  let activeTasks = 0;
  let ecsCheckError: string | null = null;

  if (missing.length === 0) {
    try {
      const ecs = makeEcsClient(cfg);
      activeTasks = await getActiveFargateTaskCount(ecs, cfg.ecsClusterName);
    } catch (err) {
      ecsCheckError = err instanceof Error ? err.message : 'Unable to query ECS cluster';
    }
  }

  const avgCost =
    costMetrics.length > 0
      ? Number(
          (costMetrics.reduce((acc, c) => acc + c.total_usd, 0) / costMetrics.length).toFixed(6)
        )
      : 0;

  return NextResponse.json({
    status: 'ok',
    region: cfg.region,
    missing_env_vars: missing,
    cookies_configured: Boolean(cfg.ytCookiesB64),
    safety_guard: {
      month: usage.month,
      monthly_jobs: usage.count,
      max_monthly_jobs: cfg.maxMonthlyJobs,
      tmp_free_gb: freeGb,
      min_required_free_gb: 5.0,
      active_fargate_tasks: activeTasks,
      max_concurrent_tasks: MAX_CONCURRENT_TASKS,
      ecs_check_error: ecsCheckError,
    },
    cost_audit: {
      max_cost_per_short_usd: cfg.maxCostPerShortUsd,
      min_job_cost_ceiling_usd: cfg.minJobCostCeilingUsd,
      target_usd_per_30m_video: Number(Math.max(cfg.minJobCostCeilingUsd, 5 * cfg.maxCostPerShortUsd).toFixed(4)),
      tracked_session_jobs: costMetrics.length,
      average_usd: avgCost,
      latest_job_cost: costMetrics[costMetrics.length - 1] || null,
    },
  });
}
