import {
  DescribeTasksCommand,
  ECSClient,
  ListTasksCommand,
  RunTaskCommand,
  StopTaskCommand,
} from '@aws-sdk/client-ecs';
import crypto from 'node:crypto';
import fs from 'node:fs';
import zlib from 'node:zlib';
import {
  DEFAULT_MAX_VIDEO_DURATION_SEC,
  DEFAULT_SUBTITLE_SETTINGS,
  getPostReadyRetentionSeconds,
  sanitizeSubtitleSettings,
  sanitizeVideoDurationLimitSec,
} from '@/src/shared/clipthat-config';
import { refundTokensForJob, updateGenerationRecord } from '@/src/lib/supabase-store';
export { updateGenerationRecord };
import type { CostAuditMetrics, LiveJobStatus, SubtitleCustomization } from '@/src/shared/types';
export type { LiveJobStatus };

export const USAGE_FILE = '/tmp/clipforge_monthly_usage.json';
export const MIN_FREE_BYTES = 5 * 1024 * 1024 * 1024;
export const MAX_CONCURRENT_TASKS = 3;
export const MAX_VIDEO_DURATION_SEC = DEFAULT_MAX_VIDEO_DURATION_SEC;

// Measured ap-southeast-2 (Sydney) rates:
// 2 vCPU * $0.03885 + 4 GB * $0.00426 + Public IPv4 $0.00500 = $0.09974 / hr
export const FARGATE_HOURLY_TOTAL_USD = 0.09974;
export const EGRESS_PER_GB_USD = 0.098;
export const BEDROCK_TYPICAL_JOB_USD = 0.000246;
export const MAX_JOB_WALL_MS = 15 * 60 * 1000;

export function getWallClockLimitMs(maxVideoDurationSec?: number | null): number {
  const limit = sanitizeVideoDurationLimitSec(maxVideoDurationSec ?? DEFAULT_MAX_VIDEO_DURATION_SEC);
  if (limit >= 10800) return 38 * 60 * 1000;
  if (limit >= 7200) return 30 * 60 * 1000;
  if (limit >= 3600) return 22 * 60 * 1000;
  return MAX_JOB_WALL_MS;
}

export function getScaledMinJobCostCeilingUsd(
  baseMinCeilingUsd: number,
  maxVideoDurationSec?: number | null
): number {
  const limit = sanitizeVideoDurationLimitSec(maxVideoDurationSec ?? DEFAULT_MAX_VIDEO_DURATION_SEC);
  if (limit >= 10800) return Math.max(baseMinCeilingUsd, 0.085);
  if (limit >= 7200) return Math.max(baseMinCeilingUsd, 0.065);
  if (limit >= 3600) return Math.max(baseMinCeilingUsd, 0.045);
  return baseMinCeilingUsd;
}

export interface LiveSession {
  jobId: string;
  userId?: string | null;
  jobToken: string;
  taskArn: string;
  publicIp: string | null;
  inputMode: 'youtube' | 'upload';
  maxVideoDurationSec?: number;
  requestedShorts: number;
  subtitleSettings?: SubtitleCustomization;
  costEstimateUsd: number;
  costCeilingUsd: number;
  startedAtMs: number;
  lastHeartbeatMs: number;
  readyAtMs?: number | null;
  expiresAtMs?: number | null;
  retentionSeconds: number;
  stage: string;
  lastSyncedStage?: string;
  wiped: boolean;
  costLogged: boolean;
  cookiesSynced: boolean;
  azureIngested?: boolean;
  ingestionPromise?: Promise<{
    success: boolean;
    uploadedClips: number;
    zipUploaded: boolean;
    error?: string;
  }>;
  youtubeUrl?: string;
  uploadFilename?: string;
  tokensChargedMillitokens?: number;
  cancelled?: boolean;
  cancellationInProgress?: boolean;
  cancellationReason?: string;
  creditsRefundRatio?: number;
  statusHistory?: Array<{ stage: string; timestampMs: number }>;
}

interface GlobalStore {
  liveJobs: Map<string, LiveSession>;
  costMetrics: CostAuditMetrics[];
  refundedJobIds: Set<string>;
  sweeperRunning: boolean;
}

