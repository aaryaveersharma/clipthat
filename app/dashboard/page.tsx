'use client';

import React, { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  Coins,
  Film,
  Link2,
  Loader2,
  Plus,
  X,
  Youtube,
} from 'lucide-react';
import {
  DEFAULT_MAX_VIDEO_DURATION_SEC,
  DEFAULT_SUBTITLE_SETTINGS,
  formatDurationLimitLabel,
  formatTokenCount,
  getSubtitleFontsForPage,
  INR_PER_TEN_TOKENS,
  isAcceptedYoutubeUrl,
  shortsToMillitokens,
  SUBTITLE_COLOR_PRESETS,
  SUBTITLE_OUTLINE_PRESETS,
  VERIFIED_SUBTITLE_FONTS,
} from '@/src/shared/clipthat-config';
import { DashboardSkeleton } from '@/src/components/skeletons/PageSkeletons';
import { SkeletonBase, SkeletonText } from '@/src/components/skeletons/SkeletonPrimitives';
import { formatCurrencyAmount, type CurrencyContext } from '@/src/lib/currency';
import {
  clearPendingUrl,
  readPendingUrl,
  savePendingUrl,
  useAuth,
} from '@/src/components/AuthProvider';
import { ConnectedNumberedSteps } from '@/src/components/ConnectedNumberedSteps';
import { CurvedSplitDivider } from '@/src/components/CurvedSplitDivider';
import { WorkspaceShell } from '@/src/components/WorkspaceShell';
import {
  formatVideoDuration,
  validateSelectedVideoFile,
  type ValidatedClientVideo,
} from '@/src/lib/client-video-validation';
import {
  consumePendingVideoUpload,
  setPendingVideoUpload,
} from '@/src/lib/pending-upload-store';
import type { SubtitleCustomization } from '@/src/shared/types';

interface YoutubePreviewData {
  valid: boolean;
  videoId: string;
  canonicalUrl: string;
  title: string;
  authorName: string;
  thumbnailUrl: string;
}

function isCandidateYoutubeUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    return ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be'].includes(host);
  } catch {
    return false;
  }
}

function DashboardContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, loading, defaultCaptionPage, refreshUser, updatePreferences } = useAuth();

  const [youtubeUrl, setYoutubeUrl] = useState('');
  const [requestedShorts, setRequestedShorts] = useState(5);
  const [subtitleSettings, setSubtitleSettings] = useState<SubtitleCustomization>(
    DEFAULT_SUBTITLE_SETTINGS
  );
  const [fontPage, setFontPage] = useState<1 | 2>(defaultCaptionPage);

  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewData, setPreviewData] = useState<YoutubePreviewData | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [thumbBroken, setThumbBroken] = useState(false);

  const [selectedVideo, setSelectedVideo] = useState<ValidatedClientVideo | null>(null);
  const [validatingVideo, setValidatingVideo] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [currencyCtx, setCurrencyCtx] = useState<CurrencyContext | null>(null);
  const [insufficientModal, setInsufficientModal] = useState<{
    required: number;
    available: number;
  } | null>(null);

  const urlInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const customizationRef = useRef<HTMLDivElement | null>(null);
  const lastAutoScrolledVideoRef = useRef<string | null>(null);
  const hydratedPrefsRef = useRef(false);
  const consumedPendingUploadRef = useRef(false);
  const userSwitchedFontPageRef = useRef(false);
  const isAuthenticated = Boolean(user);
  const shouldAutoScrollCustomization = Boolean(
    user && !user.hasConfiguredPreferences && !user.hasPreviousGeneration
  );
  const shouldAutoScrollCustomizationRef = useRef(false);
  shouldAutoScrollCustomizationRef.current = shouldAutoScrollCustomization;

  // Apply admin-configured default caption page until user manually navigates pages
  useEffect(() => {
    if (!userSwitchedFontPageRef.current) {
      setFontPage(defaultCaptionPage);
    }
  }, [defaultCaptionPage]);

  // Restore preserved URL from query parameter or session storage
  useEffect(() => {
    const queryUrl = searchParams.get('url') || '';
    if (queryUrl.trim()) {
      setYoutubeUrl(queryUrl.trim());
      savePendingUrl(queryUrl.trim());
    } else {
      const saved = readPendingUrl();
      if (saved) setYoutubeUrl(saved);
    }
  }, [searchParams]);

  // Automatically detect visitor country & local currency on arrival
  useEffect(() => {
    let active = true;
    fetch('/api/currency/context', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: (CurrencyContext & { ok?: boolean }) | null) => {
        if (active && data && data.currencyCode) {
          setCurrencyCtx(data);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Redirect anonymous visitors to /auth; hydrate saved preferences once authenticated
  useEffect(() => {
    if (!loading && !user) {
      const candidate = searchParams.get('url') || readPendingUrl();
      const target = candidate
        ? `/auth?next=/dashboard&url=${encodeURIComponent(candidate)}`
        : '/auth?next=/dashboard';
      router.replace(target);
      return;
    }

    if (user && !hydratedPrefsRef.current) {
      hydratedPrefsRef.current = true;
      setRequestedShorts(user.preferences?.defaultShorts || 5);
      if (user.preferences?.subtitleSettings) {
        setSubtitleSettings({
          ...user.preferences.subtitleSettings,
          subjectTracking: true,
        });
      }
    }

    if (user && !consumedPendingUploadRef.current) {
      consumedPendingUploadRef.current = true;
      const pendingUpload = consumePendingVideoUpload();
      if (pendingUpload) {
        setSelectedVideo(pendingUpload);
        setYoutubeUrl('');
        clearPendingUrl();
        if (!user.hasConfiguredPreferences && !user.hasPreviousGeneration) {
          window.requestAnimationFrame(() => {
            customizationRef.current?.scrollIntoView({
              behavior: 'smooth',
              block: 'start',
            });
          });
        }
      }
    }
  }, [loading, user, router, searchParams]);

  // Debounced YouTube preview lookup + intelligent auto-scroll ONLY for first-time users
  useEffect(() => {
    const trimmed = youtubeUrl.trim();
    if (!isAuthenticated || !trimmed) {
      setPreviewData(null);
      setPreviewError(null);
      setPreviewLoading(false);
      if (!trimmed) {
        lastAutoScrolledVideoRef.current = null;
      }
      return;
    }

    if (!isCandidateYoutubeUrl(trimmed)) {
      setPreviewData(null);
      setPreviewError(null);
      setPreviewLoading(false);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setPreviewLoading(true);
      setPreviewError(null);
      setThumbBroken(false);
      try {
        const res = await fetch(
          `/api/youtube/preview?url=${encodeURIComponent(trimmed)}`,
          { signal: controller.signal, cache: 'no-store' }
        );
        const data = (await res.json()) as YoutubePreviewData & { detail?: string };
        if (!res.ok || !data.valid) {
          setPreviewData(null);
          setPreviewError(data.detail || 'Could not validate this YouTube link.');
          return;
        }
        setPreviewData(data);
        setPreviewError(null);

        if (
          shouldAutoScrollCustomizationRef.current &&
          lastAutoScrolledVideoRef.current !== data.videoId
        ) {
          lastAutoScrolledVideoRef.current = data.videoId;
          window.requestAnimationFrame(() => {
            customizationRef.current?.scrollIntoView({
              behavior: 'smooth',
              block: 'start',
            });
          });
        }
      } catch (err) {
        if ((err as { name?: string })?.name !== 'AbortError') {
          setPreviewData(null);
          setPreviewError('Could not load YouTube preview right now.');
        }
      } finally {
        setPreviewLoading(false);
      }
    }, 320);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [youtubeUrl, isAuthenticated]);

  const handleUrlChange = (val: string) => {
    setErrorMsg(null);
    if (val.trim()) {
      setSelectedVideo(null);
      setPendingVideoUpload(null);
    }
    setYoutubeUrl(val);
    if (val.trim()) {
      savePendingUrl(val);
    } else {
      clearPendingUrl();
    }
  };

  const handleClearUrlInput = () => {
    if (isSubmitting || validatingVideo) return;
    handleUrlChange('');
    setPreviewData(null);
    setPreviewError(null);
    setPreviewLoading(false);
    lastAutoScrolledVideoRef.current = null;
    urlInputRef.current?.focus();
  };

  const handlePlusUploadClick = () => {
    if (isSubmitting || validatingVideo) return;
    setErrorMsg(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
      fileInputRef.current.click();
    }
  };

  const userMaxDurationSec = user?.maxVideoDurationSec || DEFAULT_MAX_VIDEO_DURATION_SEC;
  const userMaxDurationLabel = formatDurationLimitLabel(userMaxDurationSec);

  const handleVideoFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    setValidatingVideo(true);
    try {
      const validated = await validateSelectedVideoFile(file, userMaxDurationSec);
      setSelectedVideo(validated);
      setPendingVideoUpload(null);
      setYoutubeUrl('');
      clearPendingUrl();
      setPreviewData(null);
      setPreviewError(null);
      if (shouldAutoScrollCustomizationRef.current) {
        window.requestAnimationFrame(() => {
          customizationRef.current?.scrollIntoView({
            behavior: 'smooth',
            block: 'start',
          });
        });
      }
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Unable to validate the selected video file.';
      setSelectedVideo(null);
      setPendingVideoUpload(null);
      setErrorMsg(msg);
    } finally {
      setValidatingVideo(false);
    }
  };

  const handleClearSelectedVideo = () => {
    if (isSubmitting) return;
    setSelectedVideo(null);
    setPendingVideoUpload(null);
    setUploadProgress(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const updateSub = useCallback(
    (patch: Partial<SubtitleCustomization>) => {
      setSubtitleSettings((prev) => {
        const next: SubtitleCustomization = {
          ...prev,
          ...patch,
          subjectTracking: true,
        };
        void updatePreferences({ subtitleSettings: next });
        return next;
      });
    },
    [updatePreferences]
  );

  const handleShortsSelect = (count: number) => {
    setRequestedShorts(count);
    void updatePreferences({ defaultShorts: count });
  };

  const uploadVideoWithProgress = (
    video: ValidatedClientVideo,
    shortsCount: number,
    subs: SubtitleCustomization
  ): Promise<{
    status: number;
    data: {
      job_id?: string;
      code?: string;
      required_tokens?: number;
      available_tokens?: number;
      detail?: string;
    };
  }> => {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      const formData = new FormData();
      formData.append('file', video.file, video.file.name);
      formData.append('requested_shorts', String(shortsCount));
      formData.append('client_duration_sec', String(video.durationSec));
      formData.append(
        'subtitle_settings',
        JSON.stringify({ ...subs, subjectTracking: true })
      );

      xhr.open('POST', '/api/jobs/upload');
      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable && ev.total > 0) {
          setUploadProgress(Math.min(99, Math.round((ev.loaded / ev.total) * 100)));
        }
      };
      xhr.onload = () => {
        setUploadProgress(100);
        try {
          const parsed = JSON.parse(xhr.responseText || '{}') as {
            job_id?: string;
            code?: string;
            required_tokens?: number;
            available_tokens?: number;
            detail?: string;
          };
          resolve({ status: xhr.status, data: parsed });
        } catch {
          resolve({
            status: xhr.status,
            data: { detail: 'Unexpected server response during video upload.' },
          });
        }
      };
      xhr.onerror = () => reject(new Error('Network error during video upload.'));
      xhr.onabort = () => reject(new Error('Video upload was cancelled.'));
      xhr.send(formData);
    });
  };

  const handleGenerate = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (isSubmitting || validatingVideo || !user) return;
    setErrorMsg(null);

    const trimmed = youtubeUrl.trim();
    if (!selectedVideo && (!trimmed || !isCandidateYoutubeUrl(trimmed))) {
      setErrorMsg('Paste a valid YouTube video URL or upload a video first.');
      return;
    }

    if (selectedVideo && selectedVideo.durationSec > userMaxDurationSec) {
      setErrorMsg(
        `Video duration (${formatVideoDuration(selectedVideo.durationSec)}) exceeds your ${userMaxDurationLabel} maximum limit.`
      );
      return;
    }

    const requiredMilli = shortsToMillitokens(requestedShorts);
    if (user.totalMillitokens < requiredMilli) {
      setInsufficientModal({
        required: Number((requiredMilli / 1000).toFixed(2)),
        available: Number((user.totalMillitokens / 1000).toFixed(2)),
      });
      return;
    }

    setIsSubmitting(true);
    try {
      if (selectedVideo) {
        setUploadProgress(0);
        const { status, data } = await uploadVideoWithProgress(
          selectedVideo,
          requestedShorts,
          subtitleSettings
        );

        if (status === 402 || data.code === 'INSUFFICIENT_TOKENS') {
          setInsufficientModal({
            required: data.required_tokens ?? Number((requiredMilli / 1000).toFixed(2)),
            available: data.available_tokens ?? Number((user.totalMillitokens / 1000).toFixed(2)),
          });
          return;
        }

        if (status < 200 || status >= 300 || !data.job_id) {
          setErrorMsg(
            data.detail || 'Unable to process uploaded video. Please verify your file and try again.'
          );
          return;
        }

        setSelectedVideo(null);
        setPendingVideoUpload(null);
        clearPendingUrl();
        await refreshUser();
        router.push(`/generate/${data.job_id}`);
        return;
      }

      const res = await fetch('/api/jobs/youtube', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: trimmed,
          requested_shorts: requestedShorts,
          subtitle_settings: {
            ...subtitleSettings,
            subjectTracking: true,
          },
        }),
      });
      const data = (await res.json()) as {
        job_id?: string;
        code?: string;
        required_tokens?: number;
        available_tokens?: number;
        detail?: string;
      };

      if (res.status === 402 || data.code === 'INSUFFICIENT_TOKENS') {
        setInsufficientModal({
          required: data.required_tokens ?? Number((requiredMilli / 1000).toFixed(2)),
          available: data.available_tokens ?? Number((user.totalMillitokens / 1000).toFixed(2)),
        });
        return;
      }

      if (!res.ok || !data.job_id) {
        setErrorMsg(
          data.detail || 'Unable to start generation. Check your YouTube URL and try again.'
        );
        return;
      }

      clearPendingUrl();
      await refreshUser();
      router.push(`/generate/${data.job_id}`);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Network error reaching ClipThat pipeline server.'
      );
    } finally {
      setIsSubmitting(false);
      setUploadProgress(null);
    }
  };

  const handleQuickTickAction = () => {
    if (isSubmitting || validatingVideo || !user) return;
    const trimmed = youtubeUrl.trim();
    if (!selectedVideo && !trimmed) {
      urlInputRef.current?.focus();
      setErrorMsg('Paste a YouTube link or upload a video first.');
      return;
    }
    void handleGenerate();
  };

  const scrollToHowItWorks = () => {
    document.getElementById('how-it-works')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  if (loading || !user) {
    return (
      <WorkspaceShell>
        <DashboardSkeleton />
      </WorkspaceShell>
    );
  }

  const firstName = (user.name || 'Creator').trim().split(/\s+/)[0];
  const requiredMilli = shortsToMillitokens(requestedShorts);
  const hasUrl = youtubeUrl.trim().length > 0;
  const showClearUrlIcon = !selectedVideo && isAcceptedYoutubeUrl(youtubeUrl) && !previewError;
  const activeFontMeta =
    VERIFIED_SUBTITLE_FONTS.find((f) => f.id === subtitleSettings.fontFamily) ||
    VERIFIED_SUBTITLE_FONTS[0];

  return (
    <WorkspaceShell>
      <div className="skeleton-fade-in flex-1 flex flex-col">
      {/* UPPER HALF — Blue Sandy Workspace Surface (Reference 4 split architecture) */}
      <section className="relative pt-8 sm:pt-12 pb-12 px-4 sm:px-6">
        <div className="mx-auto max-w-[820px] flex flex-col items-center text-center">
          {/* Welcome Heading (No duplicate token balance next to welcome heading) */}
          <h1 className="font-display text-3xl sm:text-[46px] font-semibold tracking-[-0.028em] leading-[1.08] text-white text-balance drop-shadow-[0_2px_16px_rgba(12,24,60,0.2)]">
            Welcome Back, {firstName}
          </h1>
          <p className="mt-3 max-w-xl text-sm sm:text-base text-white/92 leading-relaxed">
            Turn your next YouTube video into frame-perfect Shorts
          </p>

          {/* YouTube URL & Video Upload Composer — Visually matches Landing Page Composer Exactly */}
          <form
            onSubmit={handleGenerate}
            className="mt-8 w-full max-w-[680px] text-left rounded-[26px] bg-[#151814]/94 border border-white/15 focus-within:border-white/35 shadow-[0_20px_56px_rgba(12,24,60,0.28)] transition-colors text-white"
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="video/*"
              onChange={handleVideoFileSelect}
              className="hidden"
              aria-hidden="true"
            />

            <div className="px-4 sm:px-5 pt-4 pb-2 flex items-center gap-2">
              {selectedVideo ? (
                <div className="w-full flex items-center justify-between gap-3 py-1.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Film className="w-4 h-4 text-[#8AB4FF] shrink-0" aria-hidden="true" />
                    <span className="text-sm sm:text-base font-medium text-white truncate">
                      {selectedVideo.file.name}
                    </span>
                    <span className="text-xs font-mono text-white/65 shrink-0 tabular-nums">
                      ({formatVideoDuration(selectedVideo.durationSec)})
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleClearSelectedVideo}
                    disabled={isSubmitting}
                    aria-label="Remove selected video"
                    className="h-7 w-7 rounded-full hover:bg-white/12 flex items-center justify-center text-white/75 hover:text-white transition-colors shrink-0 cursor-pointer disabled:opacity-40"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              ) : (
                <input
                  ref={urlInputRef}
                  id="dashboard-youtube-input"
                  type="url"
                  value={youtubeUrl}
                  onChange={(e) => handleUrlChange(e.target.value)}
                  placeholder="Paste a YouTube link or upload a video"
                  aria-label="Paste a YouTube link or upload a video"
                  className="w-full bg-transparent text-base sm:text-[17px] text-white placeholder:text-white/45 focus:outline-none py-1.5"
                />
              )}
            </div>

            <div className="px-3.5 sm:px-4 pb-3.5 pt-2 flex items-center justify-between gap-2 sm:gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  onClick={showClearUrlIcon ? handleClearUrlInput : handlePlusUploadClick}
                  disabled={isSubmitting || validatingVideo}
                  title={
                    showClearUrlIcon
                      ? 'Clear YouTube link'
                      : `Upload a video from your device (max ${userMaxDurationLabel})`
                  }
                  aria-label={
                    showClearUrlIcon
                      ? 'Clear YouTube link'
                      : 'Upload a video from your device'
                  }
                  className="h-9 w-9 sm:h-10 sm:w-10 rounded-full bg-white/[0.08] hover:bg-white/[0.15] border border-white/12 flex items-center justify-center text-white/90 transition-colors shrink-0 cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
                >
                  {validatingVideo ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Plus
                      className={`w-4 h-4 transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
                        showClearUrlIcon ? 'rotate-45' : 'rotate-0'
                      }`}
                    />
                  )}
                </button>

                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-white/75 whitespace-nowrap">
                  {uploadProgress !== null ? (
                    <span className="font-mono tabular-nums">
                      Uploading video {uploadProgress}%...
                    </span>
                  ) : selectedVideo ? (
                    <>
                      <Film className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Video Ready · Max {userMaxDurationLabel}</span>
                    </>
                  ) : (
                    <>
                      <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>YouTube URL or Video</span>
                    </>
                  )}
                </span>
              </div>

              <button
                type="submit"
                disabled={(!hasUrl && !selectedVideo) || isSubmitting || validatingVideo}
                aria-label="Generate Shorts"
                className="h-9 w-9 sm:h-10 sm:w-10 rounded-full bg-white text-black hover:bg-neutral-200 disabled:bg-white/15 disabled:text-white/40 transition-colors flex items-center justify-center shrink-0 cursor-pointer disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                {isSubmitting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <ArrowUp className="w-4 h-4 stroke-[2.2]" />
                )}
              </button>
            </div>
          </form>

          {/* Sleek Minimal Green Tick Confirmation Action — Left-aligned directly under URL composer */}
          <div className="mt-2.5 w-full max-w-[680px] flex items-center justify-start">
            <button
              type="button"
              onClick={handleQuickTickAction}
              disabled={isSubmitting || validatingVideo}
              aria-label={
                selectedVideo || hasUrl
                  ? 'Confirm input and generate Shorts'
                  : 'Focus YouTube link input'
              }
              title={
                selectedVideo || hasUrl
                  ? 'Generate Shorts from current input'
                  : 'Paste a YouTube link or upload a video'
              }
              className="h-9 w-9 rounded-full bg-white/95 hover:bg-white border border-white/60 shadow-xs flex items-center justify-center transition-all cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
            >
              {isSubmitting ? (
                <Loader2 className="w-4 h-4 text-[#16A34A] animate-spin" />
              ) : (
                <Check className="w-4 h-4 text-[#16A34A] stroke-[2.5]" aria-hidden="true" />
              )}
            </button>
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="mt-3.5 w-full max-w-[680px] rounded-2xl border border-red-200 bg-white/95 px-4 py-3 text-xs text-red-700 flex items-center gap-2 text-left shadow-sm"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 text-red-600" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Compact Action Elements Directly Below URL Box */}
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={scrollToHowItWorks}
              className="min-h-[40px] rounded-xl border border-white/35 bg-white/88 hover:bg-white px-4 py-2 text-xs sm:text-sm font-medium text-[#141A12] shadow-sm transition-colors cursor-pointer whitespace-nowrap"
            >
              How Does ClipThat Work?
            </button>
            <Link
              href="/buy-tokens"
              className="min-h-[40px] rounded-xl border border-white/35 bg-white/88 hover:bg-white px-4 py-2 text-xs sm:text-sm font-medium text-[#141A12] shadow-sm transition-colors whitespace-nowrap inline-flex items-center"
            >
              Buy Tokens
            </Link>
            <Link
              href="/referral"
              className="min-h-[40px] rounded-xl border border-white/35 bg-white/88 hover:bg-white px-4 py-2 text-xs sm:text-sm font-medium text-[#141A12] shadow-sm transition-colors whitespace-nowrap inline-flex items-center"
            >
              Invite a Friend
            </Link>
            <Link
              href="/clipper-hub"
              className="min-h-[40px] rounded-xl border border-white/35 bg-white/88 hover:bg-white px-4 py-2 text-xs sm:text-sm font-medium text-[#141A12] shadow-sm transition-colors whitespace-nowrap inline-flex items-center"
            >
              Clipper Hub
            </Link>
          </div>
        </div>
      </section>

      {/* CURVED SPLIT TRANSITION WITH CRISP BLACK SEPARATOR */}
      <CurvedSplitDivider />

      {/* LOWER HALF — Crisp White Customization & Workflow Canvas */}
      <main className="flex-1 bg-white text-[#141A12] px-4 sm:px-6 pt-4 pb-20">
        <div className="mx-auto max-w-[1040px] space-y-14">
          {/* Customization Workflow Section (auto-scrolled to viewport top when URL enters) */}
          <section
            ref={customizationRef}
            id="customization-heading"
            className="scroll-mt-20 space-y-6"
          >
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b border-black/[0.08] pb-4">
              <div>
                <h2 className="font-display text-2xl sm:text-3xl font-semibold tracking-[-0.025em] text-[#141A12]">
                  Customization
                </h2>
                <p className="mt-1 text-sm text-[#141A12]/68">
                  Configure your Shorts count, caption styling, and framing preferences before rendering.
                </p>
              </div>
              <div className="text-left sm:text-right shrink-0">
                <p className="text-xs text-[#141A12]/55">Estimated cost</p>
                <p className="text-base font-semibold tabular-nums text-[#141A12]">
                  {formatTokenCount(requiredMilli)} token{requiredMilli === 1000 ? '' : 's'}
                </p>
              </div>
            </div>

            {/* Selected Video Upload Card or Live YouTube Video Preview Card */}
            {selectedVideo ? (
              <div className="rounded-[22px] border border-black/[0.09] bg-[#F7F9FC] p-4 sm:p-5 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="h-11 w-11 rounded-xl bg-[#141A12] text-white flex items-center justify-center shrink-0">
                      <Film className="w-5 h-5" aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-[#2B74E4]">Uploaded Video Verified</p>
                      <h3 className="font-display text-base font-semibold text-[#141A12] truncate">
                        {selectedVideo.file.name}
                      </h3>
                      <p className="text-xs text-[#141A12]/65 font-mono tabular-nums">
                        Duration {formatVideoDuration(selectedVideo.durationSec)} · {selectedVideo.width}×{selectedVideo.height}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleClearSelectedVideo}
                    disabled={isSubmitting}
                    className="btn-clipthat-secondary text-xs self-start sm:self-auto"
                  >
                    Remove Video
                  </button>
                </div>

                {uploadProgress !== null && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs font-mono text-[#141A12]/70 tabular-nums">
                      <span>Uploading video to ClipThat pipeline...</span>
                      <span>{uploadProgress}%</span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-black/10 overflow-hidden">
                      <div
                        className="h-full bg-[#141A12] transition-[width] duration-150"
                        style={{ width: `${uploadProgress}%` }}
                      />
                    </div>
                  </div>
                )}
              </div>
            ) : (previewLoading || previewData || previewError) ? (
              <div className="rounded-[18px] border border-black/[0.09] bg-[#F7F9FC] p-3 sm:p-3.5">
                {previewLoading ? (
                  <div className="flex items-center gap-3.5" aria-busy="true" aria-label="Loading YouTube preview">
                    <SkeletonBase
                      delayMs={0}
                      className="w-28 sm:w-32 aspect-video rounded-lg shrink-0"
                    />
                    <div className="space-y-2 flex-1">
                      <SkeletonText delayMs={70} className="h-3.5 w-36 rounded-full" />
                      <SkeletonText delayMs={130} breathe className="h-3 w-52 max-w-full rounded-full" />
                    </div>
                  </div>
                ) : previewError ? (
                  <div className="flex items-center gap-2.5 text-sm text-red-700 py-1">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>{previewError}</span>
                  </div>
                ) : previewData ? (
                  <div className="flex items-center gap-3.5">
                    <div className="w-28 sm:w-32 aspect-video rounded-lg overflow-hidden border border-black/10 bg-[#141A12] shrink-0">
                      {!thumbBroken && previewData.thumbnailUrl ? (
                        <img
                          src={previewData.thumbnailUrl}
                          alt="Source video thumbnail"
                          referrerPolicy="no-referrer"
                          onError={() => setThumbBroken(true)}
                          className="w-full h-full object-cover block"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-white/75">
                          <Youtube className="w-5 h-5" />
                        </div>
                      )}
                    </div>
                    <p className="text-xs sm:text-sm font-semibold text-[#2B74E4]">
                      Source Video Verified
                    </p>
                  </div>
                ) : null}
              </div>
            ) : null}

            {/* Clean Non-Numbered Left-Aligned Customization Blocks */}
            <div className="space-y-9">
              {/* Select Shorts */}
              <div className="space-y-3.5">
                <div>
                  <h3 className="font-display text-xl sm:text-2xl font-semibold tracking-[-0.02em] text-[#141A12]">
                    Select Shorts
                  </h3>
                  <p className="mt-1 text-sm text-[#141A12]/72 leading-relaxed">
                    Choose 1 to 5 vertical Shorts to extract (defaults to 5). Charged strictly at 0.2 tokens per Short.
                  </p>
                </div>

                <div className="rounded-2xl border border-black/[0.08] bg-[#F8FAFC] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div
                    className="inline-flex items-center gap-1.5 rounded-xl border border-black/10 bg-white p-1"
                    role="group"
                    aria-label="Select Shorts"
                  >
                    {[1, 2, 3, 4, 5].map((count) => {
                      const active = requestedShorts === count;
                      return (
                        <button
                          key={count}
                          type="button"
                          onClick={() => handleShortsSelect(count)}
                          className={`min-h-[40px] min-w-[46px] px-3.5 rounded-lg text-sm font-semibold tabular-nums transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#141A12] text-white shadow-sm'
                              : 'text-[#141A12]/70 hover:text-[#141A12] hover:bg-black/[0.04]'
                          }`}
                        >
                          {count}
                        </button>
                      );
                    })}
                  </div>

                  <div className="text-xs sm:text-sm text-[#141A12]/75 tabular-nums">
                    <span className="font-semibold text-[#141A12]">
                      {requestedShorts} Short{requestedShorts === 1 ? '' : 's'}
                    </span>{' '}
                    ·{' '}
                    <span className="font-semibold text-[#2B74E4]">
                      {formatTokenCount(requiredMilli)} token{requiredMilli === 1000 ? '' : 's'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Select Captions */}
              <div className="space-y-3.5">
                <div>
                  <h3 className="font-display text-xl sm:text-2xl font-semibold tracking-[-0.02em] text-[#141A12]">
                    Select Captions
                  </h3>
                  <p className="mt-1 text-sm text-[#141A12]/72 leading-relaxed">
                    Preview real 9:16 caption placement, sizing, outline contrast, and backdrop box framing.
                  </p>
                </div>

                <div className="rounded-2xl border border-black/[0.08] bg-[#F8FAFC] p-4 sm:p-5 grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
                  {/* Live 9:16 Export Preview */}
                  <div className="lg:col-span-4 flex flex-col items-center lg:items-start">
                    <p className="text-xs font-medium text-[#141A12]/65 mb-2.5">
                      Live 9:16 Export Preview
                    </p>
                    <div className="relative aspect-[9/16] w-[190px] rounded-2xl overflow-hidden border border-black/15 bg-gradient-to-b from-[#1e2420] via-[#131714] to-[#0a0c0a] flex flex-col justify-between p-4 shadow-md">
                      <div className="flex items-center justify-between text-[10px] font-mono text-white/65">
                        <span>1080×1920</span>
                        <span>Tracked</span>
                      </div>

                      <div
                        className={`flex flex-col flex-1 ${
                          subtitleSettings.position === 'top'
                            ? 'justify-start pt-4'
                            : subtitleSettings.position === 'middle'
                            ? 'justify-center'
                            : 'justify-end pb-4'
                        }`}
                      >
                        <div className="text-center px-1">
                          <span
                            className="inline-block rounded-md px-2 py-1 leading-tight"
                            style={{
                              fontFamily: activeFontMeta.previewCssFamily,
                              fontWeight: activeFontMeta.sampleWeight,
                              color: subtitleSettings.textColor,
                              fontSize:
                                subtitleSettings.size === 'compact'
                                  ? '13px'
                                  : subtitleSettings.size === 'large'
                                  ? '17px'
                                  : '15px',
                              backgroundColor: subtitleSettings.bgBox
                                ? 'rgba(0,0,0,0.82)'
                                : 'transparent',
                              textShadow: subtitleSettings.bgBox
                                ? 'none'
                                : `0 2px 6px ${subtitleSettings.outlineColor}, 1px 1px 0 ${subtitleSettings.outlineColor}, -1px -1px 0 ${subtitleSettings.outlineColor}`,
                            }}
                          >
                            Word-perfect burned captions
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Position, Size, Outline & Backdrop */}
                  <div className="lg:col-span-8 space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <p className="text-xs font-medium text-[#141A12]/75 mb-2">
                          Caption Position
                        </p>
                        <div className="grid grid-cols-3 gap-1 rounded-xl border border-black/10 bg-white p-1">
                          {(['bottom', 'middle', 'top'] as const).map((pos) => (
                            <button
                              key={pos}
                              type="button"
                              onClick={() => updateSub({ position: pos })}
                              className={`min-h-[38px] rounded-lg text-xs font-medium capitalize transition-colors cursor-pointer ${
                                subtitleSettings.position === pos
                                  ? 'bg-[#141A12] text-white'
                                  : 'text-[#141A12]/65 hover:text-[#141A12]'
                              }`}
                            >
                              {pos}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div>
                        <p className="text-xs font-medium text-[#141A12]/75 mb-2">
                          Text Size
                        </p>
                        <div className="grid grid-cols-3 gap-1 rounded-xl border border-black/10 bg-white p-1">
                          {(['compact', 'standard', 'large'] as const).map((sz) => (
                            <button
                              key={sz}
                              type="button"
                              onClick={() => updateSub({ size: sz })}
                              className={`min-h-[38px] rounded-lg text-xs font-medium capitalize transition-colors cursor-pointer ${
                                subtitleSettings.size === sz
                                  ? 'bg-[#141A12] text-white'
                                  : 'text-[#141A12]/65 hover:text-[#141A12]'
                              }`}
                            >
                              {sz}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-black/[0.07]">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-medium text-[#141A12]/75">
                          Outline:
                        </span>
                        {SUBTITLE_OUTLINE_PRESETS.map((ol) => (
                          <button
                            key={ol.hex}
                            type="button"
                            onClick={() => updateSub({ outlineColor: ol.hex })}
                            title={`Outline ${ol.name}`}
                            aria-label={`Outline color ${ol.name}`}
                            className={`h-7 w-7 rounded-full border-2 cursor-pointer transition-transform ${
                              subtitleSettings.outlineColor === ol.hex
                                ? 'border-[#2B74E4] scale-110'
                                : 'border-black/20 hover:scale-105'
                            }`}
                            style={{ backgroundColor: ol.hex }}
                          />
                        ))}
                      </div>

                      <label className="inline-flex items-center gap-2.5 text-xs sm:text-sm font-medium text-[#141A12]/80 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={subtitleSettings.bgBox}
                          onChange={(e) => updateSub({ bgBox: e.target.checked })}
                          className="h-4 w-4 accent-[#141A12] rounded cursor-pointer"
                        />
                        <span>Caption Backdrop Box</span>
                      </label>
                    </div>
                  </div>
                </div>
              </div>

              {/* Select Colour & Paginated Fonts */}
              <div className="space-y-3.5">
                <div>
                  <h3 className="font-display text-xl sm:text-2xl font-semibold tracking-[-0.02em] text-[#141A12]">
                    Select Colour
                  </h3>
                  <p className="mt-1 text-sm text-[#141A12]/72 leading-relaxed">
                    Your selected hex colour and font face are passed straight into FFmpeg ASS subtitle rendering.
                  </p>
                </div>

                <div className="rounded-2xl border border-black/[0.08] bg-[#F8FAFC] p-4 sm:p-5 space-y-5">
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-2.5">
                      <span className="text-xs font-medium text-[#141A12]/75">
                        Subtitle Text Colour
                      </span>
                      <span className="font-mono text-xs text-[#141A12]/70 tabular-nums">
                        {subtitleSettings.textColor}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2.5">
                      {SUBTITLE_COLOR_PRESETS.map((preset) => {
                        const selected =
                          subtitleSettings.textColor.toUpperCase() === preset.hex;
                        return (
                          <button
                            key={preset.hex}
                            type="button"
                            onClick={() => updateSub({ textColor: preset.hex })}
                            title={preset.name}
                            aria-label={`Subtitle color ${preset.name}`}
                            className={`h-9 w-9 rounded-full border-2 flex items-center justify-center transition-transform cursor-pointer ${
                              selected
                                ? 'border-[#141A12] scale-110 shadow-sm'
                                : 'border-black/15 hover:scale-105'
                            }`}
                            style={{ backgroundColor: preset.hex }}
                          >
                            {selected && (
                              <Check
                                className={`w-3.5 h-3.5 ${
                                  preset.hex === '#FFFFFF' || preset.hex === '#F4E6A1'
                                    ? 'text-black'
                                    : 'text-white'
                                }`}
                              />
                            )}
                          </button>
                        );
                      })}

                      <label className="h-9 px-3 rounded-full border border-black/15 bg-white inline-flex items-center gap-2 text-xs font-medium text-[#141A12] cursor-pointer hover:border-black/35">
                        <input
                          type="color"
                          value={subtitleSettings.textColor}
                          onChange={(e) =>
                            updateSub({ textColor: e.target.value.toUpperCase() })
                          }
                          aria-label="Custom subtitle hex color"
                          className="h-5 w-5 bg-transparent border-0 cursor-pointer"
                        />
                        <span>Custom</span>
                      </label>
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between gap-2 mb-2.5">
                      <p className="text-xs font-medium text-[#141A12]/75">
                        Subtitle Font Face
                      </p>
                      <span className="text-[11px] font-medium text-[#141A12]/55 tabular-nums">
                        Page {fontPage} of 2
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                      {getSubtitleFontsForPage(fontPage).map((font) => {
                        const selected = subtitleSettings.fontFamily === font.id;
                        return (
                          <button
                            key={font.id}
                            type="button"
                            onClick={() => updateSub({ fontFamily: font.id })}
                            className={`text-left rounded-xl border px-3.5 py-2.5 transition-colors cursor-pointer ${
                              selected
                                ? 'border-[#141A12] bg-white shadow-sm'
                                : 'border-black/10 bg-white/75 hover:border-black/28'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span
                                className="text-sm font-semibold text-[#141A12]"
                                style={{ fontFamily: font.previewCssFamily }}
                              >
                                {font.label}
                              </span>
                              {selected && (
                                <Check className="w-3.5 h-3.5 text-[#2B74E4] shrink-0" />
                              )}
                            </div>
                            <p className="mt-0.5 text-[11px] text-[#141A12]/60">
                              {font.assName} · {font.tagline}
                            </p>
                          </button>
                        );
                      })}
                    </div>

                    {/* Transparent Circular Font Page Arrow directly below Creator Mono grid */}
                    <div className="mt-3.5 flex items-center justify-start gap-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          userSwitchedFontPageRef.current = true;
                          setFontPage((prev) => (prev === 1 ? 2 : 1));
                        }}
                        aria-label={
                          fontPage === 1
                            ? 'Show Page 2 caption fonts'
                            : 'Back to Page 1 caption fonts'
                        }
                        title={
                          fontPage === 1
                            ? 'More caption styles (Page 2)'
                            : 'Back to studio styles (Page 1)'
                        }
                        className="h-9 w-9 rounded-full bg-transparent border border-black/20 hover:border-black/45 hover:bg-black/[0.04] flex items-center justify-center text-[#141A12] transition-colors cursor-pointer"
                      >
                        {fontPage === 1 ? (
                          <ArrowRight className="w-4 h-4" aria-hidden="true" />
                        ) : (
                          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                        )}
                      </button>
                      <span className="text-xs text-[#141A12]/55">
                        {fontPage === 1
                          ? 'More caption fonts'
                          : 'Back to core studio fonts'}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Generate Shorts Action directly below Creator Mono & Font Pagination */}
              <div className="pt-1">
                <button
                  type="submit"
                  onClick={() => void handleGenerate()}
                  disabled={
                    isSubmitting || validatingVideo || (!hasUrl && !selectedVideo)
                  }
                  className="btn-clipthat-black text-sm shrink-0"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>
                        {uploadProgress !== null
                          ? `Uploading (${uploadProgress}%)...`
                          : 'Starting...'}
                      </span>
                    </>
                  ) : (
                    <>
                      <Check className="w-4 h-4" aria-hidden="true" />
                      <span>Generate Shorts</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </section>

          {/* How ClipThat Works & Tips (Static Connected Numbered System without Black Scroll Loader) */}
          <section
            id="how-it-works"
            className="scroll-mt-20 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 pt-8 border-t border-black/[0.08]"
          >
            <div className="lg:col-span-6 space-y-5">
              <div>
                <h2 className="font-display text-xl font-semibold text-[#141A12]">
                  How ClipThat Works
                </h2>
                <p className="mt-1 text-xs sm:text-sm text-[#141A12]/65">
                  From source link or video upload to ready-to-post 1080×1920 vertical Shorts.
                </p>
              </div>

              <ConnectedNumberedSteps
                steps={[
                  {
                    number: 1,
                    title: 'Paste a public YouTube link or upload a video',
                    description:
                      `Supports podcasts, interviews, commentary, and long-form videos up to ${userMaxDurationLabel}.`,
                    active: true,
                  },
                  {
                    number: 2,
                    title: 'Customize count, font, and colour',
                    description:
                      'Your preferences save to your Supabase profile and render straight into the exported MP4 captions.',
                  },
                  {
                    number: 3,
                    title: 'Download MP4 Shorts anytime',
                    description:
                      'Completed vertical Shorts save permanently to your Your Videos library for instant 1-click MP4 downloads.',
                  },
                ]}
              />
            </div>

            <div className="lg:col-span-6 flex flex-col justify-between space-y-6">
              <div className="space-y-5">
                <div>
                  <h2 className="font-display text-xl font-semibold text-[#141A12]">
                    Tips for Higher-Retention Shorts
                  </h2>
                  <p className="mt-1 text-xs sm:text-sm text-[#141A12]/65">
                    Maximize visual clarity across mobile feeds.
                  </p>
                </div>

                <ConnectedNumberedSteps
                  steps={[
                    {
                      number: 1,
                      title: 'Choose speech-driven videos',
                      description:
                        'Strong spoken hooks, debates, and Q&A segments yield tighter ~60-second vertical stories.',
                    },
                    {
                      number: 2,
                      title: 'Pair bold subtitle contrast',
                      description:
                        'Combine Pure White or Clip Yellow text with a Deep Black outline or backdrop box.',
                    },
                    {
                      number: 3,
                      title: 'Verify framing on mobile preview',
                      description:
                        'Use the live 9:16 preview above to confirm placement stays clear of platform UI buttons.',
                    },
                  ]}
                />
              </div>

              <div className="pt-4 border-t border-black/[0.08] flex flex-col items-start gap-3">
                <span className="text-sm font-medium text-[#141A12]/80 inline-flex items-center gap-1.5 tabular-nums">
                  <Coins className="w-4 h-4 text-[#2B74E4]" />
                  <span>
                    {currencyCtx && currencyCtx.currencyCode !== 'INR'
                      ? `${formatCurrencyAmount(
                          currencyCtx.bundlePriceLocal,
                          currencyCtx.currencyCode,
                          currencyCtx.locale,
                          currencyCtx.decimals
                        )} (~₹${INR_PER_TEN_TOKENS}) = 10 tokens · 50 Shorts`
                      : `₹${INR_PER_TEN_TOKENS} = 10 tokens · 50 Shorts`}
                  </span>
                </span>
                <Link href="/buy-tokens" className="btn-clipthat-black text-xs sm:text-sm">
                  Buy Tokens
                </Link>
              </div>
            </div>
          </section>
        </div>
      </main>

      {/* Insufficient Tokens Modal */}
      <AnimatePresence>
        {insufficientModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-md p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Not Enough Tokens"
          >
            <motion.div
              initial={{ scale: 0.96, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.96, opacity: 0 }}
              className="w-full max-w-md rounded-[24px] border border-black/10 bg-white p-6 text-[#141A12] shadow-2xl"
            >
              <h2 className="font-display text-xl font-semibold">Not Enough Tokens</h2>
              <p className="mt-2 text-sm text-[#141A12]/72 leading-relaxed">
                Buy some tokens to continue creating Shorts.
              </p>

              <div className="mt-4 rounded-xl border border-black/[0.08] bg-[#F7F9FC] p-3.5 flex items-center justify-between text-xs">
                <div>
                  <p className="text-[#141A12]/55">Required</p>
                  <p className="text-sm font-semibold text-[#141A12] tabular-nums">
                    {insufficientModal.required} tokens
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-[#141A12]/55">Available</p>
                  <p className="text-sm font-semibold text-[#141A12] tabular-nums">
                    {insufficientModal.available} tokens
                  </p>
                </div>
              </div>

              <div className="mt-6 flex flex-wrap items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setInsufficientModal(null)}
                  className="btn-clipthat-secondary text-xs"
                >
                  Cancel
                </button>
                <Link href="/buy-tokens" className="btn-clipthat-black text-xs">
                  <span>Buy Tokens</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
      </div>
    </WorkspaceShell>
  );
}

export default function DashboardPage() {
  return (
    <Suspense
      fallback={
        <WorkspaceShell>
          <DashboardSkeleton />
        </WorkspaceShell>
      }
    >
      <DashboardContent />
    </Suspense>
  );
}
