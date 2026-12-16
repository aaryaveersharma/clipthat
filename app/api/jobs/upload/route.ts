import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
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
  MIN_FREE_BYTES,
  normalizeRequestedShorts,
  stopFargateTaskSafely,
  waitForWorkerReady,
} from '@/src/lib/clipforge-aws';
import {
  hasVideoContainerSignature,
  validateUploadMetadata,
} from '@/src/lib/server-video-validation';
import {
  assertSameOriginMutation,
  createGenerationRecord,
  deductTokensAtomic,
  getAuthenticatedUserProfile,
  refundTokensForJob,
} from '@/src/lib/supabase-store';
import {
  formatDurationLimitLabel,
  formatTokenCount,
  getPostReadyRetentionSeconds,
  sanitizeSubtitleSettings,
  sanitizeVideoDurationLimitSec,
  shortsToMillitokens,
} from '@/src/shared/clipthat-config';
import type { SubtitleCustomization } from '@/src/shared/types';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const execFileAsync = promisify(execFile);

interface ProbeVideoResult {
  available: boolean;
  hasVideoStream: boolean;
  durationSec: number | null;
}

async function probeVideoIfAvailable(filePath: string): Promise<ProbeVideoResult> {
  try {
    const { stdout } = await execFileAsync('ffprobe', [
      '-v',
      'error',
      '-print_format',
      'json',
      '-show_format',
      '-show_streams',
      '-select_streams',
      'v:0',
      filePath,
    ]);
    const parsed = JSON.parse(stdout || '{}') as {
      format?: { duration?: string | number };
      streams?: Array<{ codec_type?: string }>;
    };
    const streams = Array.isArray(parsed.streams) ? parsed.streams : [];
    const hasVideoStream = streams.some((s) => s.codec_type === 'video') || streams.length > 0;
    const rawDuration = Number(parsed.format?.duration);
    const durationSec = Number.isFinite(rawDuration) && rawDuration > 0 ? rawDuration : null;
    return { available: true, hasVideoStream, durationSec };
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code === 'ENOENT') {
      return { available: false, hasVideoStream: false, durationSec: null };
    }
    // ffprobe ran and failed to parse a non-video / corrupted file
    return { available: true, hasVideoStream: false, durationSec: null };
  }
}