const g = globalThis as unknown as { __clipthatStore?: GlobalStore };
if (!g.__clipthatStore) {
  g.__clipthatStore = {
    liveJobs: new Map<string, LiveSession>(),
    costMetrics: [],
    refundedJobIds: new Set<string>(),
    sweeperRunning: false,
  };
}

export const liveJobs = g.__clipthatStore.liveJobs;
export const costMetrics = g.__clipthatStore.costMetrics;
export const refundedJobIds = g.__clipthatStore.refundedJobIds;
export const HEARTBEAT_TIMEOUT_MS = 60 * 1000;

function parsePositiveFloat(raw: string | undefined, fallback: number): number {
  const num = Number((raw || '').trim());
  return Number.isFinite(num) && num > 0 ? num : fallback;
}

export function getEnvConfig() {
  return {
    accessKeyId: (process.env.AWS_ACCESS_KEY_ID || '').trim(),
    secretAccessKey: (process.env.AWS_SECRET_ACCESS_KEY || '').trim(),
    region: (process.env.AWS_REGION || 'ap-southeast-2').trim(),
    ecsClusterName: (process.env.ECS_CLUSTER_NAME || '').trim(),
    ecsTaskDefinition: (process.env.ECS_TASK_DEFINITION || '').trim(),
    ecsSubnetId: (process.env.ECS_SUBNET_ID || '').trim(),
    ecsSecurityGroupId: (process.env.ECS_SECURITY_GROUP_ID || '').trim(),
    ytCookiesB64: (process.env.YT_COOKIES_B64 || '').trim(),
    maxMonthlyJobs: Math.max(1, Number(process.env.MAX_MONTHLY_JOBS || '3000') || 3000),
    maxCostPerShortUsd: parsePositiveFloat(process.env.MAX_COST_PER_SHORT_USD, 0.012),
    minJobCostCeilingUsd: parsePositiveFloat(process.env.MIN_JOB_COST_CEILING_USD, 0.025),
    costAuditTestKey: (process.env.COST_AUDIT_TEST_KEY || '').trim(),
    ecsContainerName: (process.env.ECS_CONTAINER_NAME || 'clipforge-worker').trim(),
    postReadyRetentionSeconds: getPostReadyRetentionSeconds(),
  };
}

