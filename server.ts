import 'dotenv/config';
import {
  DescribeTasksCommand,
  ECSClient,
  ListTasksCommand,
  RunTaskCommand,
} from '@aws-sdk/client-ecs';
import crypto from 'node:crypto';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

const USAGE_FILE = '/tmp/clipforge_monthly_usage.json';
const MIN_FREE_BYTES = 5 * 1024 * 1024 * 1024;
const MAX_CONCURRENT_TASKS = 3;

interface LiveSession {
  jobId: string;
  jobToken: string;
  taskArn: string;
  publicIp: string | null;
  stage: string;
  costLogged: boolean;
}

const liveJobs = new Map<string, LiveSession>();
const costMetrics: Array<Record<string, unknown>> = [];

function envConfig() {
  return {
    accessKeyId: (process.env.AWS_ACCESS_KEY_ID || '').trim(),
    secretAccessKey: (process.env.AWS_SECRET_ACCESS_KEY || '').trim(),
    region: (process.env.AWS_REGION || 'us-east-1').trim(),
    ecsClusterName: (process.env.ECS_CLUSTER_NAME || '').trim(),
    ecsTaskDefinition: (process.env.ECS_TASK_DEFINITION || '').trim(),
    ecsSubnetId: (process.env.ECS_SUBNET_ID || '').trim(),
    ecsSecurityGroupId: (process.env.ECS_SECURITY_GROUP_ID || '').trim(),
    ytCookiesB64: (process.env.YT_COOKIES_B64 || '').trim(),
    maxMonthlyJobs: Math.max(1, Number(process.env.MAX_MONTHLY_JOBS || '3000') || 3000),
    ecsContainerName: (process.env.ECS_CONTAINER_NAME || 'clipforge-worker').trim(),
  };
}