export async function POST(request: Request) {
  if (!assertSameOriginMutation(request)) {
    return NextResponse.json({ detail: 'Invalid request origin.' }, { status: 403 });
  }

  let tempPath = '';
  let deductedJobId: string | null = null;
  let authUserId: string | null = null;
  let launchedTaskArn: string | null = null;

  const cfg = getEnvConfig();

  try {
    const authUser = await getAuthenticatedUserProfile().catch(() => null);
    if (!authUser) {
      return NextResponse.json(
        { detail: 'Please sign in to start generating Shorts.' },
        { status: 401 }
      );
    }
    authUserId = authUser.id;

    const formData = await request.formData();
    const uploaded = formData.get('file');
    if (!(uploaded instanceof File)) {
      return NextResponse.json(
        { detail: 'Please attach a valid video file.' },
        { status: 400 }
      );
    }

    const rawClientDuration = formData.get('client_duration_sec');
    const parsedClientDuration =
      typeof rawClientDuration === 'string' && rawClientDuration.trim()
        ? Number(rawClientDuration.trim())
        : null;

    const userMaxDurationSec = sanitizeVideoDurationLimitSec(authUser.maxVideoDurationSec);

    const metaValidation = validateUploadMetadata({
      fileName: uploaded.name || '',
      mimeType: uploaded.type || '',
      sizeBytes: uploaded.size,
      clientDurationSec: parsedClientDuration,
      maxDurationSec: userMaxDurationSec,
    });
    if (!metaValidation.ok) {
      return NextResponse.json(
        { detail: metaValidation.detail },
        { status: metaValidation.status }
      );
    }

    let rawSubtitleSettings: Partial<SubtitleCustomization> | undefined;
    const rawSubJson = formData.get('subtitle_settings');
    if (typeof rawSubJson === 'string' && rawSubJson.trim()) {
      try {
        rawSubtitleSettings = JSON.parse(rawSubJson) as Partial<SubtitleCustomization>;
      } catch {
        rawSubtitleSettings = undefined;
      }
    }

    const requestedShorts = normalizeRequestedShorts(formData.get('requested_shorts'));
    const subtitleSettings = sanitizeSubtitleSettings(rawSubtitleSettings);
    const requiredMillitokens = shortsToMillitokens(requestedShorts);

    // Check token balance BEFORE writing/probing large files or booting workers
    const availableMilli = authUser.purchasedMillitokens + authUser.promoMillitokens;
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

    const jobId = crypto.randomUUID();
    const jobToken = crypto.randomBytes(24).toString('hex');
    tempPath = `/tmp/clipthat_upload_${jobId}${metaValidation.ext}`;

    if (getTmpFreeBytes() < MIN_FREE_BYTES) {
      return NextResponse.json(
        { detail: 'SYSTEM_BUSY: Temporary disk limit reached.' },
        { status: 429 }
      );
    }

    const fileBuf = Buffer.from(await uploaded.arrayBuffer());
    if (!hasVideoContainerSignature(fileBuf.subarray(0, 256))) {
      return NextResponse.json(
        { detail: 'Invalid or corrupted video file. Only real video containers are accepted.' },
        { status: 400 }
      );
    }

    await fs.promises.writeFile(tempPath, fileBuf);

    const probe = await probeVideoIfAvailable(tempPath);
    if (probe.available) {
      if (!probe.hasVideoStream || probe.durationSec === null || probe.durationSec <= 0) {
        return NextResponse.json(
          { detail: 'Uploaded file does not contain a valid readable video stream.' },
          { status: 400 }
        );
      }
      if (probe.durationSec > userMaxDurationSec) {
        return NextResponse.json(
          {
            detail: `Please upload a video ${formatDurationLimitLabel(userMaxDurationSec)} or shorter.`,
          },
          { status: 400 }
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

    const ecs = makeEcsClient(cfg);
    try {
      await enforceAllGuards(ecs, cfg);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'System safety guard halted upload.';
      const status = msg.includes('SYSTEM_PAUSED') || msg.includes('SYSTEM_BUSY') ? 429 : 503;
      return NextResponse.json({ detail: msg }, { status });
    }

    const costPlan = estimateJobCost({
      requestedShorts,
      inputMode: 'upload',
      durationSec: probe.durationSec ?? parsedClientDuration,
      maxVideoDurationSec: userMaxDurationSec,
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

    // Atomically deduct tokens before launching Fargate task
    const deductRes = await deductTokensAtomic({
      userId: authUser.id,
      jobId,
      costMillitokens: requiredMillitokens,
      note: `Generate ${requestedShorts} Short${requestedShorts === 1 ? '' : 's'} from uploaded video (${formatTokenCount(requiredMillitokens)} tokens)`,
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
    deductedJobId = jobId;

    incrementMonthlyCount(cfg.maxMonthlyJobs);

    const { taskArn } = await launchFargateTask({
      cfg,
      ecs,
      jobId,
      jobToken,
      inputMode: 'upload',
      requestedShorts,
      maxVideoDurationSec: userMaxDurationSec,
      subtitleSettings,
    });
    launchedTaskArn = taskArn;

    const now = Date.now();
    const retentionSeconds = getPostReadyRetentionSeconds();
    liveJobs.set(jobId, {
      jobId,
      userId: authUser.id,
      jobToken,
      taskArn,
      publicIp: null,
      inputMode: 'upload',
      maxVideoDurationSec: userMaxDurationSec,
      uploadFilename: uploaded.name || 'Uploaded Video',
      tokensChargedMillitokens: requiredMillitokens,
      requestedShorts,
      subtitleSettings,
      costEstimateUsd: costPlan.estimatedUsd,
      costCeilingUsd: costPlan.ceilingUsd,
      startedAtMs: now,
      lastHeartbeatMs: now,
      readyAtMs: null,
      expiresAtMs: null,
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
      await stopFargateTaskSafely(cfg, ecs, taskArn, 'Worker rejected uploaded video');
      liveJobs.delete(jobId);
      await refundTokensForJob({
        userId: authUser.id,
        jobId,
        ratio: 1.0,
        reason: 'Refunded: worker rejected uploaded video',
      });
      deductedJobId = null;
      return NextResponse.json(
        { detail: `Fargate upload rejected: ${errText.slice(0, 240)}` },
        { status: uploadRes.status }
      );
    }

    const initMsg = `Uploaded ${uploaded.name} to ephemeral Fargate disk. Extracting speech and hooks...`;
    await createGenerationRecord({
      jobId,
      userId: authUser.id,
      youtubeUrl: `Upload: ${uploaded.name || 'device-video.mp4'}`,
      requestedShorts,
      tokensChargedMillitokens: requiredMillitokens,
      subtitleSettings,
      message: initMsg,
    });

    return NextResponse.json({
      job_id: jobId,
      stage: 'uploaded',
      requested_shorts: requestedShorts,
      subtitle_settings: subtitleSettings,
      retention_seconds: retentionSeconds,
      cost_estimate_usd: costPlan.estimatedUsd,
      cost_ceiling_usd: costPlan.ceilingUsd,
      tokens_charged: Number((requiredMillitokens / 1000).toFixed(2)),
      message: initMsg,
    });
  } catch (err) {
    if (deductedJobId && authUserId) {
      if (launchedTaskArn) {
        const ecs = makeEcsClient(cfg);
        await stopFargateTaskSafely(cfg, ecs, launchedTaskArn, 'Upload pipeline failed');
        liveJobs.delete(deductedJobId);
      }
      await refundTokensForJob({
        userId: authUserId,
        jobId: deductedJobId,
        ratio: 1.0,
        reason: 'Refunded: uploaded video processing failed to initialize',
      }).catch(() => {});
    }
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