export function isAuthorizedCostTestRequest(
  request: Request,
  cfg: ReturnType<typeof getEnvConfig>
): boolean {
  const provided = (request.headers.get('x-clipthat-audit-key') || '').trim();
  if (!provided) return false;
  const expected = cfg.costAuditTestKey || cfg.secretAccessKey.slice(0, 12);
  if (!expected) return false;
  const a = Buffer.from(provided, 'utf-8');
  const b = Buffer.from(expected, 'utf-8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function normalizeRequestedShorts(raw: unknown): number {
  const num = Number(raw);
  if (!Number.isFinite(num)) return 5;
  return Math.max(1, Math.min(5, Math.round(num)));
}

export function estimateJobCost(params: {
  requestedShorts: number;
  inputMode: 'youtube' | 'upload';
  durationSec?: number | null;
  maxVideoDurationSec?: number | null;
  cfg: ReturnType<typeof getEnvConfig>;
  ceilingOverrideUsd?: number | null;
}): {
  estimatedUsd: number;
  ceilingUsd: number;
  expectedRuntimeSec: number;
  exceedsCeiling: boolean;
} {
  const { requestedShorts, inputMode, durationSec, maxVideoDurationSec, cfg, ceilingOverrideUsd } = params;
  const effectiveMaxDuration = sanitizeVideoDurationLimitSec(
    maxVideoDurationSec ?? DEFAULT_MAX_VIDEO_DURATION_SEC
  );
  const bootAndFetchSec =
    inputMode === 'youtube'
      ? effectiveMaxDuration >= 7200
        ? 95
        : effectiveMaxDuration >= 3600
        ? 65
        : 40
      : 25;
  const discoverySec =
    durationSec && durationSec <= 120
      ? 15
      : durationSec
      ? Math.min(75, Math.max(20, durationSec * 0.05))
      : effectiveMaxDuration >= 7200
      ? 68
      : effectiveMaxDuration >= 3600
      ? 55
      : 45;
  const perShortSec = 22;
  const expectedRuntimeSec = Math.round(
    bootAndFetchSec + discoverySec + requestedShorts * perShortSec
  );
  const fargateIpUsd = (expectedRuntimeSec / 3600) * FARGATE_HOURLY_TOTAL_USD;
  const egressUsd = ((requestedShorts * 6.5) / 1024) * EGRESS_PER_GB_USD;
  const estimatedUsd = Number((fargateIpUsd + BEDROCK_TYPICAL_JOB_USD + egressUsd).toFixed(6));

  const scaledMinCeiling = getScaledMinJobCostCeilingUsd(
    cfg.minJobCostCeilingUsd,
    effectiveMaxDuration
  );
  const baseCeiling = Math.max(
    scaledMinCeiling,
    requestedShorts * cfg.maxCostPerShortUsd
  );
  const ceilingUsd =
    ceilingOverrideUsd && ceilingOverrideUsd > 0
      ? Number(Math.min(baseCeiling, ceilingOverrideUsd).toFixed(6))
      : Number(baseCeiling.toFixed(6));

  return {
    estimatedUsd,
    ceilingUsd,
    expectedRuntimeSec,
    exceedsCeiling: estimatedUsd > ceilingUsd,
  };
}

export function getMissingEnvVars(cfg: ReturnType<typeof getEnvConfig>): string[] {
  const missing: string[] = [];
  if (!cfg.accessKeyId) missing.push('AWS_ACCESS_KEY_ID');
  if (!cfg.secretAccessKey) missing.push('AWS_SECRET_ACCESS_KEY');
  if (!cfg.region) missing.push('AWS_REGION');
  if (!cfg.ecsClusterName) missing.push('ECS_CLUSTER_NAME');
  if (!cfg.ecsTaskDefinition) missing.push('ECS_TASK_DEFINITION');
  if (!cfg.ecsSubnetId) missing.push('ECS_SUBNET_ID');
  if (!cfg.ecsSecurityGroupId) missing.push('ECS_SECURITY_GROUP_ID');
  return missing;
}

export function makeEcsClient(cfg: ReturnType<typeof getEnvConfig>) {
  return new ECSClient({
    region: cfg.region,
    credentials: {
      accessKeyId: cfg.accessKeyId,
      secretAccessKey: cfg.secretAccessKey,
    },
  });
}

export function currentUtcMonth(): string {
  return new Date().toISOString().slice(0, 7);
}

export function readMonthlyCount(): { month: string; count: number } {
  const month = currentUtcMonth();
  try {
    if (!fs.existsSync(USAGE_FILE)) return { month, count: 0 };
    const parsed = JSON.parse(fs.readFileSync(USAGE_FILE, 'utf-8')) as {
      month?: string;
      count?: number;
    };
    if (parsed.month !== month) return { month, count: 0 };
    return { month, count: Number(parsed.count || 0) };
  } catch {
    return { month, count: 0 };
  }
}

export function incrementMonthlyCount(maxJobs: number): void {
  const cur = readMonthlyCount();
  if (cur.count >= maxJobs) {
    throw new Error('SYSTEM_PAUSED: Monthly credit safety limit reached to prevent extra charges.');
  }
  fs.writeFileSync(USAGE_FILE, JSON.stringify({ month: cur.month, count: cur.count + 1 }), 'utf-8');
}

export function getTmpFreeBytes(): number {
  try {
    const stat = fs.statfsSync('/tmp');
    return stat.bavail * stat.bsize;
  } catch {
    return 10 * 1024 * 1024 * 1024;
  }
}

export async function getActiveFargateTaskCount(
  ecs: ECSClient,
  clusterName: string
): Promise<number> {
  if (!clusterName) return 0;
  const [running, pending] = await Promise.all([
    ecs.send(new ListTasksCommand({ cluster: clusterName, desiredStatus: 'RUNNING' })),
    ecs.send(new ListTasksCommand({ cluster: clusterName, desiredStatus: 'PENDING' })),
  ]);
  return new Set([...(running.taskArns || []), ...(pending.taskArns || [])]).size;
}

export async function enforceAllGuards(
  ecs: ECSClient,
  cfg: ReturnType<typeof getEnvConfig>
): Promise<void> {
  const cur = readMonthlyCount();
  if (cur.count >= cfg.maxMonthlyJobs) {
    throw new Error('SYSTEM_PAUSED: Monthly credit safety limit reached to prevent extra charges.');
  }
  if (getTmpFreeBytes() < MIN_FREE_BYTES) {
    throw new Error('SYSTEM_BUSY: Temporary disk limit reached.');
  }
  const active = await getActiveFargateTaskCount(ecs, cfg.ecsClusterName);
  if (active >= MAX_CONCURRENT_TASKS) {
    throw new Error(
      'SYSTEM_BUSY: Maximum 3 concurrent Fargate jobs running. Please wait a moment and try again.'
    );
  }
}

export function validateYoutubeUrl(rawUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Invalid YouTube URL.');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('URL must start with http or https.');
  }
  const host = parsed.hostname.toLowerCase();
  if (!['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be'].includes(host)) {
    throw new Error('Only youtube.com or youtu.be URLs are allowed.');
  }
  let vid = '';
  if (host === 'youtu.be') {
    vid = parsed.pathname.replace(/^\/+/, '').split('/')[0] || '';
  } else if (parsed.pathname.startsWith('/shorts/')) {
    vid = parsed.pathname.split('/')[2] || '';
  } else if (parsed.pathname.startsWith('/embed/')) {
    vid = parsed.pathname.split('/')[2] || '';
  } else if (parsed.pathname.startsWith('/live/')) {
    vid = parsed.pathname.split('/')[2] || '';
  } else {
    vid = parsed.searchParams.get('v') || '';
  }
  if (!/^[A-Za-z0-9_-]{11}$/.test(vid)) {
    throw new Error('Invalid 11-character YouTube video ID.');
  }
  return `https://www.youtube.com/watch?v=${vid}`;
}

