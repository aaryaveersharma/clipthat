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
import { WorkspaceShell } from '@/src/components/WorkspaceShell';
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
      <WorkspaceShell>
        <div className="flex-1 flex items-center justify-center py-24">
          <Loader2 className="w-5 h-5 animate-spin text-white" />
        </div>
      </WorkspaceShell>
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
    <WorkspaceShell>
      <main className="mx-auto w-full max-w-[1040px] px-4 sm:px-6 py-8 sm:py-12 space-y-8">
        {/* Top bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-white">
          <div className="space-y-1.5">
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-1.5 text-xs text-white/85 hover:text-white transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to Dashboard</span>
            </Link>
            <h1 className="font-display text-2xl sm:text-4xl font-semibold tracking-tight text-white">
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
            <p className="text-sm text-white/88">
              {job?.message || 'Preparing ephemeral Fargate worker and pipeline stages...'}
            </p>
          </div>

          {!isReadyActive && !isExpired && !isFailed && !isCancelled && (
            <button
              type="button"
              onClick={handleCancel}
              disabled={cancelling}
              className="btn-clipthat-secondary text-xs shrink-0"
            >
              {cancelling ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <XCircle className="w-3.5 h-3.5 text-red-600" />
              )}
              <span>Cancel Generation &amp; Refund</span>
            </button>
          )}
        </div>

        {fetchError && (
          <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 flex items-center gap-2.5">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{fetchError}</span>
          </div>
        )}

        <AnimatePresence mode="wait">
          {isReadyActive && job ? (
            <motion.section
              key="ready-view"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="space-y-7"
            >
              {/* 5-minute countdown & ZIP download bar */}
              <div className="rounded-[24px] border border-amber-200 bg-white p-5 sm:p-7 flex flex-col md:flex-row md:items-center justify-between gap-5 shadow-[0_16px_46px_rgba(16,32,68,0.1)]">
                <div className="space-y-1.5">
                  <div className="inline-flex items-center gap-2 text-xs font-semibold text-amber-700">
                    <Clock className="w-4 h-4" />
                    <span>5-Minute Temporary Download Window</span>
                  </div>
                  <div className="flex items-baseline gap-3">
                    <span className="font-mono text-3xl sm:text-4xl font-bold tabular-nums text-[#141A12]">
                      {countdownMin}:{countdownSec}
                    </span>
                    <span className="text-xs text-[#141A12]/65">
                      remaining before temporary files delete automatically
                    </span>
                  </div>
                  <p className="text-xs text-[#141A12]/68 max-w-xl">
                    Download your Shorts now. After 5 minutes, temporary worker storage is wiped and the container shuts down cleanly.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3 shrink-0">
                  <a
                    href={`/api/jobs/${encodeURIComponent(jobId)}/download/zip`}
                    download={`clipthat_shorts_${jobId.slice(0, 8)}.zip`}
                    className="btn-clipthat-black text-sm"
                  >
                    <FileArchive className="w-4 h-4" />
                    <span>Download All Shorts (.zip)</span>
                  </a>
                  <Link href="/dashboard" className="btn-clipthat-secondary text-sm">
                    Create More
                  </Link>
                </div>
              </div>

              {/* Individual 9:16 video previews & MP4 downloads */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                {(job.clips || []).map((clip) => (
                  <div
                    key={clip.index}
                    className="rounded-[22px] border border-black/[0.08] bg-white overflow-hidden flex flex-col shadow-[0_12px_34px_rgba(16,32,68,0.08)]"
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
                        <div className="flex items-center justify-between text-xs text-[#141A12]/60">
                          <span className="font-mono tabular-nums font-medium text-[#141A12]">
                            Short #{clip.index}
                          </span>
                          <span className="tabular-nums">{clip.duration_sec}s</span>
                        </div>
                        <h3 className="text-sm font-semibold text-[#141A12] line-clamp-2">
                          {clip.title}
                        </h3>
                        {clip.hook && (
                          <p className="text-xs text-[#141A12]/68 line-clamp-2">{clip.hook}</p>
                        )}
                      </div>

                      <a
                        href={`/api/jobs/${encodeURIComponent(jobId)}/download/clip/${clip.index}`}
                        download={clip.filename || `short_${clip.index}.mp4`}
                        className="btn-clipthat-black w-full text-xs"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Download MP4</span>
                      </a>
                    </div>
                  </div>
                ))}
              </div>

              {/* Generation Summary */}
              <div className="rounded-[22px] border border-black/[0.08] bg-white p-5 flex flex-wrap items-center justify-between gap-4 text-xs text-[#141A12]/65">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  <span className="tabular-nums">
                    Generated: <strong className="text-[#141A12]">{generatedCount}</strong> / {requestedCount} Shorts
                  </span>
                  <span>·</span>
                  <span className="tabular-nums">
                    Tokens billed:{' '}
                    <strong className="text-[#141A12]">
                      {formatTokenCount(shortsToMillitokens(generatedCount || requestedCount))}
                    </strong>
                  </span>
                  {typeof job.elapsed_sec === 'number' && (
                    <>
                      <span>·</span>
                      <span className="tabular-nums">
                        Processing time: <strong className="text-[#141A12]">{Math.round(job.elapsed_sec)}s</strong>
                      </span>
                    </>
                  )}
                  {job.subtitle_settings && (
                    <>
                      <span>·</span>
                      <span>{job.subtitle_settings.fontFamily} · Subject tracking on</span>
                    </>
                  )}
                </div>

                <Link
                  href="/settings"
                  className="text-[#2B74E4] hover:underline inline-flex items-center gap-1 font-medium"
                >
                  Check Token Ledger
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            </motion.section>
          ) : isExpired && job ? (
            <motion.section
              key="expired-view"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className="rounded-[24px] border border-black/[0.08] bg-white p-6 sm:p-8 space-y-6 shadow-[0_16px_46px_rgba(16,32,68,0.08)]"
            >
              <div className="flex items-start gap-4">
                <div className="w-11 h-11 rounded-2xl border border-black/10 bg-[#F5F7FA] flex items-center justify-center text-[#141A12] shrink-0">
                  <Trash2 className="w-5 h-5" />
                </div>
                <div className="space-y-1.5">
                  <h2 className="font-display text-lg font-semibold text-[#141A12]">
                    5-Minute Download Window Closed
                  </h2>
                  <p className="text-sm text-[#141A12]/70">
                    Temporary video files for this generation were automatically removed and the worker container has stopped.
                  </p>
                </div>
              </div>

              {job.clips && job.clips.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {job.clips.map((clip) => (
                    <div
                      key={clip.index}
                      className="rounded-xl border border-black/[0.08] bg-[#F7F9FC] px-4 py-3 space-y-1"
                    >
                      <div className="flex items-center justify-between text-xs text-[#141A12]/60">
                        <span className="font-mono tabular-nums">Short #{clip.index}</span>
                        <span className="tabular-nums">{clip.duration_sec}s</span>
                      </div>
                      <p className="text-sm font-medium text-[#141A12] line-clamp-1">
                        {clip.title}
                      </p>
                      <p className="text-xs text-[#141A12]/50">Video file expired</p>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <Link href="/dashboard" className="btn-clipthat-black text-sm">
                  <span>Generate New Shorts</span>
                  <ArrowRight className="w-4 h-4" />
                </Link>
                <Link href="/settings" className="btn-clipthat-secondary text-sm">
                  Check Token Ledger
                </Link>
              </div>
            </motion.section>
          ) : isFailed || isCancelled ? (
            <motion.section
              key="terminal-error-view"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className="rounded-[24px] border border-black/[0.08] bg-white p-6 sm:p-8 space-y-5 shadow-[0_16px_46px_rgba(16,32,68,0.08)]"
            >
              <div className="flex items-start gap-4">
                <div
                  className={`w-11 h-11 rounded-2xl border flex items-center justify-center shrink-0 ${
                    isFailed
                      ? 'border-red-200 bg-red-50 text-red-600'
                      : 'border-black/10 bg-[#F5F7FA] text-[#141A12]'
                  }`}
                >
                  <XCircle className="w-5 h-5" />
                </div>
                <div className="space-y-1.5">
                  <h2 className="font-display text-lg font-semibold text-[#141A12]">
                    {isCancelled ? 'Generation Cancelled' : 'Generation Could Not Complete'}
                  </h2>
                  <p className="text-sm text-[#141A12]/75">
                    {job?.error || job?.message || 'Worker exited before finishing your Shorts.'}
                  </p>
                  <p className="text-xs text-emerald-700 font-medium">
                    Any unused tokens for unrendered Shorts have been automatically returned to your balance.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <Link href="/dashboard" className="btn-clipthat-black text-sm">
                  <span>Return to Dashboard</span>
                  <ArrowRight className="w-4 h-4" />
                </Link>
                <Link href="/settings" className="btn-clipthat-secondary text-sm">
                  Check Token Ledger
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
              <div className="lg:col-span-8 rounded-[24px] border border-black/[0.08] bg-white p-6 sm:p-8 shadow-[0_16px_46px_rgba(16,32,68,0.09)]">
                <div className="flex items-center justify-between mb-6 pb-4 border-b border-black/[0.07]">
                  <div>
                    <h2 className="font-display text-base font-semibold text-[#141A12]">
                      Pipeline Progress
                    </h2>
                    <p className="text-xs text-[#141A12]/60 mt-0.5 tabular-nums">
                      Step {Math.min(activeStepIndex + 1, GENERATION_STAGE_ORDER.length)} of{' '}
                      {GENERATION_STAGE_ORDER.length}
                    </p>
                  </div>
                  {typeof job?.elapsed_sec === 'number' && (
                    <span className="font-mono text-xs tabular-nums text-[#141A12]/60">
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
                        {!isLast && (
                          <div
                            aria-hidden="true"
                            className="absolute left-5 top-10 bottom-0 w-px bg-black/10 overflow-hidden"
                          >
                            <motion.div
                              initial={false}
                              animate={{
                                height: isCompleted ? '100%' : isActive ? '55%' : '0%',
                              }}
                              transition={{ duration: 0.45, ease: 'easeOut' }}
                              className={`w-full ${
                                isCompleted ? 'bg-emerald-600' : 'bg-[#2B74E4]'
                              }`}
                            />
                          </div>
                        )}

                        <div
                          className={`relative z-10 w-10 h-10 rounded-full flex items-center justify-center shrink-0 border transition-colors ${
                            isCompleted
                              ? 'border-emerald-600 bg-emerald-50 text-emerald-700'
                              : isActive
                                ? 'border-[#2B74E4] bg-[#EEF4FF] text-[#2B74E4]'
                                : 'border-black/12 bg-[#F8FAFC] text-[#141A12]/35'
                          }`}
                        >
                          {isCompleted ? <Check className="w-4 h-4" /> : renderStageIcon(step.id)}
                        </div>

                        <div className="pt-1 min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <p
                              className={`text-sm font-semibold ${
                                isCompleted
                                  ? 'text-[#141A12]'
                                  : isActive
                                    ? 'text-[#2B74E4]'
                                    : 'text-[#141A12]/45'
                              }`}
                            >
                              {step.title}
                            </p>
                            {isActive && (
                              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#2B74E4] shrink-0" />
                            )}
                          </div>
                          <p
                            className={`text-xs mt-0.5 leading-relaxed ${
                              isActive ? 'text-[#141A12]/78' : 'text-[#141A12]/50'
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
              <aside className="lg:col-span-4 rounded-[24px] border border-black/[0.08] bg-white p-5 sm:p-6 shadow-[0_14px_40px_rgba(16,32,68,0.07)] space-y-4">
                <h3 className="font-display text-sm font-semibold text-[#141A12]">
                  Generation Summary
                </h3>

                <dl className="space-y-3 text-xs">
                  <div className="flex items-center justify-between">
                    <dt className="text-[#141A12]/60">Requested Shorts</dt>
                    <dd className="font-mono tabular-nums text-[#141A12] font-semibold">
                      {requestedCount}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between">
                    <dt className="text-[#141A12]/60">Token Allocation</dt>
                    <dd className="font-mono tabular-nums text-[#141A12] font-semibold">
                      {formatTokenCount(shortsToMillitokens(requestedCount))} tokens
                    </dd>
                  </div>
                  {job?.subtitle_settings && (
                    <>
                      <div className="flex items-center justify-between">
                        <dt className="text-[#141A12]/60">Subtitle Font</dt>
                        <dd className="text-[#141A12] font-medium">{job.subtitle_settings.fontFamily}</dd>
                      </div>
                      <div className="flex items-center justify-between">
                        <dt className="text-[#141A12]/60">Subtitle Color</dt>
                        <dd className="inline-flex items-center gap-1.5 font-mono text-[#141A12]">
                          <span
                            className="w-2.5 h-2.5 rounded-full border border-black/20"
                            style={{ backgroundColor: job.subtitle_settings.textColor }}
                          />
                          {job.subtitle_settings.textColor}
                        </dd>
                      </div>
                      <div className="flex items-center justify-between">
                        <dt className="text-[#141A12]/60">Subject Tracking</dt>
                        <dd className="text-[#141A12] font-medium">Always Enabled</dd>
                      </div>
                    </>
                  )}
                  <div className="flex items-center justify-between">
                    <dt className="text-[#141A12]/60">Download Retention</dt>
                    <dd className="text-[#141A12] tabular-nums">5 minutes once ready</dd>
                  </div>
                </dl>

                <div className="border-t border-black/[0.07] pt-3 text-xs text-[#141A12]/65 leading-relaxed">
                  If the worker stops or cancels before completion, tokens are refunded automatically.
                </div>
              </aside>
            </motion.section>
          )}
        </AnimatePresence>
      </main>
    </WorkspaceShell>
  );
}
