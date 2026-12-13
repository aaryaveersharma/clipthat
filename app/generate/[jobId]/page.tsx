'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Captions,
  Check,
  Clock,
  Download,
  FileArchive,
  Film,
  Focus,
  Loader2,
  PackageCheck,
  Scissors,
  Sparkles,
  Trash2,
  Volume2,
  XCircle,
} from 'lucide-react';
import {
  formatTokenCount,
  GENERATION_STAGE_ORDER,
  mapPipelineStageToStepIndex,
  shortsToMillitokens,
} from '@/src/shared/clipthat-config';
import { useAuth } from '@/src/components/AuthProvider';
import { WorkspaceHeader } from '@/src/components/WorkspaceHeader';
import type { LiveJobStatus } from '@/src/shared/types';

function renderStageIcon(id: string) {
  switch (id) {
    case 'initializing':
      return <Sparkles className="w-4 h-4" />;
    case 'downloading_video':
      return <Download className="w-4 h-4" />;
    case 'extracting_audio':
      return <Volume2 className="w-4 h-4" />;
    case 'selecting_hooks':
      return <Scissors className="w-4 h-4" />;
    case 'transcribing':
      return <Captions className="w-4 h-4" />;
    case 'rendering_shorts':
      return <Focus className="w-4 h-4" />;
    case 'preparing_downloads':
      return <PackageCheck className="w-4 h-4" />;
    case 'ready':
      return <Film className="w-4 h-4" />;
    default:
      return <Sparkles className="w-4 h-4" />;
  }
}