export function compressCookiesForEcs(ytCookiesB64: string): {
  mode: 'none' | 'gzip_env' | 'stream';
  gzB64?: string;
} {
  if (!ytCookiesB64) return { mode: 'none' };
  try {
    const rawBuf = Buffer.from(ytCookiesB64, 'base64');
    const gzB64 = zlib.gzipSync(rawBuf).toString('base64');
    if (gzB64.length <= 4500) {
      return { mode: 'gzip_env', gzB64 };
    }
    return { mode: 'stream' };
  } catch {
    return { mode: 'stream' };
  }
}

export async function launchFargateTask(params: {
  cfg: ReturnType<typeof getEnvConfig>;
  ecs: ECSClient;
  jobId: string;
  jobToken: string;
  inputMode: 'youtube' | 'upload';
  youtubeUrl?: string;
  requestedShorts?: number;
  maxVideoDurationSec?: number;
  subtitleSettings?: SubtitleCustomization;
  costCeilingOverrideUsd?: number | null;
  simulateOverBudgetStage?: string | null;
}): Promise<{ taskArn: string; needsCookieStream: boolean }> {
  const {
    cfg,
    ecs,
    jobId,
    jobToken,
    inputMode,
    youtubeUrl = '',
    requestedShorts = 5,
    maxVideoDurationSec = DEFAULT_MAX_VIDEO_DURATION_SEC,
    subtitleSettings = DEFAULT_SUBTITLE_SETTINGS,
    costCeilingOverrideUsd = null,
    simulateOverBudgetStage = null,
  } = params;

  const sub = sanitizeSubtitleSettings(subtitleSettings);
  const effectiveMaxDuration = sanitizeVideoDurationLimitSec(maxVideoDurationSec);
  const scaledMinCeiling = getScaledMinJobCostCeilingUsd(
    cfg.minJobCostCeilingUsd,
    effectiveMaxDuration
  );

  const envList: Array<{ name: string; value: string }> = [
    { name: 'AWS_REGION', value: cfg.region },
    { name: 'MAX_MONTHLY_JOBS', value: String(cfg.maxMonthlyJobs) },
    { name: 'MAX_COST_PER_SHORT_USD', value: String(cfg.maxCostPerShortUsd) },
    { name: 'MIN_JOB_COST_CEILING_USD', value: String(scaledMinCeiling) },
    { name: 'MAX_VIDEO_DURATION_SEC', value: String(effectiveMaxDuration) },
    { name: 'REQUESTED_SHORTS', value: String(requestedShorts) },
    { name: 'JOB_ID', value: jobId },
    { name: 'JOB_TOKEN', value: jobToken },
    { name: 'INPUT_MODE', value: inputMode },
    { name: 'YOUTUBE_URL', value: youtubeUrl },
    { name: 'POST_READY_RETENTION_SECONDS', value: String(cfg.postReadyRetentionSeconds) },
    { name: 'SUBTITLE_FONT', value: sub.fontFamily },
    { name: 'SUBTITLE_COLOR', value: sub.textColor },
    { name: 'SUBTITLE_OUTLINE_COLOR', value: sub.outlineColor },
    { name: 'SUBTITLE_POSITION', value: sub.position },
    { name: 'SUBTITLE_SIZE', value: sub.size },
    { name: 'SUBTITLE_BG_BOX', value: sub.bgBox ? '1' : '0' },
    { name: 'SUBJECT_TRACKING', value: sub.subjectTracking ? '1' : '0' },
  ];

  if (costCeilingOverrideUsd && costCeilingOverrideUsd > 0) {
    envList.push({ name: 'COST_CEILING_OVERRIDE_USD', value: String(costCeilingOverrideUsd) });
  }
  if (simulateOverBudgetStage) {
    envList.push({ name: 'SIMULATE_OVER_BUDGET_STAGE', value: simulateOverBudgetStage });
  }

  let needsCookieStream = false;
  if (inputMode === 'youtube' && cfg.ytCookiesB64) {
    const packed = compressCookiesForEcs(cfg.ytCookiesB64);
    if (packed.mode === 'gzip_env' && packed.gzB64) {
      envList.push({ name: 'YT_COOKIES_GZ_B64', value: packed.gzB64 });
    } else if (packed.mode === 'stream') {
      envList.push({ name: 'WAIT_FOR_COOKIES', value: '1' });
      needsCookieStream = true;
    }
  }

  const runRes = await ecs.send(
    new RunTaskCommand({
      cluster: cfg.ecsClusterName,
      taskDefinition: cfg.ecsTaskDefinition,
      launchType: 'FARGATE',
      platformVersion: 'LATEST',
      count: 1,
      networkConfiguration: {
        awsvpcConfiguration: {
          subnets: [cfg.ecsSubnetId],
          securityGroups: [cfg.ecsSecurityGroupId],
          assignPublicIp: 'ENABLED',
        },
      },
      overrides: {
        containerOverrides: [
          {
            name: cfg.ecsContainerName,
            command: ['python', '-u', 'worker.py'],
            environment: envList,
          },
        ],
      },
    })
  );

  const taskArn = runRes.tasks?.[0]?.taskArn;
  if (!taskArn) {
    const reason = runRes.failures?.[0]?.reason || 'RunTask returned no running task.';
    throw new Error(`ECS RunTask failed: ${reason}`);
  }
  return { taskArn, needsCookieStream };
}

