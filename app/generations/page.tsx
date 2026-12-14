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
import { WorkspaceShell } from '@/src/components/WorkspaceShell';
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
      accentClass: 'text-amber-700',
      isDownloadWindowActive: false,
    };
  }
  if (gen.status === 'completed') {
    if (expMs && expMs > now) {
      return {
        label: 'Ready to download',
        accentClass: 'text-emerald-700',
        isDownloadWindowActive: true,
      };
    }
    return {
      label: 'Expired · Temporary files removed',
      accentClass: 'text-[#141A12]/55',
      isDownloadWindowActive: false,
    };
  }
  if (gen.status === 'expired') {
    return {
      label: 'Expired · Temporary files removed',
      accentClass: 'text-[#141A12]/55',
      isDownloadWindowActive: false,
    };
  }
  if (gen.status === 'cancelled') {
    return {
      label: 'Cancelled · Tokens refunded',
      accentClass: 'text-[#141A12]/75',
      isDownloadWindowActive: false,
    };
  }
  return {
    label: 'Failed · Tokens refunded',
    accentClass: 'text-red-600',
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
            throw new Error('Could not load generation metadata.');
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
      <WorkspaceShell>
        <div className="flex-1 flex items-center justify-center py-24">
          <Loader2 className="w-5 h-5 animate-spin text-white" />
        </div>
      </WorkspaceShell>
    );
  }

  return (
    <WorkspaceShell>
      <main className="mx-auto w-full max-w-[960px] px-4 sm:px-6 py-10 sm:py-14 space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 text-white">
          <div>
            <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-[-0.025em]">
              Generation Records
            </h1>
            <p className="mt-1.5 text-sm text-white/88">
              Saved job metadata and token usage records across your ClipThat sessions.
            </p>
          </div>

          <Link href="/dashboard" className="btn-clipthat-black text-sm shrink-0">
            <Sparkles className="w-4 h-4" />
            <span>New Generation</span>
          </Link>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="rounded-[22px] border border-black/[0.08] bg-white px-5 py-4 shadow-sm">
            <div className="text-xs text-[#141A12]/60">Total Runs</div>
            <div className="mt-1 font-display text-2xl font-semibold tabular-nums text-[#141A12]">
              {stats.count}
            </div>
          </div>
          <div className="rounded-[22px] border border-black/[0.08] bg-white px-5 py-4 shadow-sm">
            <div className="text-xs text-[#141A12]/60">Shorts Rendered</div>
            <div className="mt-1 font-display text-2xl font-semibold tabular-nums text-[#141A12]">
              {stats.totalShorts}
            </div>
          </div>
          <div className="rounded-[22px] border border-black/[0.08] bg-white px-5 py-4 shadow-sm">
            <div className="text-xs text-[#141A12]/60">Net Tokens Used</div>
            <div className="mt-1 font-display text-2xl font-semibold tabular-nums text-[#141A12]">
              {formatTokenCount(stats.netMillitokens)}
            </div>
          </div>
        </div>

        {error && (
          <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        )}

        {fetching ? (
          <div className="rounded-[24px] border border-black/[0.08] bg-white p-12 flex items-center justify-center gap-3 text-sm text-[#141A12]/65">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Loading generation records...</span>
          </div>
        ) : generations.length === 0 ? (
          <div className="rounded-[24px] border border-black/[0.08] bg-white p-10 text-center space-y-4 shadow-sm">
            <div className="mx-auto w-12 h-12 rounded-2xl border border-black/10 bg-[#F7F9FC] flex items-center justify-center text-[#2B74E4]">
              <Film className="w-5 h-5" />
            </div>
            <div className="space-y-1.5 max-w-md mx-auto">
              <h2 className="font-display text-lg font-semibold text-[#141A12]">
                No generations yet
              </h2>
              <p className="text-sm text-[#141A12]/65">
                Paste a YouTube link in your dashboard to turn long-form videos into captioned vertical Shorts.
              </p>
            </div>
            <Link href="/dashboard" className="btn-clipthat-black text-sm">
              <span>Go to Dashboard</span>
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
                  className="rounded-[24px] border border-black/[0.08] bg-white p-5 sm:p-6 shadow-sm space-y-4"
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className={`font-semibold ${display.accentClass}`}>
                          {display.label}
                        </span>
                        <span className="text-[#141A12]/30">·</span>
                        <span className="text-[#141A12]/60 tabular-nums">
                          {formatTimestamp(gen.createdAt)}
                        </span>
                        {display.isDownloadWindowActive && remainingSec > 0 && (
                          <>
                            <span className="text-[#141A12]/30">·</span>
                            <span className="text-amber-700 font-mono tabular-nums inline-flex items-center gap-1">
                              <Clock className="w-3 h-3" />
                              {Math.floor(remainingSec / 60)}:
                              {String(remainingSec % 60).padStart(2, '0')} left
                            </span>
                          </>
                        )}
                      </div>

                      <p className="text-sm sm:text-base font-medium text-[#141A12] truncate">
                        {gen.youtubeUrl}
                      </p>
                    </div>

                    <div className="flex items-center gap-2.5 shrink-0">
                      {(gen.status === 'processing' || display.isDownloadWindowActive) && (
                        <Link
                          href={`/generate/${gen.jobId}`}
                          className="btn-clipthat-black text-xs"
                        >
                          {gen.status === 'processing' ? 'View Progress' : 'Open & Download'}
                          <ArrowRight className="w-3.5 h-3.5" />
                        </Link>
                      )}
                      <Link
                        href={`/dashboard?url=${encodeURIComponent(gen.youtubeUrl)}`}
                        className="btn-clipthat-secondary text-xs"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Re-run</span>
                      </Link>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[#141A12]/65 pt-2 border-t border-black/[0.06]">
                    <span className="tabular-nums">
                      Shorts: <strong className="text-[#141A12]">{gen.generatedShorts || 0}</strong> /{' '}
                      {gen.requestedShorts}
                    </span>
                    <span className="text-[#141A12]/25">·</span>
                    <span className="tabular-nums">
                      Net cost: <strong className="text-[#141A12]">{formatTokenCount(netCost)} tokens</strong>
                    </span>
                    {gen.tokensRefundedMillitokens > 0 && (
                      <>
                        <span className="text-[#141A12]/25">·</span>
                        <span className="text-emerald-700 tabular-nums font-medium">
                          Refunded {formatTokenCount(gen.tokensRefundedMillitokens)} tokens
                        </span>
                      </>
                    )}
                    <span className="text-[#141A12]/25">·</span>
                    <span>
                      Font: <strong className="text-[#141A12]">{gen.subtitleSettings.fontFamily}</strong>
                    </span>
                    <span className="text-[#141A12]/25">·</span>
                    <span className="inline-flex items-center gap-1.5">
                      Color:
                      <span
                        className="inline-block w-2.5 h-2.5 rounded-full border border-black/25"
                        style={{ backgroundColor: gen.subtitleSettings.textColor }}
                      />
                      <span className="font-mono text-[#141A12]">
                        {gen.subtitleSettings.textColor}
                      </span>
                    </span>
                  </div>

                  {!display.isDownloadWindowActive &&
                    (gen.status === 'completed' || gen.status === 'expired') && (
                      <div className="flex items-center gap-2 text-xs text-[#141A12]/55 pt-1">
                        <Trash2 className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          Temporary 5-minute video files have been deleted automatically. Ledger &amp; metadata remain saved.
                        </span>
                      </div>
                    )}
                </article>
              );
            })}
          </div>
        )}
      </main>
    </WorkspaceShell>
  );
}
