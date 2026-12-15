'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowRight,
  Download,
  Film,
  FolderArchive,
  Layers,
  Loader2,
  Play,
  RotateCw,
  Sparkles,
  X,
} from 'lucide-react';
import { WorkspaceShell } from '@/src/components/WorkspaceShell';
import { AnimatedDownloadButton } from '@/src/components/DownloadToastProvider';
import { buildUniqueShortFilename, buildUniqueZipFilename } from '@/src/shared/clipthat-config';
import type { UserGenerationItem, GenerationFileItem } from '@/app/api/videos/history/route';

type TimeFilter = 'all' | 'today' | 'week' | 'month';

function isToday(dateString: string): boolean {
  try {
    const d = new Date(dateString);
    const today = new Date();
    return (
      d.getDate() === today.getDate() &&
      d.getMonth() === today.getMonth() &&
      d.getFullYear() === today.getFullYear()
    );
  } catch {
    return false;
  }
}

function isThisWeek(dateString: string): boolean {
  try {
    const d = new Date(dateString);
    const now = new Date();
    const dayOfWeek = now.getDay();
    const startOfWeek = new Date(now);
    startOfWeek.setDate(now.getDate() - dayOfWeek);
    startOfWeek.setHours(0, 0, 0, 0);

    const endOfWeek = new Date(startOfWeek);
    endOfWeek.setDate(startOfWeek.getDate() + 7);

    return d >= startOfWeek && d <= endOfWeek;
  } catch {
    return false;
  }
}

function isThisMonth(dateString: string): boolean {
  try {
    const d = new Date(dateString);
    const now = new Date();
    return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
  } catch {
    return false;
  }
}

function formatDate(dateString: string): string {
  try {
    const d = new Date(dateString);
    return d.toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return dateString;
  }
}