export async function stopFargateTaskSafely(
  cfg: ReturnType<typeof getEnvConfig>,
  ecs: ECSClient,
  taskArn: string,
  reason: string
): Promise<void> {
  if (!taskArn || !cfg.ecsClusterName) return;
  try {
    await ecs.send(
      new StopTaskCommand({
        cluster: cfg.ecsClusterName,
        task: taskArn,
        reason: reason.slice(0, 240),
      })
    );
  } catch {
    // Best-effort task termination
  }
}

export async function describeEniPublicIp(
  cfg: ReturnType<typeof getEnvConfig>,
  eniId: string
): Promise<string | null> {
  const host = `ec2.${cfg.region}.amazonaws.com`;
  const body = new URLSearchParams({
    Action: 'DescribeNetworkInterfaces',
    'NetworkInterfaceId.1': eniId,
    Version: '2016-11-15',
  }).toString();
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const ds = amzDate.slice(0, 8);
  const sha256 = (d: string) => crypto.createHash('sha256').update(d).digest('hex');
  const hmac = (k: crypto.BinaryLike, d: string) =>
    crypto.createHmac('sha256', k).update(d).digest();
  const canonicalHeaders = `content-type:application/x-www-form-urlencoded\nhost:${host}\nx-amz-date:${amzDate}\n`;
  const signedHeaders = 'content-type;host;x-amz-date';
  const canonicalRequest = ['POST', '/', '', canonicalHeaders, signedHeaders, sha256(body)].join(
    '\n'
  );
  const scope = `${ds}/${cfg.region}/ec2/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256(canonicalRequest)].join('\n');
  const kSigning = hmac(
    hmac(hmac(hmac(`AWS4${cfg.secretAccessKey}`, ds), cfg.region), 'ec2'),
    'aws4_request'
  );
  const sig = crypto.createHmac('sha256', kSigning).update(stringToSign).digest('hex');
  const res = await fetch(`https://${host}/`, {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      host,
      'x-amz-date': amzDate,
      Authorization: `AWS4-HMAC-SHA256 Credential=${cfg.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${sig}`,
    },
    body,
  });
  const xml = await res.text();
  return xml.match(/<publicIp>([^<]+)<\/publicIp>/)?.[1] || null;
}

