import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { promisify } from 'node:util';
import { NextResponse } from 'next/server';
import {
  enforceAllGuards,
  estimateJobCost,
  getEnvConfig,
  getMissingEnvVars,
  getTmpFreeBytes,
  incrementMonthlyCount,
  launchFargateTask,
  liveJobs,
  makeEcsClient,
  MAX_VIDEO_DURATION_SEC,
  MIN_FREE_BYTES,
  normalizeRequestedShorts,
  waitForWorkerReady,
} from '@/src/lib/clipforge-aws';
import { getPostReadyRetentionSeconds } from '@/src/shared/clipthat-config';
import { getAuthenticatedUserProfile } from '@/src/lib/supabase-store';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const execFileAsync = promisify(execFile);
const MAX_UPLOAD_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB

async function probeDurationIfAvailable(filePath: string): Promise<number | null> {
  try {
    const { stdout } = await execFileAsync('ffprobe', [
      '-v',
      'error',
      '-show_entries',
      'format=duration',
      '-of',
      'default=noprint_wrappers=1:nokey=1',
      filePath,
    ]);
    const val = Number(stdout.trim());
    return Number.isFinite(val) ? val : null;
  } catch {
    return null;
  }
}

export async function POST(request: Request) {
  let tempPath = '';
  try {
    const authUser = await getAuthenticatedUserProfile().catch(() => null);
    if (!authUser) {
      return NextResponse.json(
        { detail: 'Please sign in to start generating Shorts.' },
        { status: 401 }
      );
    }
    const cfg = getEnvConfig();
    const missing = getMissingEnvVars(cfg);
    if (missing.length > 0) {
      return NextResponse.json(
        { detail: `Server missing required AWS configuration: ${missing.join(', ')}` },
        { status: 503 }
      );
    }

    if (getTmpFreeBytes() < MIN_FREE_BYTES) {
      return NextResponse.json(
        { detail: 'SYSTEM_BUSY: Temporary disk limit reached.' },
        { status: 429 }
      );
    }

    const formData = await request.formData();
    const uploaded = formData.get('file');
    if (!(uploaded instanceof File)) {
      return NextResponse.json({ detail: 'Please attach an .mp4 or .mov file.' }, { status: 400 });
    }

    const requestedShorts = normalizeRequestedShorts(formData.get('requested_shorts'));

    const ext = path.extname(uploaded.name || '').toLowerCase();
    if (ext !== '.mp4' && ext !== '.mov') {
      return NextResponse.json(
        { detail: 'Unsupported video format. Please upload an .mp4 or .mov file.' },
        { status: 400 }
      );
    }

    if (uploaded.size > MAX_UPLOAD_BYTES) {
      return NextResponse.json({ detail: 'Upload exceeds 2 GB maximum size limit.' }, { status: 413 });
    }

    const ecs = makeEcsClient(cfg);
    try {
      await enforceAllGuards(ecs, cfg);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'System safety guard halted upload.';
      const status = msg.includes('SYSTEM_PAUSED') || msg.includes('SYSTEM_BUSY') ? 429 : 503;
      return NextResponse.json({ detail: msg }, { status });
    }

    const jobId = crypto.randomUUID();
    const jobToken = crypto.randomBytes(24).toString('hex');
    tempPath = `/tmp/clipthat_upload_${jobId}${ext}`;

    const fileBuf = Buffer.from(await uploaded.arrayBuffer());
    await fs.promises.writeFile(tempPath, fileBuf);

    const probedDuration = await probeDurationIfAvailable(tempPath);
    if (probedDuration !== null && probedDuration > MAX_VIDEO_DURATION_SEC) {
      return NextResponse.json(
        { detail: 'Please upload a video 30 minutes or shorter.' },
        { status: 400 }
      );
    }

    const costPlan = estimateJobCost({
      requestedShorts,
      inputMode: 'upload',
      durationSec: probedDuration,
      cfg,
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

    incrementMonthlyCount(cfg.maxMonthlyJobs);

    const { taskArn } = await launchFargateTask({
      cfg,
      ecs,
      jobId,
      jobToken,
      inputMode: 'upload',
      requestedShorts,
    });

    const now = Date.now();
    const retentionSeconds = getPostReadyRetentionSeconds();
    liveJobs.set(jobId, {
      jobId,
      userId: authUser.id,
      jobToken,
      taskArn,
      publicIp: null,
      inputMode: 'upload',
      requestedShorts,
      costEstimateUsd: costPlan.estimatedUsd,
      costCeilingUsd: costPlan.ceilingUsd,
      startedAtMs: now,
      lastHeartbeatMs: now,
      retentionSeconds,
      stage: 'ecs_provisioning',
      wiped: false,
      costLogged: false,
      cookiesSynced: true,
    });

    const publicIp = await waitForWorkerReady(cfg, ecs, taskArn, jobToken);
    const session = liveJobs.get(jobId);
    if (session) {
      session.publicIp = publicIp;
      session.stage = 'uploading_to_worker';
    }

    const nodeStream = fs.createReadStream(tempPath);
    const webStream = Readable.toWeb(nodeStream) as ReadableStream<Uint8Array>;
    const uploadRes = await fetch(`http://${publicIp}:8080/internal/upload`, {
      method: 'POST',
      headers: {
        'X-Job-Token': jobToken,
        'Content-Type': 'application/octet-stream',
        'Content-Length': String(fileBuf.byteLength),
      },
      body: webStream,
      duplex: 'half',
    } as RequestInit & { duplex: 'half' });

    if (!uploadRes.ok) {
      const errText = await uploadRes.text();
      return NextResponse.json(
        { detail: `Fargate upload rejected: ${errText.slice(0, 240)}` },
        { status: uploadRes.status }
      );
    }

    return NextResponse.json({
      job_id: jobId,
      stage: 'uploaded',
      requested_shorts: requestedShorts,
      cost_estimate_usd: costPlan.estimatedUsd,
      cost_ceiling_usd: costPlan.ceilingUsd,
      message: 'Uploaded cleanly to ephemeral Fargate disk. Extracting speech and hooks...',
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unexpected server error during video upload.';
    return NextResponse.json({ detail: msg }, { status: 500 });
  } finally {
    if (tempPath && fs.existsSync(tempPath)) {
      try {
        await fs.promises.unlink(tempPath);
      } catch {
        // Ignore cleanup errors
      }
    }
  }
}