export default function YourVideosPage() {
  const [generations, setGenerations] = useState<UserGenerationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<TimeFilter>('all');
  const [activeModalGen, setActiveModalGen] = useState<UserGenerationItem | null>(null);
  const [activePreviewFile, setActivePreviewFile] = useState<GenerationFileItem | null>(null);

  const fetchHistory = useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setError('');
    }
    try {
      const res = await fetch('/api/videos/history', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) {
        if (!silent) {
          setError(data.error || 'Failed to load video library.');
        }
        return;
      }
      setGenerations(data.generations || []);
    } catch {
      if (!silent) {
        setError('Unable to connect to the video history server.');
      }
    } finally {
      if (!silent) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void fetchHistory(false);
  }, [fetchHistory]);

  const hasProcessingJobs = useMemo(
    () => generations.some((g) => g.status === 'processing'),
    [generations]
  );

  // Silent background refresh whenever at least one job is actively generating
  useEffect(() => {
    if (!hasProcessingJobs) return;
    const id = window.setInterval(() => {
      void fetchHistory(true);
    }, 4000);
    return () => window.clearInterval(id);
  }, [hasProcessingJobs, fetchHistory]);

  // Filtered generations
  const filteredGenerations = useMemo(() => {
    switch (filter) {
      case 'today':
        return generations.filter((g) => isToday(g.createdAt));
      case 'week':
        return generations.filter((g) => isThisWeek(g.createdAt));
      case 'month':
        return generations.filter((g) => isThisMonth(g.createdAt));
      case 'all':
      default:
        return generations;
    }
  }, [generations, filter]);

  // Counts for tabs
  const counts = useMemo(
    () => ({
      all: generations.length,
      today: generations.filter((g) => isToday(g.createdAt)).length,
      week: generations.filter((g) => isThisWeek(g.createdAt)).length,
      month: generations.filter((g) => isThisMonth(g.createdAt)).length,
    }),
    [generations]
  );

  return (
    <WorkspaceShell>
      <main className="flex-1 mx-auto w-full max-w-[1160px] px-4 sm:px-6 py-8 sm:py-12 text-[#141A12]">
        {/* Header — plain clean heading */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-8">
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-[-0.025em] text-white drop-shadow-[0_2px_10px_rgba(12,24,60,0.18)]">
              Your Videos
            </h1>
            <p className="mt-1 text-sm text-white/80 max-w-xl">
              Permanently stored vertical Shorts generated for your account via Azure Blob Storage.
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Link
              href="/dashboard"
              className="btn-clipthat-blue text-xs font-semibold px-4 py-2 inline-flex items-center gap-1.5"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>New Generation</span>
            </Link>
          </div>
        </div>

        {/* Time-Based Filter Tabs (Today, This Week, This Month, All) */}
        <div className="mb-6 flex flex-wrap items-center gap-1.5 p-1 rounded-xl bg-black/[0.08] backdrop-blur-sm max-w-fit">
          <button
            type="button"
            onClick={() => setFilter('all')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
              filter === 'all'
                ? 'bg-white text-[#141A12] shadow-xs'
                : 'text-white/80 hover:text-white'
            }`}
          >
            All ({counts.all})
          </button>
          <button
            type="button"
            onClick={() => setFilter('today')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
              filter === 'today'
                ? 'bg-white text-[#141A12] shadow-xs'
                : 'text-white/80 hover:text-white'
            }`}
          >
            Today ({counts.today})
          </button>
          <button
            type="button"
            onClick={() => setFilter('week')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
              filter === 'week'
                ? 'bg-white text-[#141A12] shadow-xs'
                : 'text-white/80 hover:text-white'
            }`}
          >
            This Week ({counts.week})
          </button>
          <button
            type="button"
            onClick={() => setFilter('month')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
              filter === 'month'
                ? 'bg-white text-[#141A12] shadow-xs'
                : 'text-white/80 hover:text-white'
            }`}
          >
            This Month ({counts.month})
          </button>
        </div>

        {/* Loading state */}
        {loading && (
          <div className="py-20 flex flex-col items-center justify-center text-white/80 space-y-3">
            <Loader2 className="w-8 h-8 animate-spin text-white" />
            <p className="text-sm font-medium">Loading your video library...</p>
          </div>
        )}

        {/* Error state */}
        {error && !loading && (
          <div className="rounded-2xl border border-red-300 bg-red-50 p-6 text-center max-w-lg mx-auto my-8">
            <p className="text-sm text-red-700 font-medium mb-3">{error}</p>
            <button
              type="button"
              onClick={() => void fetchHistory(false)}
              className="btn-clipthat-blue text-xs font-semibold px-4 py-2 inline-flex items-center gap-1.5"
            >
              <RotateCw className="w-3.5 h-3.5" />
              <span>Retry</span>
            </button>
          </div>
        )}

        {/* Empty state */}
        {!loading && !error && filteredGenerations.length === 0 && (
          <div className="rounded-3xl border border-white/30 bg-white/70 backdrop-blur-md p-10 sm:p-14 text-center max-w-xl mx-auto my-10 shadow-sm">
            <div className="h-14 w-14 rounded-2xl bg-[#0D62EB]/10 text-[#0D62EB] flex items-center justify-center mx-auto mb-4">
              <Film className="w-7 h-7" />
            </div>
            <h3 className="font-display text-xl font-semibold text-[#141A12] mb-1.5">
              {filter === 'all'
                ? 'No videos generated yet'
                : `No videos found for ${filter === 'today' ? 'today' : filter === 'week' ? 'this week' : 'this month'}`}
            </h3>
            <p className="text-sm text-[#141A12]/65 max-w-md mx-auto mb-6">
              When you submit a YouTube link or upload a video on the Dashboard, your active and completed vertical
              Shorts will appear here.
            </p>
            <Link href="/dashboard" className="btn-clipthat-blue text-sm font-semibold px-6 py-2.5">
              Go to Dashboard
            </Link>
          </div>
        )}

        {/* Generations Grid */}
        {!loading && !error && filteredGenerations.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {filteredGenerations.map((gen) => {
              const isProcessing = gen.status === 'processing';
              const isFailed = gen.status === 'failed';

              return (
                <div
                  key={gen.id}
                  className="group rounded-2xl border border-white/40 bg-white/90 hover:bg-white backdrop-blur-md p-5 shadow-xs hover:shadow-md transition-all flex flex-col justify-between"
                >
                  <div>
                    <div className="flex items-start justify-between gap-3 mb-2.5">
                      <div
                        className={`h-8 w-8 rounded-lg flex items-center justify-center shrink-0 ${
                          isProcessing
                            ? 'bg-amber-50 text-amber-600'
                            : isFailed
                              ? 'bg-red-50 text-red-600'
                              : 'bg-[#0D62EB]/10 text-[#0D62EB]'
                        }`}
                      >
                        {isProcessing ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : isFailed ? (
                          <AlertCircle className="w-4 h-4" />
                        ) : (
                          <Layers className="w-4 h-4" />
                        )}
                      </div>

                      {isProcessing ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-800">
                          Generating...
                        </span>
                      ) : isFailed ? (
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-red-100 text-red-800">
                          Failed · Refunded
                        </span>
                      ) : (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-100 text-emerald-800">
                          {gen.shortsCount} Shorts
                        </span>
                      )}
                    </div>

                    <h3
                      className="font-display text-base font-semibold text-[#141A12] line-clamp-2 mb-1"
                      title={gen.sourceTitle}
                    >
                      {gen.sourceTitle}
                    </h3>

                    <p className="text-xs text-[#141A12]/55 mb-2">{formatDate(gen.createdAt)}</p>

                    {isProcessing && (
                      <div className="mt-2 mb-3 rounded-lg bg-[#EEF4FF] border border-[#2B74E4]/20 px-3 py-2">
                        <p className="text-xs font-medium text-[#1E3A8A]">
                          Your video is being generated. Please wait.
                        </p>
                      </div>
                    )}

                    {isFailed && (
                      <div className="mt-2 mb-3 rounded-lg bg-red-50 border border-red-200 px-3 py-2">
                        <p className="text-xs text-red-700">
                          {gen.progressMessage || 'Generation could not complete. Unused tokens were refunded.'}
                        </p>
                      </div>
                    )}
                  </div>

                  {isProcessing ? (
                    <div className="pt-4 border-t border-black/[0.06] flex items-center justify-between gap-2">
                      <Link
                        href={`/generate/${encodeURIComponent(gen.id)}`}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0D62EB] hover:bg-[#0b53c7] text-white text-xs font-semibold shadow-xs transition-colors"
                      >
                        <span>View Progress</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </Link>
                      <span className="text-[11px] text-[#141A12]/55 tabular-nums">
                        {gen.requestedShorts || gen.shortsCount} requested
                      </span>
                    </div>
                  ) : isFailed ? (
                    <div className="pt-4 border-t border-black/[0.06] flex items-center justify-end">
                      <Link
                        href="/dashboard"
                        className="text-xs font-semibold text-[#0D62EB] hover:underline inline-flex items-center gap-1"
                      >
                        <span>Try New Video</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </Link>
                    </div>
                  ) : (
                    <div className="pt-4 border-t border-black/[0.06] flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setActiveModalGen(gen);
                          setActivePreviewFile(gen.files[0] || null);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0D62EB] hover:bg-[#0b53c7] text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" />
                        <span>View Shorts</span>
                      </button>

                      {gen.zipDownloadUrl && gen.files.length > 0 && (
                        <AnimatedDownloadButton
                          url={gen.zipDownloadUrl}
                          fallbackProxyUrl={
                            gen.zipProxyUrl ||
                            `/api/videos/${encodeURIComponent(gen.id)}/download?type=zip`
                          }
                          filename={
                            gen.zipFileName ||
                            buildUniqueZipFilename({
                              generationId: gen.id,
                            })
                          }
                          label="Download ZIP"
                          confirmedLabel="Downloading"
                          icon={<FolderArchive className="w-3.5 h-3.5" />}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-black/[0.06] hover:bg-black/[0.1] text-[#141A12] text-xs font-medium"
                        />
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Modal Video Player & Short Selector — Strict Non-Overlapping Vertical Layout */}
        {activeModalGen && (
          <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6">
            <div className="relative w-full max-w-xl rounded-3xl bg-[#101114] text-white border border-white/15 p-5 sm:p-6 shadow-2xl flex flex-col max-h-[92vh]">
              {/* 1. Header */}
              <div className="flex items-start justify-between gap-4 pb-4 border-b border-white/10 shrink-0">
                <div className="min-w-0">
                  <h3 className="font-display text-base sm:text-lg font-semibold truncate text-white">
                    {activeModalGen.sourceTitle}
                  </h3>
                  <p className="text-xs text-white/60 mt-0.5">
                    {formatDate(activeModalGen.createdAt)} · {activeModalGen.shortsCount} Vertical Shorts
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setActiveModalGen(null);
                    setActivePreviewFile(null);
                  }}
                  aria-label="Close Shorts modal"
                  className="h-8 w-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* 2. Scrollable Body: Dedicated Preview above Available Shorts List */}
              <div className="flex-1 min-h-0 overflow-y-auto pr-1">
                {/* Preview Container */}
                <div className="w-full py-4 border-b border-white/10 flex justify-center">
                  <div className="relative aspect-[9/16] h-[235px] sm:h-[295px] rounded-2xl overflow-hidden bg-black border border-white/15 flex items-center justify-center shadow-lg">
                    {activePreviewFile ? (
                      <video
                        key={`${activePreviewFile.id}_${activePreviewFile.blobPath}`}
                        src={activePreviewFile.previewUrl}
                        controls
                        autoPlay
                        playsInline
                        onError={(e) => {
                          const proxy = activePreviewFile.previewProxyUrl;
                          if (proxy && e.currentTarget.dataset.fallbackApplied !== '1') {
                            e.currentTarget.dataset.fallbackApplied = '1';
                            e.currentTarget.src = proxy;
                          }
                        }}
                        className="w-full h-full object-contain"
                      />
                    ) : (
                      <p className="text-xs text-white/50 px-4 text-center">
                        Select a Short below to preview
                      </p>
                    )}
                  </div>
                </div>

                {/* Available Shorts List — cleanly positioned strictly below the video preview */}
                <div className="pt-4 pb-2">
                  <h4 className="text-xs font-semibold text-white/70 uppercase tracking-wider mb-2.5">
                    Available Shorts ({activeModalGen.files.length})
                  </h4>
                  <div className="space-y-2 max-h-[210px] overflow-y-auto pr-1">
                    {activeModalGen.files.map((file, idx) => {
                      const isSelected = activePreviewFile?.id === file.id;
                      const displayIndex = file.clipIndex || idx + 1;
                      return (
                        <div
                          key={`${activeModalGen.id}_${file.id}`}
                          className={`p-3 rounded-xl border transition-all flex items-center justify-between gap-3 ${
                            isSelected
                              ? 'bg-white/15 border-[#0D62EB]'
                              : 'bg-white/5 border-white/10 hover:bg-white/10'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => setActivePreviewFile(file)}
                            className="flex items-center gap-2.5 min-w-0 text-left flex-1 cursor-pointer"
                          >
                            <div
                              className={`h-7 w-7 rounded-lg flex items-center justify-center shrink-0 ${
                                isSelected ? 'bg-[#0D62EB] text-white' : 'bg-white/10 text-white/70'
                              }`}
                            >
                              <Play className="w-3.5 h-3.5 fill-current" />
                            </div>
                            <span className="text-sm font-medium truncate text-white">
                              Short #{displayIndex}
                            </span>
                          </button>

                          <AnimatedDownloadButton
                            url={file.downloadUrl}
                            fallbackProxyUrl={file.proxyDownloadUrl || file.downloadUrl}
                            filename={
                              file.fileName ||
                              buildUniqueShortFilename({
                                generationId: activeModalGen.id,
                                clipIndex: displayIndex,
                              })
                            }
                            iconOnly={true}
                            icon={<Download className="w-3.5 h-3.5" />}
                            className="h-8 w-8 rounded-lg bg-white/10 hover:bg-white/20 text-white flex items-center justify-center shrink-0"
                            title="Download MP4"
                            ariaLabel={`Download Short #${displayIndex}`}
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* 3. Sticky Footer ZIP Action */}
              {activeModalGen.zipDownloadUrl && activeModalGen.files.length > 0 && (
                <div className="pt-4 mt-2 border-t border-white/10 shrink-0">
                  <AnimatedDownloadButton
                    url={activeModalGen.zipDownloadUrl}
                    fallbackProxyUrl={
                      activeModalGen.zipProxyUrl ||
                      `/api/videos/${encodeURIComponent(activeModalGen.id)}/download?type=zip`
                    }
                    filename={
                      activeModalGen.zipFileName ||
                      buildUniqueZipFilename({
                        generationId: activeModalGen.id,
                      })
                    }
                    label="Download All Shorts (ZIP)"
                    confirmedLabel="Downloading ZIP"
                    icon={<FolderArchive className="w-4 h-4" />}
                    className="btn-clipthat-blue w-full inline-flex items-center justify-center gap-2 text-sm py-2.5"
                  />
                </div>
              )}
            </div>
          </div>
        )}
      </main>
    </WorkspaceShell>
  );
}