export async function resolveTaskStatusAndIp(
  cfg: ReturnType<typeof getEnvConfig>,
  ecs: ECSClient,
  taskArn: string
): Promise<{ status: string; publicIp: string | null; stoppedReason: string | null }> {
  const desc = await ecs.send(
    new DescribeTasksCommand({ cluster: cfg.ecsClusterName, tasks: [taskArn] })
  );
  const task = desc.tasks?.[0];
  if (!task) {
    return { status: 'UNKNOWN', publicIp: null, stoppedReason: 'Task not found' };
  }
  const eniId = task.attachments
    ?.find((a) => a.type === 'ElasticNetworkInterface')
    ?.details?.find((d) => d.name === 'networkInterfaceId')?.value;
  const publicIp = eniId ? await describeEniPublicIp(cfg, eniId) : null;
  return {
    status: task.lastStatus || 'UNKNOWN',
    publicIp,
    stoppedReason: task.stoppedReason || null,
  };
}

export async function waitForWorkerReady(
  cfg: ReturnType<typeof getEnvConfig>,
  ecs: ECSClient,
  taskArn: string,
  jobToken: string
): Promise<string> {
  for (let i = 0; i < 150; i++) {
    const { status, publicIp, stoppedReason } = await resolveTaskStatusAndIp(cfg, ecs, taskArn);
    if (status === 'STOPPED') {
      throw new Error(
        `Fargate worker stopped unexpectedly: ${stoppedReason || 'Check CloudWatch logs'}`
      );
    }
    if (status === 'RUNNING' && publicIp) {
      try {
        const res = await fetch(`http://${publicIp}:8080/internal/health`, {
          headers: { 'X-Job-Token': jobToken },
          signal: AbortSignal.timeout(2000),
        });
        if (res.ok) return publicIp;
      } catch {
        // Retry quickly until port 8080 binds
      }
    }
    await new Promise((r) => setTimeout(r, 800));
  }
  throw new Error('Timed out waiting for Fargate worker to boot.');
}

export async function syncCookiesIfNeeded(
  session: LiveSession,
  cfg: ReturnType<typeof getEnvConfig>
): Promise<void> {
  if (session.cookiesSynced || !session.publicIp || !cfg.ytCookiesB64) return;
  try {
    const res = await fetch(`http://${session.publicIp}:8080/internal/cookies`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Job-Token': session.jobToken,
      },
      body: JSON.stringify({ cookies_b64: cfg.ytCookiesB64 }),
      signal: AbortSignal.timeout(4000),
    });
    if (res.ok) {
      session.cookiesSynced = true;
    }
  } catch {
    // Worker may still be booting; next poll retries
  }
}

