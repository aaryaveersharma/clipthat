import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import {
  enforceAllGuards,
  getEnvConfig,
  getMissingEnvVars,
  incrementMonthlyCount,
  launchFargateTask,
  liveJobs,
  makeEcsClient,
  validateYoutubeUrl,
} from '@/src/lib/clipforge-aws';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

export async function POST(request: Request) {
  try {
    let body: { url?: string } = {};
    try {
      body = (await request.json()) as { url?: string };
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

    const cfg = getEnvConfig();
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
      incrementMonthlyCount(cfg.maxMonthlyJobs);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'System safety guard halted job.';
      const status = msg.includes('SYSTEM_PAUSED') || msg.includes('SYSTEM_BUSY') ? 429 : 503;
      return NextResponse.json({ detail: msg }, { status });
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
    });

    liveJobs.set(jobId, {
      jobId,
      jobToken,
      taskArn,
      publicIp: null,
      inputMode: 'youtube',
      stage: 'ecs_provisioning',
      wiped: false,
      costLogged: false,
      cookiesSynced: !needsCookieStream,
    });

    return NextResponse.json({
      job_id: jobId,
      stage: 'ecs_provisioning',
      message: 'Launched ephemeral ARM64 AWS Fargate container. Downloading YouTube stream...',
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unexpected server error starting YouTube job.';
    return NextResponse.json({ detail: msg }, { status: 500 });
  }
}
