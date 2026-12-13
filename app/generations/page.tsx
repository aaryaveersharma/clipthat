'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  Clock,
  Film,
  Loader2,
  RotateCcw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { formatTokenCount } from '@/src/shared/clipthat-config';
import { useAuth } from '@/src/components/AuthProvider';
import { WorkspaceHeader } from '@/src/components/WorkspaceHeader';
import type { GenerationHistoryRecord } from '@/src/shared/types';

function formatTimestamp(iso: string): string {
  try {
    return new Intl.DateTimeFormat('en-IN', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function getDisplayStatus(gen: GenerationHistoryRecord): {
  label: string;
  accentClass: string;
  isDownloadWindowActive: boolean;
} {
  const now = Date.now();
  const expMs = gen.expiresAt ? Date.parse(gen.expiresAt) : null;

  if (gen.status === 'processing') {
    return {
      label: 'In progress',
      accentClass: 'text-amber-300',
      isDownloadWindowActive: false,
    };
  }
  if (gen.status === 'completed') {
    if (expMs && expMs > now) {
      return {
        label: 'Ready to download',
        accentClass: 'text-emerald-400',
        isDownloadWindowActive: true,
      };
    }
    return {
      label: 'Expired · Temporary files removed',
      accentClass: 'text-neutral-400',
      isDownloadWindowActive: false,
    };
  }
  if (gen.status === 'expired') {
    return {
      label: 'Expired · Temporary files removed',
      accentClass: 'text-neutral-400',
      isDownloadWindowActive: false,
    };
  }
  if (gen.status === 'cancelled') {
    return {
      label: 'Cancelled · Tokens refunded',
      accentClass: 'text-neutral-300',
      isDownloadWindowActive: false,
    };
  }
  return {
    label: 'Failed · Tokens refunded',
    accentClass: 'text-rose-400',
    isDownloadWindowActive: false,
  };
}

export default function GenerationsPage() {
  const router = useRouter();
  const { user, loading } = useAuth();
  const [generations, setGenerations] = useState<GenerationHistoryRecord[]>([]);
  const [fetching, setFetching] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!loading && !user) {
      router.replace('/auth?next=/generations');
      return;
    }
    if (user) {
      setFetching(true);
      fetch('/api/generations', { cache: 'no-store' })
        .then(async (res) => {
          if (!res.ok) {
            throw new Error('Could not load generation history.');
          }
          return (await res.json()) as { generations?: GenerationHistoryRecord[] };
        })
        .then((data) => {
          setGenerations(Array.isArray(data.generations) ? data.generations : []);
        })
        .catch((err) => {
          setError(err instanceof Error ? err.message : 'Unable to load generations.');
        })
        .finally(() => setFetching(false));
    }
  }, [loading, user, router]);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 10000);
    return () => window.clearInterval(timer);
  }, []);

  const stats = useMemo(() => {
    let totalShorts = 0;
    let netMillitokens = 0;
    for (const g of generations) {
      totalShorts += g.generatedShorts || 0;
      netMillitokens += Math.max(
        0,
        (g.tokensChargedMillitokens || 0) - (g.tokensRefundedMillitokens || 0)
      );
    }
    return { count: generations.length, totalShorts, netMillitokens };
  }, [generations]);

  if (loading || !user) {
    return (
      <div className="min-h-screen bg-black text-white flex items-center justify-center">
        <Loader2 className="w-5 h-5 animate-spin text-neutral-400" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-black text-white">
      <WorkspaceHeader tone="dark" />

      <main className="mx-auto max-w-[960px] px-4 sm:px-6 py-10 sm:py-14 space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-white/[0.08] pb-6">
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-white">
              Your Generations
            </h1>
            <p className="mt-1.5 text-sm text-neutral-400">
              Every YouTube clipping run, token usage record, and caption configuration is saved here.
            </p>
          </div>

          <Link
            href="/dashboard"
            className="h-11 rounded-xl bg-white text-black px-5 inline-flex items-center justify-center gap-2 text-sm font-semibold hover:bg-neutral-200 transition-colors shrink-0"
          >
            <Sparkles className="w-4 h-4" />
            New Generation
          </Link>
        </div>

        {/* Summary strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="rounded-2xl border border-white/[0.08] bg-[#0B0B0C] px-5 py-4">
            <div className="text-xs text-neutral-400">Total Runs</div>
            <div className="mt-1 font-display text-2xl font-semibold tabular-nums text-white">
              {stats.count}
            </div>
          </div>
          <div className="rounded-2xl border border-white/[0.08] bg-[#0B0B0C] px-5 py-4">
            <div className="text-xs text-neutral-400">Shorts Rendered</div>
            <div className="mt-1 font-display text-2xl font-semibold tabular-nums text-white">
              {stats.totalShorts}
            </div>
          </div>
          <div className="rounded-2xl border border-white/[0.08] bg-[#0B0B0C] px-5 py-4">
            <div className="text-xs text-neutral-400">Net Tokens Used</div>
            <div className="mt-1 font-display text-2xl font-semibold tabular-nums text-white">
              {formatTokenCount(stats.netMillitokens)}
            </div>
          </div>
        </div>

        {error && (
          <div className="rounded-2xl border border-rose-500/30 bg-rose-950/30 px-4 py-3 text-sm text-rose-200">
            {error}
          </div>
        )}

        {fetching ? (
          <div className="rounded-2xl border border-white/[0.08] bg-[#0B0B0C] p-12 flex items-center justify-center gap-3 text-sm text-neutral-400">
            <Loader2 className="w-4 h-4 animate-spin" />
            Loading your generation history...
          </div>
        ) : generations.length === 0 ? (
          <div className="rounded-2xl border border-white/[0.08] bg-[#0B0B0C] p-10 text-center space-y-4">
            <div className="mx-auto w-12 h-12 rounded-2xl border border-white/10 bg-white/[0.04] flex items-center justify-center text-neutral-300">
              <Film className="w-5 h-5" />
            </div>
            <div className="space-y-1.5 max-w-md mx-auto">
              <h2 className="font-display text-lg font-semibold text-white">
                No generations yet
              </h2>
              <p className="text-sm text-neutral-400">
                Paste a YouTube link in your dashboard to turn long-form videos into captioned vertical Shorts.
              </p>
            </div>
            <Link
              href="/dashboard"
              className="h-11 rounded-xl bg-white text-black px-5 inline-flex items-center gap-2 text-sm font-semibold hover:bg-neutral-200 transition-colors"
            >
              Go to Dashboard
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        ) : (
          <div className="space-y-4">
            {generations.map((gen) => {
              const display = getDisplayStatus(gen);
              const expMs = gen.expiresAt ? Date.parse(gen.expiresAt) : null;
              const remainingSec =
                display.isDownloadWindowActive && expMs
                  ? Math.max(0, Math.ceil((expMs - nowMs) / 1000))
                  : 0;
              const netCost = Math.max(
                0,
                (gen.tokensChargedMillitokens || 0) - (gen.tokensRefundedMillitokens || 0)
              );

              return (
                <article
                  key={gen.jobId}
                  className="rounded-2xl border border-white/[0.08] bg-[#0B0B0C] p-5 sm:p-6 space-y-4"
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className={`font-medium ${display.accentClass}`}>
                          {display.label}
                        </span>
                        <span className="text-neutral-600">·</span>
                        <span className="text-neutral-400 tabular-nums">
                          {formatTimestamp(gen.createdAt)}
                        </span>
                        {display.isDownloadWindowActive && remainingSec > 0 && (
                          <>
                            <span className="text-neutral-600">·</span>
                            <span className="text-amber-300 font-mono tabular-nums inline-flex items-center gap-1">
                              <Clock className="w-3 h-3" />
                              {Math.floor(remainingSec / 60)}:
                              {String(remainingSec % 60).padStart(2, '0')} left
                            </span>
                          </>
                        )}
                      </div>

                      <p className="text-sm sm:text-base font-medium text-white truncate">
                        {gen.youtubeUrl}
                      </p>
                    </div>

                    <div className="flex items-center gap-2.5 shrink-0">
                      {(gen.status === 'processing' || display.isDownloadWindowActive) && (
                        <Link
                          href={`/generate/${gen.jobId}`}
                          className="h-10 rounded-xl bg-white text-black px-4 inline-flex items-center gap-2 text-xs font-semibold hover:bg-neutral-200 transition-colors"
                        >
                          {gen.status === 'processing' ? 'View Progress' : 'Open & Download'}
                          <ArrowRight className="w-3.5 h-3.5" />
                        </Link>
                      )}
                      <Link
                        href={`/dashboard?url=${encodeURIComponent(gen.youtubeUrl)}`}
                        className="h-10 rounded-xl border border-white/15 bg-white/[0.03] hover:bg-white/[0.08] text-white px-4 inline-flex items-center gap-2 text-xs font-medium transition-colors"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Re-run
                      </Link>
                    </div>
                  </div>

                  {/* Metadata inline row */}
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-neutral-400 pt-1 border-t border-white/[0.06]">
                    <span className="tabular-nums">
                      Shorts: <strong className="text-neutral-200">{gen.generatedShorts || 0}</strong> /{' '}
                      {gen.requestedShorts}
                    </span>
                    <span className="text-neutral-700">·</span>
                    <span className="tabular-nums">
                      Net cost: <strong className="text-neutral-200">{formatTokenCount(netCost)} tokens</strong>
                    </span>
                    {gen.tokensRefundedMillitokens > 0 && (
                      <>
                        <span className="text-neutral-700">·</span>
                        <span className="text-emerald-400 tabular-nums">
                          Refunded {formatTokenCount(gen.tokensRefundedMillitokens)} tokens
                        </span>
                      </>
                    )}
                    <span className="text-neutral-700">·</span>
                    <span>
                      Font: <strong className="text-neutral-200">{gen.subtitleSettings.fontFamily}</strong>
                    </span>
                    <span className="text-neutral-700">·</span>
                    <span className="inline-flex items-center gap-1.5">
                      Color:
                      <span
                        className="inline-block w-2.5 h-2.5 rounded-full border border-white/25"
                        style={{ backgroundColor: gen.subtitleSettings.textColor }}
                      />
                      <span className="font-mono text-neutral-300">
                        {gen.subtitleSettings.textColor}
                      </span>
                    </span>
                    <span className="text-neutral-700">·</span>
                    <span>
                      {gen.subtitleSettings.subjectTracking ? 'Subject tracking on' : 'Center crop'}
                    </span>
                  </div>

                  {/* Saved clip metadata list */}
                  {gen.clips && gen.clips.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 pt-1">
                      {gen.clips.map((clip) => (
                        <div
                          key={clip.index}
                          className="rounded-xl border border-white/[0.06] bg-black/60 px-3.5 py-2.5 text-xs space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2 text-neutral-400">
                            <span className="font-mono tabular-nums text-neutral-300">
                              Short #{clip.index}
                            </span>
                            <span className="tabular-nums">{clip.duration_sec}s</span>
                          </div>
                          <p className="text-neutral-200 font-medium line-clamp-1">
                            {clip.title}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}

                  {!display.isDownloadWindowActive &&
                    (gen.status === 'completed' || gen.status === 'expired') && (
                      <div className="flex items-center gap-2 text-xs text-neutral-500 pt-1">
                        <Trash2 className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          Temporary 5-minute video files have been deleted automatically. Non-video metadata remains saved.
                        </span>
                      </div>
                    )}
                </article>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}