function getMissingEnvVars(cfg: ReturnType<typeof envConfig>): string[] {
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

function currentUtcMonth(): string {
  return new Date().toISOString().slice(0, 7);
}

function readMonthlyCount(): { month: string; count: number } {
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

function incrementMonthlyCount(maxJobs: number): void {
  const cur = readMonthlyCount();
  if (cur.count >= maxJobs) {
    throw new Error('SYSTEM_PAUSED: Monthly credit safety limit reached to prevent extra charges.');
  }
  fs.writeFileSync(
    USAGE_FILE,
    JSON.stringify({ month: cur.month, count: cur.count + 1 }),
    'utf-8'
  );
}

function getTmpFreeBytes(): number {
  try {
    const stat = fs.statfsSync('/tmp');
    return stat.bavail * stat.bsize;
  } catch {
    return 10 * 1024 * 1024 * 1024;
  }
}

function validateYoutubeUrl(rawUrl: string): string {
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
  if (host === 'youtu.be') vid = parsed.pathname.replace(/^\/+/, '').split('/')[0] || '';
  else if (parsed.pathname.startsWith('/shorts/')) vid = parsed.pathname.split('/')[2] || '';
  else if (parsed.pathname.startsWith('/embed/')) vid = parsed.pathname.split('/')[2] || '';
  else vid = parsed.searchParams.get('v') || '';
  if (!/^[A-Za-z0-9_-]{11}$/.test(vid)) {
    throw new Error('Invalid 11-character YouTube video ID.');
  }
  return `https://www.youtube.com/watch?v=${vid}`;
}

async function describeEniPublicIp(
  cfg: ReturnType<typeof envConfig>,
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

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '64kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', mode: 'live-only-ephemeral' });
  });

  app.get('/api/health/admin', async (_req, res) => {
    const cfg = envConfig();
    const missing = getMissingEnvVars(cfg);
    const usage = readMonthlyCount();
    const freeGb = Number((getTmpFreeBytes() / 1024 ** 3).toFixed(2));
    let activeTasks = 0;

    if (missing.length === 0) {
      try {
        const ecs = new ECSClient({
          region: cfg.region,
          credentials: { accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey },
        });
        const [r, p] = await Promise.all([
          ecs.send(new ListTasksCommand({ cluster: cfg.ecsClusterName, desiredStatus: 'RUNNING' })),
          ecs.send(new ListTasksCommand({ cluster: cfg.ecsClusterName, desiredStatus: 'PENDING' })),
        ]);
        activeTasks = new Set([...(r.taskArns || []), ...(p.taskArns || [])]).size;
      } catch {
        // Ignore ECS check error when unconfigured
      }
    }

    res.json({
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
      },
      cost_audit: {
        target_usd_per_30m_video: 0.0094,
        tracked_session_jobs: costMetrics.length,
        average_usd: 0,
        latest_job_cost: costMetrics[costMetrics.length - 1] || null,
      },
    });
  });

  app.post('/api/jobs/youtube', async (req, res) => {
    try {
      const cfg = envConfig();
      const missing = getMissingEnvVars(cfg);
      if (missing.length > 0) {
        res.status(500).json({
          detail: `Missing required Render environment variables: ${missing.join(', ')}`,
        });
        return;
      }
      const canonicalUrl = validateYoutubeUrl(String(req.body?.youtube_url || ''));
      const freeBytes = getTmpFreeBytes();
      if (freeBytes < MIN_FREE_BYTES) {
        res.status(503).json({ detail: 'SYSTEM_BUSY: Temporary disk limit reached.' });
        return;
      }
      const ecs = new ECSClient({
        region: cfg.region,
        credentials: { accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey },
      });
      const [r, p] = await Promise.all([
        ecs.send(new ListTasksCommand({ cluster: cfg.ecsClusterName, desiredStatus: 'RUNNING' })),
        ecs.send(new ListTasksCommand({ cluster: cfg.ecsClusterName, desiredStatus: 'PENDING' })),
      ]);
      if (new Set([...(r.taskArns || []), ...(p.taskArns || [])]).size >= MAX_CONCURRENT_TASKS) {
        res.status(429).json({
          detail: 'SYSTEM_BUSY: Maximum 3 concurrent Fargate jobs running. Please retry shortly.',
        });
        return;
      }
      incrementMonthlyCount(cfg.maxMonthlyJobs);

      const jobId = crypto.randomUUID();
      const jobToken = crypto.randomBytes(24).toString('base64url');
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
                environment: [
                  { name: 'AWS_REGION', value: cfg.region },
                  { name: 'YT_COOKIES_B64', value: cfg.ytCookiesB64 },
                  { name: 'MAX_MONTHLY_JOBS', value: String(cfg.maxMonthlyJobs) },
                  { name: 'JOB_ID', value: jobId },
                  { name: 'JOB_TOKEN', value: jobToken },
                  { name: 'INPUT_MODE', value: 'youtube' },
                  { name: 'YOUTUBE_URL', value: canonicalUrl },
                ],
              },
            ],
          },
        })
      );
      const taskArn = runRes.tasks?.[0]?.taskArn;
      if (!taskArn) {
        res.status(502).json({ detail: 'ECS RunTask returned no running task.' });
        return;
      }
      liveJobs.set(jobId, {
        jobId,
        jobToken,
        taskArn,
        publicIp: null,
        stage: 'provisioning_fargate',
        costLogged: false,
      });
      res.json({ job_id: jobId, stage: 'provisioning_fargate' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to start job.';
      res.status(400).json({ detail: msg });
    }
  });

  app.get('/api/jobs/:jobId', async (req, res) => {
    const job = liveJobs.get(req.params.jobId);
    if (!job) {
      res.status(404).json({ detail: 'Live session expired or already deleted.' });
      return;
    }
    const cfg = envConfig();
    const ecs = new ECSClient({
      region: cfg.region,
      credentials: { accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey },
    });
    if (!job.publicIp) {
      const desc = await ecs.send(
        new DescribeTasksCommand({ cluster: cfg.ecsClusterName, tasks: [job.taskArn] })
      );
      const task = desc.tasks?.[0];
      const eni = task?.attachments
        ?.find((a) => a.type === 'ElasticNetworkInterface')
        ?.details?.find((d) => d.name === 'networkInterfaceId')?.value;
      if (eni) {
        job.publicIp = await describeEniPublicIp(cfg, eni);
      }
      if (!job.publicIp) {
        res.json({
          job_id: job.jobId,
          stage: task?.lastStatus === 'STOPPED' ? 'failed' : 'provisioning_fargate',
          message: `Fargate task status: ${task?.lastStatus || 'PROVISIONING'}`,
          error: task?.lastStatus === 'STOPPED' ? task.stoppedReason || 'Task stopped' : null,
        });
        return;
      }
    }
    try {
      const upstream = await fetch(`http://${job.publicIp}:8080/internal/status`, {
        headers: { 'X-Job-Token': job.jobToken },
      });
      if (upstream.ok) {
        const data = await upstream.json();
        res.json(data);
        return;
      }
    } catch {
      // Wait for internal worker port
    }
    res.json({
      job_id: job.jobId,
      stage: 'booting_worker',
      message: 'Waiting for Fargate worker API...',
    });
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ClipForge live server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
