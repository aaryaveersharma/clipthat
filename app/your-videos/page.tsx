'use client';

import React, { useEffect, useState, useMemo } from 'react';
import Link from 'next/link';
import {
  Download,
  Film,
  FolderArchive,
  Layers,
  Loader2,
  Play,
  RotateCw,
  Sparkles,
  Video,
  X,
} from 'lucide-react';
import { WorkspaceShell } from '@/src/components/WorkspaceShell';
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

  const fetchHistory = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/videos/history');
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Failed to load video library.');
        return;
      }
      setGenerations(data.generations || []);
    } catch {
      setError('Unable to connect to the video history server.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchHistory();
  }, []);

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
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-8">
          <div>
            <div className="flex items-center gap-2.5">
              <div className="h-9 w-9 rounded-xl bg-white/20 backdrop-blur-sm border border-white/30 text-white flex items-center justify-center shadow-xs">
                <Video className="w-5 h-5 text-white" />
              </div>
              <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-[-0.025em] text-white drop-shadow-[0_2px_10px_rgba(12,24,60,0.18)]">
                Your Videos
              </h1>
            </div>
            <p className="mt-1 text-sm text-white/80 max-w-xl">
              Permanently stored vertical Shorts generated for your account via Azure Blob Storage.
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={fetchHistory}
              disabled={loading}
              className="inline-flex items-center gap-2 rounded-xl bg-white/80 hover:bg-white text-[#141A12] px-3.5 py-2 text-xs font-semibold shadow-xs transition-colors cursor-pointer"
            >
              <RotateCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
            <Link
              href="/dashboard"
              className="btn-clipthat-blue text-xs font-semibold px-4 py-2"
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
            <p className="text-sm font-medium">Loading your video library from Azure...</p>
          </div>
        )}

        {/* Error state */}
        {error && !loading && (
          <div className="rounded-2xl border border-red-300 bg-red-50 p-6 text-center max-w-lg mx-auto my-8">
            <p className="text-sm text-red-700 font-medium mb-3">{error}</p>
            <button
              type="button"
              onClick={fetchHistory}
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
              When you submit a YouTube link or upload a video on the Dashboard, your completed vertical
              Shorts will be saved here permanently.
            </p>
            <Link href="/dashboard" className="btn-clipthat-blue text-sm font-semibold px-6 py-2.5">
              Go to Dashboard
            </Link>
          </div>
        )}

        {/* Generations Grid */}
        {!loading && !error && filteredGenerations.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {filteredGenerations.map((gen) => (
              <div
                key={gen.id}
                className="group rounded-2xl border border-white/40 bg-white/85 hover:bg-white backdrop-blur-md p-5 shadow-xs hover:shadow-md transition-all flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-start justify-between gap-3 mb-2.5">
                    <div className="h-8 w-8 rounded-lg bg-[#0D62EB]/10 text-[#0D62EB] flex items-center justify-center shrink-0">
                      <Layers className="w-4 h-4" />
                    </div>
                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-100 text-emerald-800">
                      {gen.shortsCount} Shorts
                    </span>
                  </div>

                  <h3
                    className="font-display text-base font-semibold text-[#141A12] line-clamp-2 mb-1"
                    title={gen.sourceTitle}
                  >
                    {gen.sourceTitle}
                  </h3>

                  <p className="text-xs text-[#141A12]/55 mb-3">{formatDate(gen.createdAt)}</p>
                </div>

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

                  <a
                    href={gen.zipDownloadUrl || `/api/videos/${gen.id}/download?type=zip`}
                    download={`clipthat_${gen.id}_shorts.zip`}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-black/[0.06] hover:bg-black/[0.1] text-[#141A12] text-xs font-medium transition-colors cursor-pointer"
                  >
                    <FolderArchive className="w-3.5 h-3.5" />
                    <span>Download ZIP</span>
                  </a>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Modal Video Player & Short Selector */}
        {activeModalGen && (
          <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 sm:p-6 overflow-y-auto">
            <div className="relative w-full max-w-3xl rounded-3xl bg-[#101114] text-white border border-white/15 p-6 shadow-2xl flex flex-col max-h-[90vh]">
              {/* Modal Header */}
              <div className="flex items-start justify-between gap-4 pb-4 border-b border-white/10 shrink-0">
                <div className="min-w-0">
                  <h3 className="font-display text-lg font-semibold truncate text-white">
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
                  className="h-8 w-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Modal Body */}
              <div className="flex-1 min-h-0 overflow-y-auto py-5 grid grid-cols-1 md:grid-cols-2 gap-6 items-center">
                {/* Video Player */}
                <div className="relative aspect-[9/16] max-h-[460px] mx-auto rounded-2xl overflow-hidden bg-black border border-white/15 flex items-center justify-center shadow-lg">
                  {activePreviewFile ? (
                    <video
                      key={activePreviewFile.blobPath || activePreviewFile.previewUrl}
                      src={activePreviewFile.previewUrl}
                      controls
                      autoPlay
                      playsInline
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <p className="text-xs text-white/50">Select a Short to preview</p>
                  )}
                </div>

                {/* Shorts List & Actions */}
                <div className="flex flex-col justify-between h-full space-y-4">
                  <div>
                    <h4 className="text-xs font-semibold text-white/70 uppercase tracking-wider mb-2.5">
                      Available Shorts
                    </h4>
                    <div className="space-y-2 max-h-[300px] overflow-y-auto pr-1">
                      {activeModalGen.files.map((file, idx) => {
                        const isSelected = activePreviewFile?.id === file.id;
                        return (
                          <div
                            key={file.id}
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
                                Short #{idx + 1}
                              </span>
                            </button>

                            <a
                              href={file.downloadUrl}
                              download={file.fileName}
                              className="h-8 w-8 rounded-lg bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors shrink-0"
                              title="Download MP4"
                            >
                              <Download className="w-3.5 h-3.5" />
                            </a>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Complete ZIP download */}
                  <div className="pt-3 border-t border-white/10">
                    <a
                      href={
                        activeModalGen.zipDownloadUrl ||
                        `/api/videos/${activeModalGen.id}/download?type=zip`
                      }
                      download={`clipthat_${activeModalGen.id}_shorts.zip`}
                      className="btn-clipthat-blue w-full inline-flex items-center justify-center gap-2 text-sm py-2.5"
                    >
                      <FolderArchive className="w-4 h-4" />
                      <span>Download All Shorts (ZIP)</span>
                    </a>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </main>
    </WorkspaceShell>
  );
}