export async function triggerFargateWipe(jobId: string, reason = 'Retention window expired'): Promise<void> {
  const job = liveJobs.get(jobId);
  if (!job) return;
  if (job.wiped) return;
  job.wiped = true;
  job.stage = 'wiped';

  if (job.publicIp) {
    try {
      await fetch(`http://${job.publicIp}:8080/internal/wipe`, {
        method: 'POST',
        headers: { 'X-Job-Token': job.jobToken },
        signal: AbortSignal.timeout(4000),
      });
    } catch {
      // Best-effort remote wipe
    }
  }

  try {
    const cfg = getEnvConfig();
    if (cfg.accessKeyId && cfg.secretAccessKey && job.taskArn) {
      const ecs = makeEcsClient(cfg);
      await stopFargateTaskSafely(cfg, ecs, job.taskArn, reason);
      void (async () => {
        const stopped = await verifyTaskStopped(cfg, ecs, job.taskArn, 10);
        console.info(`[RETENTION_STOP_VERIFIED] Job ${jobId} ECS task STOPPED: ${stopped}`);
      })();
    }
  } catch {
    // Ignore stop errors if task already exited cleanly
  }

  if (!job.azureIngested && job.stage !== 'ready') {
    await updateGenerationRecord(jobId, {
      status: 'expired',
      stage: 'wiped',
      zipReady: false,
      expiredAt: new Date().toISOString(),
      message: '5-minute temporary download window expired. Video files have been removed.',
    });
  }

  liveJobs.delete(jobId);
}

export function recordCostAudit(data: LiveJobStatus, session: LiveSession): void {
  if (data.cost_audit && !session.costLogged) {
    session.costLogged = true;
    costMetrics.push({ ...data.cost_audit, job_id: session.jobId });
    console.info(
      '[COST_AUDIT]',
      JSON.stringify({
        job_id: session.jobId,
        requested_shorts: data.cost_audit.requested_shorts,
        generated_shorts: data.cost_audit.generated_shorts,
        worker_startup_sec: data.cost_audit.worker_startup_sec,
        processing_duration_sec: data.cost_audit.processing_duration_sec,
        fargate_usd: data.cost_audit.fargate_usd,
        bedrock_usd: data.cost_audit.bedrock_usd,
        egress_est_usd: data.cost_audit.egress_est_usd,
        total_usd: data.cost_audit.total_usd,
        cost_ceiling_usd: data.cost_audit.cost_ceiling_usd,
        cost_guard_triggered: data.cost_audit.cost_guard_triggered,
        cost_guard_reason: data.cost_audit.cost_guard_reason,
        cleanup_completed: data.cost_audit.cleanup_completed,
      })
    );
  }
}