export default function GenerateJobPage() {
  const params = useParams<{ jobId: string }>();
  const jobId = params?.jobId || '';
  const router = useRouter();
  const { user, loading, refreshUser } = useAuth();

  const [job, setJob] = useState<LiveJobStatus | null>(null);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const refreshedTerminalRef = useRef<string | null>(null);

  useEffect(() => {
    if (!loading && !user) {
      router.replace(`/auth?next=/generate/${encodeURIComponent(jobId)}`);
    }
  }, [loading, user, router, jobId]);

  const pollStatus = useCallback(async () => {
    if (!jobId) return;
    try {
      const res = await fetch(`/api/jobs/${encodeURIComponent(jobId)}`, {
        cache: 'no-store',
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { detail?: string };
        setFetchError(body.detail || 'Could not load job status.');
        return;
      }
      const data = (await res.json()) as LiveJobStatus;
      setJob(data);
      setFetchError(null);

      const terminalKey =
        data.wiped || data.expired
          ? 'wiped'
          : data.stage === 'ready' || data.stage === 'failed' || data.stage === 'cancelled'
            ? data.stage
            : null;
      if (terminalKey && refreshedTerminalRef.current !== terminalKey) {
        refreshedTerminalRef.current = terminalKey;
        void refreshUser();
      }
    } catch {
      setFetchError('Connection interrupted while checking generation progress.');
    }
  }, [jobId, refreshUser]);

  // Fast status polling while running, lighter refresh once ready until retention expires
  useEffect(() => {
    if (!user || !jobId) return;
    void pollStatus();

    const isDone =
      job?.wiped ||
      job?.expired ||
      job?.stage === 'wiped' ||
      job?.stage === 'failed' ||
      job?.stage === 'cancelled';
    if (isDone) return;

    const intervalMs = job?.stage === 'ready' ? 5000 : 1200;
    const id = window.setInterval(() => {
      void pollStatus();
    }, intervalMs);

    return () => window.clearInterval(id);
  }, [user, jobId, job?.stage, job?.wiped, job?.expired, pollStatus]);

  // 1-second local countdown tick once ready
  useEffect(() => {
    if (job?.stage !== 'ready' || job.wiped || job.expired) return;
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [job?.stage, job?.wiped, job?.expired]);

  const remainingSec = useMemo(() => {
    if (!job) return 0;
    if (job.wiped || job.expired || job.stage === 'wiped') return 0;
    if (typeof job.expires_at_ms === 'number') {
      return Math.max(0, Math.ceil((job.expires_at_ms - nowMs) / 1000));
    }
    if (typeof job.self_destruct_remaining_sec === 'number') {
      return Math.max(0, job.self_destruct_remaining_sec);
    }
    return job.retention_seconds || 300;
  }, [job, nowMs]);

  const isExpired =
    Boolean(job?.wiped) ||
    Boolean(job?.expired) ||
    job?.stage === 'wiped' ||
    (job?.stage === 'ready' && remainingSec <= 0);

  // Trigger a final status sync the moment local countdown reaches 0 so server wipes immediately
  const triggeredExpiryPollRef = useRef(false);
  useEffect(() => {
    if (
      job?.stage === 'ready' &&
      !job.wiped &&
      !job.expired &&
      remainingSec === 0 &&
      !triggeredExpiryPollRef.current
    ) {
      triggeredExpiryPollRef.current = true;
      void pollStatus();
    }
  }, [job?.stage, job?.wiped, job?.expired, remainingSec, pollStatus]);

  const handleCancel = async () => {
    if (!jobId || cancelling) return;
    setCancelling(true);
    try {
      await fetch(`/api/jobs/${encodeURIComponent(jobId)}/cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: 'Cancelled by creator from progress view' }),
      });
      await pollStatus();
      await refreshUser();
    } finally {
      setCancelling(false);
    }
  };

  if (loading || !user) {
    return (
      <div className="min-h-screen bg-black text-white flex items-center justify-center">
        <Loader2 className="w-5 h-5 animate-spin text-neutral-400" />
      </div>
    );
  }

  const stage = job?.stage || 'initializing';
  const activeStepIndex = mapPipelineStageToStepIndex(stage);
  const isReadyActive = stage === 'ready' && !isExpired;
  const isFailed = stage === 'failed';
  const isCancelled = stage === 'cancelled';

  const countdownMin = Math.floor(remainingSec / 60);
  const countdownSec = String(remainingSec % 60).padStart(2, '0');
  const requestedCount = job?.requested_shorts || 5;
  const generatedCount = job?.generated_shorts ?? job?.clips?.length ?? 0;

  return (
    <div className="min-h-screen bg-black text-white">
      <WorkspaceHeader tone="dark" />

      <main className="mx-auto max-w-[1040px] px-4 sm:px-6 py-8 sm:py-12 space-y-8">
        {/* Top bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/[0.08] pb-6">
          <div className="space-y-1">
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-1.5 text-xs text-neutral-400 hover:text-white transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to Dashboard
            </Link>
            <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-white">
              {isReadyActive
                ? 'Your Shorts Are Ready'
                : isExpired
                  ? 'Temporary Window Expired'
                  : isFailed
                    ? 'Generation Stopped'
                    : isCancelled
                      ? 'Generation Cancelled'
                      : 'Generating Your Shorts'}
            </h1>
            <p className="text-sm text-neutral-400">
              {job?.message || 'Preparing ephemeral Fargate worker and pipeline stages...'}
            </p>
          </div>

          {!isReadyActive && !isExpired && !isFailed && !isCancelled && (
            <button
              type="button"
              onClick={handleCancel}
              disabled={cancelling}
              className="h-11 rounded-xl border border-white/15 bg-white/[0.04] hover:bg-rose-950/50 hover:border-rose-500/40 text-neutral-200 px-5 inline-flex items-center justify-center gap-2 text-xs font-medium transition-colors cursor-pointer disabled:opacity-50 shrink-0"
            >
              {cancelling ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <XCircle className="w-3.5 h-3.5" />
              )}
              Cancel Generation & Refund
            </button>
          )}
        </div>

        {fetchError && (
          <div className="rounded-2xl border border-rose-500/35 bg-rose-950/30 px-4 py-3 text-sm text-rose-200 flex items-center gap-2.5">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{fetchError}</span>
          </div>
        )}

        {/* Active 5-minute countdown + Downloads view */}
        <AnimatePresence mode="wait">
          {isReadyActive && job ? (
            <motion.section
              key="ready-view"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="space-y-8"
            >
              {/* 5-minute countdown & ZIP download bar */}
              <div className="rounded-2xl border border-amber-400/30 bg-[#121008] p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-5">
                <div className="space-y-1.5">
                  <div className="inline-flex items-center gap-2 text-xs font-medium text-amber-300">
                    <Clock className="w-4 h-4" />
                    <span>5-Minute Temporary Download Window</span>
                  </div>
                  <div className="flex items-baseline gap-3">
                    <span className="font-mono text-3xl sm:text-4xl font-bold tabular-nums text-white">
                      {countdownMin}:{countdownSec}
                    </span>
                    <span className="text-xs text-neutral-400">
                      remaining before temporary files delete automatically
                    </span>
                  </div>
                  <p className="text-xs text-neutral-400 max-w-xl">
                    Download your Shorts now. After 5 minutes, temporary worker storage is wiped and the container shuts down cleanly.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3 shrink-0">
                  <a
                    href={`/api/jobs/${encodeURIComponent(jobId)}/download/zip`}
                    download={`clipthat_shorts_${jobId.slice(0, 8)}.zip`}
                    className="h-12 rounded-xl bg-white text-black px-5 inline-flex items-center justify-center gap-2 text-sm font-semibold hover:bg-neutral-200 transition-colors"
                  >
                    <FileArchive className="w-4 h-4" />
                    Download All Shorts (.zip)
                  </a>
                  <Link
                    href="/dashboard"
                    className="h-12 rounded-xl border border-white/15 bg-white/[0.04] hover:bg-white/[0.1] text-white px-4 inline-flex items-center justify-center gap-2 text-sm font-medium transition-colors"
                  >
                    Create More
                  </Link>
                </div>
              </div>

              {/* Individual 9:16 video previews & MP4 downloads */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                {(job.clips || []).map((clip) => (
                  <div
                    key={clip.index}
                    className="rounded-2xl border border-white/[0.08] bg-[#0B0B0C] overflow-hidden flex flex-col"
                  >
                    <div className="aspect-[9/16] bg-black relative">
                      <video
                        controls
                        playsInline
                        preload="metadata"
                        className="w-full h-full object-cover"
                        src={`/api/jobs/${encodeURIComponent(jobId)}/download/clip/${clip.index}`}
                      />
                    </div>

                    <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-xs text-neutral-400">
                          <span className="font-mono tabular-nums text-neutral-300">
                            Short #{clip.index}
                          </span>
                          <span className="tabular-nums">{clip.duration_sec}s</span>
                        </div>
                        <h3 className="text-sm font-semibold text-white line-clamp-2">
                          {clip.title}
                        </h3>
                        {clip.hook && (
                          <p className="text-xs text-neutral-400 line-clamp-2">{clip.hook}</p>
                        )}
                      </div>

                      <a
                        href={`/api/jobs/${encodeURIComponent(jobId)}/download/clip/${clip.index}`}
                        download={clip.filename || `short_${clip.index}.mp4`}
                        className="h-11 w-full rounded-xl border border-white/15 bg-white/[0.05] hover:bg-white text-white hover:text-black inline-flex items-center justify-center gap-2 text-xs font-semibold transition-colors"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Download MP4
                      </a>
                    </div>
                  </div>
                ))}
              </div>

              {/* Generation Summary */}
              <div className="rounded-2xl border border-white/[0.08] bg-[#0B0B0C] p-5 flex flex-wrap items-center justify-between gap-4 text-xs text-neutral-400">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  <span className="tabular-nums">
                    Generated: <strong className="text-white">{generatedCount}</strong> / {requestedCount} Shorts
                  </span>
                  <span className="text-neutral-700">·</span>
                  <span className="tabular-nums">
                    Tokens billed:{' '}
                    <strong className="text-white">
                      {formatTokenCount(shortsToMillitokens(generatedCount || requestedCount))}
                    </strong>
                  </span>
                  {typeof job.elapsed_sec === 'number' && (
                    <>
                      <span className="text-neutral-700">·</span>
                      <span className="tabular-nums">
                        Processing time: <strong className="text-white">{Math.round(job.elapsed_sec)}s</strong>
                      </span>
                    </>
                  )}
                  {job.subtitle_settings && (
                    <>
                      <span className="text-neutral-700">·</span>
                      <span>
                        {job.subtitle_settings.fontFamily} ·{' '}
                        {job.subtitle_settings.subjectTracking ? 'Subject tracking on' : 'Center crop'}
                      </span>
                    </>
                  )}
                </div>

                <Link
                  href="/generations"
                  className="text-white hover:underline inline-flex items-center gap-1 font-medium"
                >
                  View All Generations
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            </motion.section>
          ) : isExpired && job ? (
            <motion.section
              key="expired-view"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className="rounded-2xl border border-white/[0.08] bg-[#0B0B0C] p-6 sm:p-8 space-y-6"
            >
              <div className="flex items-start gap-4">
                <div className="w-11 h-11 rounded-2xl border border-white/10 bg-white/[0.04] flex items-center justify-center text-neutral-300 shrink-0">
                  <Trash2 className="w-5 h-5" />
                </div>
                <div className="space-y-1.5">
                  <h2 className="font-display text-lg font-semibold text-white">
                    5-Minute Download Window Closed
                  </h2>
                  <p className="text-sm text-neutral-400">
                    Temporary video files for this generation were automatically removed and the worker container has stopped. Your clip metadata stays saved below.
                  </p>
                </div>
              </div>

              {job.clips && job.clips.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {job.clips.map((clip) => (
                    <div
                      key={clip.index}
                      className="rounded-xl border border-white/[0.06] bg-black px-4 py-3 space-y-1"
                    >
                      <div className="flex items-center justify-between text-xs text-neutral-400">
                        <span className="font-mono tabular-nums">Short #{clip.index}</span>
                        <span className="tabular-nums">{clip.duration_sec}s</span>
                      </div>
                      <p className="text-sm font-medium text-neutral-200 line-clamp-1">
                        {clip.title}
                      </p>
                      <p className="text-xs text-neutral-500">Video file expired</p>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <Link
                  href="/dashboard"
                  className="h-11 rounded-xl bg-white text-black px-5 inline-flex items-center gap-2 text-sm font-semibold hover:bg-neutral-200 transition-colors"
                >
                  Generate New Shorts
                  <ArrowRight className="w-4 h-4" />
                </Link>
                <Link
                  href="/generations"
                  className="h-11 rounded-xl border border-white/15 bg-white/[0.04] hover:bg-white/[0.1] text-white px-5 inline-flex items-center gap-2 text-sm font-medium transition-colors"
                >
                  View Your Generations
                </Link>
              </div>
            </motion.section>
          ) : isFailed || isCancelled ? (
            <motion.section
              key="terminal-error-view"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className="rounded-2xl border border-white/[0.08] bg-[#0B0B0C] p-6 sm:p-8 space-y-5"
            >
              <div className="flex items-start gap-4">
                <div
                  className={`w-11 h-11 rounded-2xl border flex items-center justify-center shrink-0 ${
                    isFailed
                      ? 'border-rose-500/30 bg-rose-950/30 text-rose-300'
                      : 'border-white/15 bg-white/[0.05] text-neutral-200'
                  }`}
                >
                  <XCircle className="w-5 h-5" />
                </div>
                <div className="space-y-1.5">
                  <h2 className="font-display text-lg font-semibold text-white">
                    {isCancelled ? 'Generation Cancelled' : 'Generation Could Not Complete'}
                  </h2>
                  <p className="text-sm text-neutral-300">
                    {job?.error || job?.message || 'Worker exited before finishing your Shorts.'}
                  </p>
                  <p className="text-xs text-emerald-400">
                    Any unused tokens for unrendered Shorts have been automatically returned to your balance.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <Link
                  href="/dashboard"
                  className="h-11 rounded-xl bg-white text-black px-5 inline-flex items-center gap-2 text-sm font-semibold hover:bg-neutral-200 transition-colors"
                >
                  Return to Dashboard
                  <ArrowRight className="w-4 h-4" />
                </Link>
                <Link
                  href="/generations"
                  className="h-11 rounded-xl border border-white/15 bg-white/[0.04] hover:bg-white/[0.1] text-white px-5 inline-flex items-center gap-2 text-sm font-medium transition-colors"
                >
                  View History
                </Link>
              </div>
            </motion.section>
          ) : (
            <motion.section
              key="progress-stepper"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start"
            >
              {/* Connected Vertical Stepper */}
              <div className="lg:col-span-8 rounded-2xl border border-white/[0.08] bg-[#0B0B0C] p-6 sm:p-8">
                <div className="flex items-center justify-between mb-6 pb-4 border-b border-white/[0.07]">
                  <div>
                    <h2 className="font-display text-base font-semibold text-white">
                      Pipeline Progress
                    </h2>
                    <p className="text-xs text-neutral-400 mt-0.5 tabular-nums">
                      Step {Math.min(activeStepIndex + 1, GENERATION_STAGE_ORDER.length)} of{' '}
                      {GENERATION_STAGE_ORDER.length}
                    </p>
                  </div>
                  {typeof job?.elapsed_sec === 'number' && (
                    <span className="font-mono text-xs tabular-nums text-neutral-400">
                      {Math.round(job.elapsed_sec)}s elapsed
                    </span>
                  )}
                </div>

                <ol className="relative space-y-0">
                  {GENERATION_STAGE_ORDER.map((step, index) => {
                    const isCompleted = index < activeStepIndex;
                    const isActive = index === activeStepIndex;
                    const isLast = index === GENERATION_STAGE_ORDER.length - 1;

                    return (
                      <li key={step.id} className="relative flex gap-4 pb-6 last:pb-0">
                        {/* Vertical connecting track */}
                        {!isLast && (
                          <div
                            aria-hidden="true"
                            className="absolute left-5 top-10 bottom-0 w-px bg-white/[0.09] overflow-hidden"
                          >
                            <motion.div
                              initial={false}
                              animate={{
                                height: isCompleted ? '100%' : isActive ? '55%' : '0%',
                              }}
                              transition={{ duration: 0.45, ease: 'easeOut' }}
                              className={`w-full ${
                                isCompleted ? 'bg-emerald-400' : 'bg-amber-300'
                              }`}
                            />
                          </div>
                        )}

                        {/* Step Icon Circle */}
                        <div
                          className={`relative z-10 w-10 h-10 rounded-full flex items-center justify-center shrink-0 border transition-colors ${
                            isCompleted
                              ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-300'
                              : isActive
                                ? 'border-amber-300/60 bg-amber-400/15 text-amber-200'
                                : 'border-white/10 bg-black text-neutral-600'
                          }`}
                        >
                          {isCompleted ? (
                            <Check className="w-4 h-4" />
                          ) : isActive ? (
                            <span className="animate-pulse">{renderStageIcon(step.id)}</span>
                          ) : (
                            renderStageIcon(step.id)
                          )}
                        </div>

                        {/* Label & Stage Detail */}
                        <div className="pt-1 min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <p
                              className={`text-sm font-semibold ${
                                isCompleted
                                  ? 'text-neutral-200'
                                  : isActive
                                    ? 'text-white'
                                    : 'text-neutral-500'
                              }`}
                            >
                              {step.title}
                            </p>
                            {isActive && (
                              <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-300 shrink-0" />
                            )}
                          </div>
                          <p
                            className={`text-xs mt-0.5 leading-relaxed ${
                              isActive ? 'text-neutral-300' : 'text-neutral-500'
                            }`}
                          >
                            {isActive && job?.message ? job.message : step.description}
                          </p>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </div>

              {/* Side Job Context Summary */}
              <aside className="lg:col-span-4 rounded-2xl border border-white/[0.08] bg-[#0B0B0C] p-5 space-y-4">
                <h3 className="font-display text-sm font-semibold text-white">
                  Generation Summary
                </h3>

                <dl className="space-y-3 text-xs">
                  <div className="flex items-center justify-between">
                    <dt className="text-neutral-400">Requested Shorts</dt>
                    <dd className="font-mono tabular-nums text-white font-semibold">
                      {requestedCount}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between">
                    <dt className="text-neutral-400">Token Allocation</dt>
                    <dd className="font-mono tabular-nums text-white font-semibold">
                      {formatTokenCount(shortsToMillitokens(requestedCount))} tokens
                    </dd>
                  </div>
                  {job?.subtitle_settings && (
                    <>
                      <div className="flex items-center justify-between">
                        <dt className="text-neutral-400">Subtitle Font</dt>
                        <dd className="text-neutral-200">{job.subtitle_settings.fontFamily}</dd>
                      </div>
                      <div className="flex items-center justify-between">
                        <dt className="text-neutral-400">Subtitle Color</dt>
                        <dd className="inline-flex items-center gap-1.5 font-mono text-neutral-200">
                          <span
                            className="w-2.5 h-2.5 rounded-full border border-white/25"
                            style={{ backgroundColor: job.subtitle_settings.textColor }}
                          />
                          {job.subtitle_settings.textColor}
                        </dd>
                      </div>
                      <div className="flex items-center justify-between">
                        <dt className="text-neutral-400">Subject Tracking</dt>
                        <dd className="text-neutral-200">
                          {job.subtitle_settings.subjectTracking ? 'Enabled' : 'Center crop'}
                        </dd>
                      </div>
                    </>
                  )}
                  <div className="flex items-center justify-between">
                    <dt className="text-neutral-400">Download Retention</dt>
                    <dd className="text-neutral-200 tabular-nums">5 minutes once ready</dd>
                  </div>
                </dl>

                <div className="border-t border-white/[0.07] pt-3 text-xs text-neutral-400 leading-relaxed">
                  If the worker stops or cancels before completion, tokens are refunded automatically.
                </div>
              </aside>
            </motion.section>
          )}
        </AnimatePresence>
      </main>
    </div>
  );
}