export async function verifyTaskStopped(
  cfg: ReturnType<typeof getEnvConfig>,
  ecs: ECSClient,
  taskArn: string,
  maxRetries = 8
): Promise<boolean> {
  if (!taskArn || !cfg.ecsClusterName) return true;
  for (let i = 0; i < maxRetries; i++) {
    try {
      const desc = await ecs.send(
        new DescribeTasksCommand({ cluster: cfg.ecsClusterName, tasks: [taskArn] })
      );
      const status = desc.tasks?.[0]?.lastStatus;
      if (status === 'STOPPED') return true;
    } catch {
      // Continue polling
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  return false;
}

export async function cancelJobSafely(
  jobId: string,
  reason: string
): Promise<{ ok: boolean; alreadyCancelled: boolean }> {
  const session = liveJobs.get(jobId);
  if (!session) return { ok: false, alreadyCancelled: true };
  if (session.cancelled || session.cancellationInProgress) {
    return { ok: true, alreadyCancelled: true };
  }
  session.cancellationInProgress = true;
  session.cancelled = true;
  session.stage = 'cancelled';
  session.cancellationReason = reason;
  session.creditsRefundRatio = 1.0;
  if (!session.statusHistory) session.statusHistory = [];
  session.statusHistory.push({ stage: 'cancelled', timestampMs: Date.now() });

  if (session.userId) {
    await refundTokensForJob({
      userId: session.userId,
      jobId,
      ratio: 1.0,
      reason: `Job cancelled: ${reason}`,
    });
  }
  await updateGenerationRecord(jobId, {
    status: 'cancelled',
    stage: 'cancelled',
    zipReady: false,
    message: reason,
  });

  if (session.publicIp) {
    try {
      await fetch(`http://${session.publicIp}:8080/internal/cancel`, {
        method: 'POST',
        headers: { 'X-Job-Token': session.jobToken },
        signal: AbortSignal.timeout(2000),
      });
    } catch {
      // Worker might not have booted yet
    }
  }

  const cfg = getEnvConfig();
  if (cfg.accessKeyId && cfg.secretAccessKey && session.taskArn) {
    const ecs = makeEcsClient(cfg);
    await stopFargateTaskSafely(cfg, ecs, session.taskArn, reason);
    console.info(`[FARGATE_STOP] Task ${session.taskArn} stopped for job ${jobId}. Reason: ${reason}`);

    void (async () => {
      const isStopped = await verifyTaskStopped(cfg, ecs, session.taskArn, 8);
      console.info(
        `[FARGATE_STOP_VERIFIED] Task ${session.taskArn} reached STOPPED: ${isStopped}`
      );
    })();
  }

  return { ok: true, alreadyCancelled: false };
}

export function startBackgroundSweeper(): void {
  if (g.__clipthatStore?.sweeperRunning) return;
  if (g.__clipthatStore) {
    g.__clipthatStore.sweeperRunning = true;
  }

  let sweepActive = false;

  const sweeperTimer = setInterval(async () => {
    if (sweepActive) return;
    sweepActive = true;
    try {
      const now = Date.now();
      const cfg = getEnvConfig();
      const ecsReady = Boolean(cfg.accessKeyId && cfg.secretAccessKey);
      const ecs = ecsReady ? makeEcsClient(cfg) : null;

      for (const [jobId, session] of liveJobs.entries()) {
        if (session.azureIngested || session.stage === 'cancelled' || session.stage === 'failed') {
          if (now - session.startedAtMs > 15 * 60 * 1000) {
            liveJobs.delete(jobId);
          }
          continue;
        }

        // Autonomous wall-clock ceiling guard
        const sessionWallLimitMs = getWallClockLimitMs(session.maxVideoDurationSec);
        if (
          session.stage !== 'ready' &&
          now - session.startedAtMs > sessionWallLimitMs &&
          !session.cancellationInProgress
        ) {
          const limitMins = Math.round(sessionWallLimitMs / 60000);
          console.warn(
            `[WALLCLOCK_WATCHDOG] Job ${jobId} exceeded ${limitMins}-minute ceiling. Stopping Fargate task ${session.taskArn}...`
          );
          await cancelJobSafely(jobId, `WALLCLOCK: Exceeded ${limitMins}-minute processing limit`);
          continue;
        }

        if (!ecs) continue;

        try {
          // Resolve public IP autonomously even when no user browser is connected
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
              continue;
            }
            if (publicIp) {
              session.publicIp = publicIp;
            } else {
              continue;
            }
          }

          if (session.inputMode === 'youtube' && !session.cookiesSynced) {
            await syncCookiesIfNeeded(session, cfg);
          }

          // Autonomous status poll on Fargate worker so background jobs finish & upload to Azure even if browser closed
          const res = await fetch(`http://${session.publicIp}:8080/internal/status`, {
            headers: { 'X-Job-Token': session.jobToken },
            signal: AbortSignal.timeout(3500),
          });
          if (!res.ok) continue;

          const data = (await res.json()) as LiveJobStatus;
          session.stage = data.stage || session.stage;
          recordCostAudit(data, session);

          if (data.stage === 'ready') {
            const { ensureOutputsIngested } = await import('@/src/lib/azure-ingestion');
            await ensureOutputsIngested(session, data);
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
            session.stage = 'failed';
            liveJobs.delete(jobId);
          } else if (session.lastSyncedStage !== session.stage) {
            session.lastSyncedStage = session.stage;
            await updateGenerationRecord(jobId, {
              stage: session.stage,
              message: data.message,
              generatedShorts: data.generated_shorts ?? 0,
            });
          }
        } catch {
          // Check whether task stopped unexpectedly in background
          try {
            const { status, stoppedReason } = await resolveTaskStatusAndIp(cfg, ecs, session.taskArn);
            if (status === 'STOPPED' && !session.azureIngested) {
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
              session.stage = 'failed';
              liveJobs.delete(jobId);
            }
          } catch {
            // Transient ECS describe error; retry next cycle
          }
        }
      }
    } finally {
      sweepActive = false;
    }
  }, 4000);

  if (typeof sweeperTimer.unref === 'function') {
    sweeperTimer.unref();
  }
}

startBackgroundSweeper();
