'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowUp,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Coins,
  Download,
  FileVideo,
  Link2,
  Loader2,
  Menu,
  Plus,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { LiveJobStatus } from '@/src/shared/types';
import { WhyChooseUsWheel } from '@/src/components/WhyChooseUsWheel';
import { BrandCollageSection } from '@/src/components/BrandCollageSection';
import { RevealFooter } from '@/src/components/RevealFooter';

const CREDITS_STORAGE_KEY = 'clipthat_credits_v1';

interface ExplanatorySlide {
  id: string;
  step: string;
  title: string;
  description: string;
}

const HERO_SLIDES: ExplanatorySlide[] = [
  {
    id: 'paste-link',
    step: '01',
    title: 'Paste any YouTube link',
    description:
      'Drop a public YouTube link or upload an MP4/MOV up to 30 minutes. Zero sign-up friction and zero history saved.',
  },
  {
    id: 'long-to-shorts',
    step: '02',
    title: 'One long video into viral Shorts',
    description:
      'Automatically discover standout highlights and isolate up to five 30–59 second vertical 9:16 moments tailored for retention.',
  },
  {
    id: 'auto-captions',
    step: '03',
    title: 'Auto-burned dynamic captions',
    description:
      'Generate crisp word-synced subtitles burned directly onto every vertical short clip ready to post anywhere.',
  },
];

const PIPELINE_STEPS = [
  { id: 'ecs_provisioning', label: 'Preparing Workspace' },
  { id: 'downloading_video', label: 'Fetching Video' },
  { id: 'selecting_hooks', label: 'Finding Highlights' },
  { id: 'transcribing', label: 'Caption Sync' },
  { id: 'rendering_shorts', label: 'Creating Shorts' },
  { id: 'ready', label: 'Ready' },
];

function getStepIndex(stage: string): number {
  if (stage === 'ecs_provisioning' || stage === 'booting_worker' || stage === 'initializing') return 0;
  if (
    stage === 'checking_duration' ||
    stage === 'downloading_video' ||
    stage === 'uploading_to_worker' ||
    stage === 'uploaded'
  ) {
    return 1;
  }
  if (stage === 'selecting_hooks') return 2;
  if (stage === 'transcribing') return 3;
  if (stage === 'rendering_shorts') return 4;
  if (stage === 'ready') return 5;
  return 0;
}

function formatSec(totalSec: number): string {
  const m = Math.floor(totalSec / 60);
  const s = Math.floor(totalSec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

async function parseApiResponse<T>(
  res: Response
): Promise<{ ok: boolean; status: number; data: T | null; errorDetail: string }> {
  const rawText = await res.text();
  let parsed: Record<string, unknown> | null = null;
  try {
    parsed = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : null;
  } catch {
    parsed = null;
  }
  if (res.ok && parsed) {
    return { ok: true, status: res.status, data: parsed as T, errorDetail: '' };
  }
  const detail =
    (parsed && typeof parsed.detail === 'string' && parsed.detail) ||
    (parsed && typeof parsed.message === 'string' && parsed.message) ||
    (rawText && rawText.slice(0, 240)) ||
    `Server returned HTTP ${res.status}`;
  return { ok: false, status: res.status, data: null, errorDetail: detail };
}

export default function ClipThatHomePage() {
  const [menuOpen, setMenuOpen] = useState(false);

  // Clean zero default for new users — no automatic starter bonus
  const [credits, setCredits] = useState<number>(0);
  const creditsRef = useRef<number>(0);
  const chargedCreditsRef = useRef<Map<string, number>>(new Map());
  const refundedJobsRef = useRef<Set<string>>(new Set());

  const [inputMode, setInputMode] = useState<'youtube' | 'upload'>('youtube');
  const [youtubeUrl, setYoutubeUrl] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [requestedShorts, setRequestedShorts] = useState<number>(5);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [jobId, setJobId] = useState<string | null>(null);
  const [jobStatus, setJobStatus] = useState<LiveJobStatus | null>(null);
  const [errorPopup, setErrorPopup] = useState<string | null>(null);

  // Manual-only explanatory slides (zero autoplay)
  const [activeSlide, setActiveSlide] = useState(0);
  const [slideDirection, setSlideDirection] = useState(1);

  // Demonstration video mute toggle (muted autoplay by default, zero YouTube UI)
  const [isMuted, setIsMuted] = useState(true);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(CREDITS_STORAGE_KEY);
      if (saved !== null && !Number.isNaN(Number(saved))) {
        const val = Math.max(0, Number(saved));
        creditsRef.current = val;
        setCredits(val);
      }
      const savedRefunds = window.localStorage.getItem('clipthat_refunded_jobs_v1');
      if (savedRefunds) {
        const arr = JSON.parse(savedRefunds) as string[];
        if (Array.isArray(arr)) {
          arr.forEach((id) => refundedJobsRef.current.add(id));
        }
      }
    } catch {
      // Ignore storage failures
    }
  }, []);

  const updateCredits = useCallback((nextVal: number) => {
    const clamped = Math.max(0, Math.round(nextVal * 100) / 100);
    creditsRef.current = clamped;
    setCredits(clamped);
    try {
      window.localStorage.setItem(CREDITS_STORAGE_KEY, String(clamped));
    } catch {
      // Ignore storage failures
    }
  }, []);

  const applyJobRefundIfNeeded = useCallback(
    (targetJobId: string, ratio: number): number => {
      if (ratio <= 0 || refundedJobsRef.current.has(targetJobId)) return 0;
      const charged = chargedCreditsRef.current.get(targetJobId) || 0;
      if (charged <= 0) return 0;
      refundedJobsRef.current.add(targetJobId);
      try {
        window.localStorage.setItem(
          'clipthat_refunded_jobs_v1',
          JSON.stringify(Array.from(refundedJobsRef.current))
        );
      } catch {
        // Ignore storage failures
      }
      const refundAmount = Math.round(charged * Math.min(1, ratio) * 100) / 100;
      if (refundAmount > 0) {
        updateCredits(creditsRef.current + refundAmount);
      }
      return refundAmount;
    },
    [updateCredits]
  );

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.muted = isMuted;
    }
  }, [isMuted]);

  const handleToggleMute = () => {
    setIsMuted((prev) => !prev);
  };

  const handlePrevSlide = () => {
    setSlideDirection(-1);
    setActiveSlide((prev) => (prev - 1 + HERO_SLIDES.length) % HERO_SLIDES.length);
  };

  const handleNextSlide = () => {
    setSlideDirection(1);
    setActiveSlide((prev) => (prev + 1) % HERO_SLIDES.length);
  };

  const jumpToSlide = (idx: number) => {
    setSlideDirection(idx >= activeSlide ? 1 : -1);
    setActiveSlide(idx);
  };

  // Poll active job status every 1s (serves as frontend heartbeat to backend)
  useEffect(() => {
    if (!jobId) return;
    let cancelled = false;

    const poll = async () => {
      try {
        const res = await fetch(`/api/jobs/${jobId}`, { cache: 'no-store' });
        const parsed = await parseApiResponse<LiveJobStatus>(res);
        if (cancelled) return;
        if (!parsed.ok || !parsed.data) {
          setErrorPopup(parsed.errorDetail || 'Unable to check job status.');
          setJobId(null);
          return;
        }
        setJobStatus(parsed.data);
        if (parsed.data.stage === 'cancelled' || parsed.data.cancelled) {
          const ratio =
            typeof parsed.data.credits_refund_ratio === 'number'
              ? parsed.data.credits_refund_ratio
              : 1.0;
          const refunded = applyJobRefundIfNeeded(jobId, ratio);
          const cancelMsg =
            parsed.data.cancellation_reason ||
            parsed.data.message ||
            'Generation was cancelled.';
          setErrorPopup(
            refunded > 0
              ? `${cancelMsg} (${refunded} credit${refunded === 1 ? '' : 's'} refunded.)`
              : cancelMsg
          );
          setJobId(null);
          setJobStatus(null);
        } else if (parsed.data.stage === 'failed') {
          const ratio =
            typeof parsed.data.credits_refund_ratio === 'number'
              ? parsed.data.credits_refund_ratio
              : 1.0;
          const refunded = applyJobRefundIfNeeded(jobId, ratio);
          const baseErr =
            parsed.data.error ||
            parsed.data.message ||
            'Processing could not be completed due to a temporary processing limit.';
          setErrorPopup(
            refunded > 0
              ? `${baseErr} (${refunded} credit${refunded === 1 ? '' : 's'} refunded.)`
              : baseErr
          );
          setJobId(null);
        } else if (
          parsed.data.stage === 'ready' &&
          parsed.data.partial_success &&
          typeof parsed.data.credits_refund_ratio === 'number' &&
          parsed.data.credits_refund_ratio > 0
        ) {
          applyJobRefundIfNeeded(jobId, parsed.data.credits_refund_ratio);
        } else if (parsed.data.stage === 'wiped' || parsed.data.wiped) {
          setJobId(null);
        }
      } catch {
        // Keep polling on transient network hiccup (60s grace period on backend)
      }
    };

    void poll();
    const timer = window.setInterval(() => void poll(), 1000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [jobId, applyJobRefundIfNeeded]);

  // Graceful browser-close beaconing
  useEffect(() => {
    const handleBeforeUnload = () => {
      if (jobId && jobStatus && jobStatus.stage !== 'ready' && jobStatus.stage !== 'wiped') {
        try {
          if (typeof navigator !== 'undefined' && navigator.sendBeacon) {
            navigator.sendBeacon(`/api/jobs/${jobId}/cancel`);
          } else {
            void fetch(`/api/jobs/${jobId}/cancel`, { method: 'POST', keepalive: true });
          }
        } catch {
          // Ignore unload errors
        }
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [jobId, jobStatus]);

  const handleCancelJob = async () => {
    if (!jobId) return;
    try {
      await fetch(`/api/jobs/${jobId}/cancel`, { method: 'POST' });
    } catch {
      // Best-effort cancel
    }
    const refunded = applyJobRefundIfNeeded(jobId, 1.0);
    setErrorPopup(
      refunded > 0
        ? `Job cancelled. ${refunded} credit${refunded === 1 ? '' : 's'} refunded.`
        : 'Job cancelled.'
    );
    setJobId(null);
    setJobStatus(null);
  };

  const handleStartJob = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (isSubmitting) return;

    if (inputMode === 'youtube' && !youtubeUrl.trim()) {
      setErrorPopup('Paste a valid YouTube link first.');
      return;
    }
    if (inputMode === 'upload' && !selectedFile) {
      setErrorPopup('Choose an .mp4 or .mov file to upload.');
      return;
    }

    setErrorPopup(null);
    setJobStatus(null);
    setJobId(null);
    setIsSubmitting(true);

    try {
      let res: Response;
      if (inputMode === 'youtube') {
        res = await fetch('/api/jobs/youtube', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            url: youtubeUrl.trim(),
            requested_shorts: requestedShorts,
          }),
        });
      } else {
        const form = new FormData();
        form.append('file', selectedFile as File);
        form.append('requested_shorts', String(requestedShorts));
        res = await fetch('/api/jobs/upload', {
          method: 'POST',
          body: form,
        });
      }

      const parsed = await parseApiResponse<{
        job_id: string;
        stage: string;
        message: string;
        requested_shorts?: number;
        cost_estimate_usd?: number;
        cost_ceiling_usd?: number;
      }>(res);
      if (!parsed.ok || !parsed.data) {
        setErrorPopup(parsed.errorDetail || 'Failed to start job.');
        return;
      }

      const charged = creditsRef.current > 0 ? 1 : 0;
      if (charged > 0) {
        chargedCreditsRef.current.set(parsed.data.job_id, charged);
        updateCredits(creditsRef.current - charged);
      }
      setJobId(parsed.data.job_id);
      setJobStatus({
        job_id: parsed.data.job_id,
        stage: parsed.data.stage,
        message: parsed.data.message,
        requested_shorts: parsed.data.requested_shorts ?? requestedShorts,
        cost_estimate_usd: parsed.data.cost_estimate_usd ?? null,
        cost_ceiling_usd: parsed.data.cost_ceiling_usd ?? null,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to reach ClipThat backend.';
      setErrorPopup(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDownloadZip = () => {
    if (!jobStatus?.job_id) return;
    window.location.href = `/api/jobs/${jobStatus.job_id}/download/zip`;
  };

  const handleManualWipe = async () => {
    if (!jobStatus?.job_id) return;
    try {
      await fetch(`/api/jobs/${jobStatus.job_id}/wipe`, { method: 'POST' });
    } finally {
      setJobStatus(null);
      setJobId(null);
    }
  };

  const scrollToSection = useCallback((sectionId?: string) => {
    setMenuOpen(false);
    if (sectionId) {
      document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth' });
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);

  const currentSlide = HERO_SLIDES[activeSlide];
  const currentStepIdx = jobStatus ? getStepIndex(jobStatus.stage) : 0;

  return (
    <div className="relative bg-[#3378E6] overflow-x-clip">
      {/* Main Website Content Layer — Scrolls smoothly above sticky Reveal Footer */}
      <div className="sandy-canvas-base relative z-10 overflow-x-clip rounded-b-[28px] md:rounded-b-[44px] shadow-[0_20px_50px_rgba(12,26,58,0.28)]">
        {/* Lightweight GPU-only Hero Drift + Pre-rendered Grain Tile (zero blur shaders) */}
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden z-0">
          <div className="hero-ambient-layer absolute inset-x-0 top-0 h-[560px]" />
          <div className="grain-texture absolute inset-0 opacity-32" />
        </div>

        {/* Slim White Glass Navbar */}
        <header className="sticky top-3.5 z-40 px-4">
          <div className="mx-auto max-w-[820px]">
            <nav
              aria-label="Primary Navigation"
              className="h-12 sm:h-[52px] rounded-full bg-white/70 backdrop-blur-md border border-white/65 px-4 sm:px-5 flex items-center justify-between gap-3 shadow-[0_8px_28px_rgba(20,30,18,0.08)]"
            >
              {/* Untouched Original ClipThat PNG Logo (Slightly Scaled Down) */}
              <button
                type="button"
                onClick={() => scrollToSection()}
                aria-label="ClipThat Home"
                className="flex items-center py-1 pl-0.5 shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#141A12]/30 rounded-lg"
              >
                <img
                  src="/assets/clipthat-logo.png"
                  alt="ClipThat"
                  className="h-6 sm:h-7 w-auto object-contain block"
                />
              </button>

              {/* Compact Right Controls Matching Hamburger Size */}
              <div className="flex items-center gap-2 shrink-0">
                <div className="h-8 flex items-center rounded-full border border-[#141A12]/12 bg-white/75 pl-2.5 pr-1 gap-1.5">
                  <Coins className="w-3.5 h-3.5 text-[#141A12] shrink-0" aria-hidden="true" />
                  <span className="font-mono text-xs font-semibold tabular-nums text-[#141A12] whitespace-nowrap">
                    {Number.isInteger(credits) ? credits : credits.toFixed(1)}
                  </span>
                  <button
                    type="button"
                    aria-label="Credits"
                    className="h-6 w-6 rounded-full bg-[#141A12] text-white hover:bg-[#2a3326] transition-colors flex items-center justify-center shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#141A12]/40"
                  >
                    <Plus className="w-3 h-3 stroke-[2.2]" />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setMenuOpen((o) => !o)}
                  aria-expanded={menuOpen}
                  aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
                  className="h-8 w-8 rounded-full flex items-center justify-center text-[#141A12] hover:bg-black/[0.06] transition-colors shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#141A12]/30"
                >
                  {menuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
                </button>
              </div>
            </nav>

            {/* Dropdown Navigation Menu */}
            <AnimatePresence>
              {menuOpen && (
                <motion.div
                  initial={{ opacity: 0, y: -6, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -6, scale: 0.98 }}
                  transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                  className="mt-2 rounded-2xl bg-white/92 backdrop-blur-md border border-black/[0.08] p-2 shadow-[0_18px_48px_rgba(20,28,16,0.14)]"
                >
                  <div className="flex flex-col gap-1">
                    <button
                      type="button"
                      onClick={() => scrollToSection()}
                      className="w-full text-left px-4 py-2.5 rounded-xl text-sm font-medium bg-[#141A12] text-white transition-colors flex items-center justify-between cursor-pointer"
                    >
                      <span>Live Shorts Generator</span>
                      <Check className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => scrollToSection('why-choose-us')}
                      className="w-full text-left px-4 py-2.5 rounded-xl text-sm font-medium text-[#141A12]/80 hover:text-[#141A12] hover:bg-black/[0.05] transition-colors cursor-pointer"
                    >
                      Why Choose Us
                    </button>
                    <button
                      type="button"
                      onClick={() => scrollToSection('showcase')}
                      className="w-full text-left px-4 py-2.5 rounded-xl text-sm font-medium text-[#141A12]/80 hover:text-[#141A12] hover:bg-black/[0.05] transition-colors cursor-pointer"
                    >
                      Built for Every Frame
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </header>

        <main className="relative z-10 pt-11 sm:pt-14">
          {/* Hero Section (Optimism Typography Hierarchy) */}
          <section className="mx-auto max-w-[1040px] px-4 sm:px-6 flex flex-col items-center">
            {/* Get Free Credits Pill — Consistent Coins Icon, No Popup */}
            <button
              type="button"
              className="mb-6 inline-flex items-center gap-2 rounded-full border border-white/30 bg-[#151A13]/82 px-4 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#151A13] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
            >
              <Coins className="w-3.5 h-3.5 text-white shrink-0" aria-hidden="true" />
              <span className="whitespace-nowrap">Get free credits</span>
            </button>

            {/* Two-Line Hero Headline: Line 1 Subtle Slightly-Transparent Grey + Line 2 Contrasting White */}
            <h1 className="font-display text-center font-medium tracking-[-0.028em] leading-[1.07] text-[clamp(2.35rem,5.4vw,4.35rem)] text-balance max-w-4xl">
              <span className="block text-[#F4F6F0]/76 drop-shadow-[0_1px_14px_rgba(20,30,14,0.2)]">
                Turn long form videos
              </span>
              <span className="block text-white drop-shadow-[0_2px_16px_rgba(20,30,14,0.2)]">
                into viral shorts
              </span>
            </h1>

            <p className="mt-4 max-w-xl text-center text-sm sm:text-base text-white/92 leading-relaxed font-normal drop-shadow-[0_1px_8px_rgba(20,30,14,0.16)]">
              Automatically find interesting moments, generate vertical short clips, and add synchronized captions effortlessly.
            </p>

            {/* YouTube Link / MP4 Upload Input Composer */}
            <form
              onSubmit={handleStartJob}
              className="mt-8 w-full max-w-[680px] rounded-[26px] bg-[#151814]/94 border border-white/15 focus-within:border-white/35 shadow-[0_20px_56px_rgba(18,26,16,0.26)] transition-colors text-white"
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".mp4,.mov,video/mp4,video/quicktime"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0] || null;
                  if (file) {
                    setSelectedFile(file);
                    setInputMode('upload');
                  }
                }}
              />

              <div className="px-4 sm:px-5 pt-4 pb-2 flex items-center gap-2">
                <div className="flex-1 min-w-0">
                  {inputMode === 'youtube' ? (
                    <input
                      type="url"
                      value={youtubeUrl}
                      onChange={(e) => setYoutubeUrl(e.target.value)}
                      placeholder="Paste a YouTube link"
                      aria-label="Paste a YouTube link"
                      className="w-full bg-transparent text-base sm:text-[17px] text-white placeholder:text-white/45 focus:outline-none py-1.5"
                    />
                  ) : (
                    <div className="flex items-center justify-between gap-3 py-1.5">
                      {selectedFile ? (
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="h-9 w-9 rounded-xl bg-white/10 flex items-center justify-center shrink-0">
                            <FileVideo className="w-4 h-4 text-white" />
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-white truncate">
                              {selectedFile.name}
                            </p>
                            <p className="text-xs font-mono text-white/55 tabular-nums">
                              {(selectedFile.size / (1024 * 1024)).toFixed(1)} MB
                            </p>
                          </div>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="text-left text-base text-white/50 hover:text-white/80 transition-colors cursor-pointer"
                        >
                          Choose an .mp4 or .mov video (up to 30 min)...
                        </button>
                      )}

                      {selectedFile && (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedFile(null);
                            if (fileInputRef.current) fileInputRef.current.value = '';
                          }}
                          aria-label="Remove selected file"
                          className="h-8 w-8 rounded-full hover:bg-white/10 flex items-center justify-center text-white/60 hover:text-white shrink-0 cursor-pointer"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <label className="shrink-0 flex items-center">
                  <span className="sr-only">Number of Shorts</span>
                  <select
                    aria-label="Number of Shorts"
                    value={requestedShorts}
                    onChange={(e) => setRequestedShorts(Number(e.target.value))}
                    className="rounded-full bg-white/[0.08] hover:bg-white/[0.14] border border-white/14 px-2.5 py-1 text-[11px] font-medium text-white/90 focus:outline-none focus:border-white/35 cursor-pointer"
                  >
                    <option value={1} className="bg-[#151814] text-white">1 Short</option>
                    <option value={2} className="bg-[#151814] text-white">2 Shorts</option>
                    <option value={3} className="bg-[#151814] text-white">3 Shorts</option>
                    <option value={4} className="bg-[#151814] text-white">4 Shorts</option>
                    <option value={5} className="bg-[#151814] text-white">5 Shorts</option>
                  </select>
                </label>
              </div>

              <div className="px-3.5 sm:px-4 pb-3.5 pt-2 flex items-center justify-between gap-2 sm:gap-3">
                <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    title="Upload MP4 or MOV video"
                    aria-label="Upload MP4 or MOV video"
                    className="h-9 w-9 sm:h-10 sm:w-10 rounded-full bg-white/[0.08] hover:bg-white/[0.15] border border-white/12 flex items-center justify-center text-white/90 transition-colors shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
                  >
                    <Plus className="w-4 h-4" />
                  </button>

                  <div className="inline-flex items-center rounded-full bg-white/[0.07] border border-white/12 p-1">
                    <button
                      type="button"
                      onClick={() => setInputMode('youtube')}
                      className={`px-2.5 sm:px-3 py-1 rounded-full text-[11px] sm:text-xs font-medium transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer ${
                        inputMode === 'youtube'
                          ? 'bg-white text-black'
                          : 'text-white/75 hover:text-white'
                      }`}
                    >
                      <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>YouTube Link</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setInputMode('upload')}
                      className={`px-2.5 sm:px-3 py-1 rounded-full text-[11px] sm:text-xs font-medium transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer ${
                        inputMode === 'upload'
                          ? 'bg-white text-black'
                          : 'text-white/75 hover:text-white'
                      }`}
                    >
                      <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Upload MP4</span>
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={
                    isSubmitting ||
                    (inputMode === 'youtube' ? !youtubeUrl.trim() : !selectedFile)
                  }
                  aria-label="Generate Viral Shorts"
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

            {/* Live Pipeline Execution & Downloads */}
            <AnimatePresence>
              {jobStatus && (
                <motion.section
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 8 }}
                  className="mt-7 w-full max-w-[680px] rounded-[24px] bg-[#141712]/94 border border-white/15 p-5 sm:p-6 text-white shadow-[0_20px_56px_rgba(18,26,16,0.28)]"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-mono text-white/55 tabular-nums">
                        Session · {jobStatus.job_id.slice(0, 8)}
                        {typeof jobStatus.elapsed_sec === 'number' && jobStatus.elapsed_sec > 0
                          ? ` · ${jobStatus.elapsed_sec.toFixed(1)}s`
                          : ''}
                      </p>
                      <h2 className="mt-1 font-display text-lg font-medium text-white">
                        {jobStatus.stage === 'ready'
                          ? 'Your Shorts are ready'
                          : jobStatus.stage === 'wiped'
                          ? 'Workspace wiped cleanly'
                          : 'Creating your vertical Shorts'}
                      </h2>
                    </div>

                    <div className="flex items-center gap-2">
                      {jobStatus.stage !== 'ready' &&
                        jobStatus.stage !== 'wiped' &&
                        jobStatus.stage !== 'failed' && (
                          <button
                            type="button"
                            onClick={handleCancelJob}
                            className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.08] hover:bg-red-500/20 border border-white/14 hover:border-red-500/40 px-3 py-1.5 text-xs font-medium text-white/80 hover:text-red-200 transition-colors cursor-pointer"
                            title="Cancel generation and restore credits"
                          >
                            <X className="w-3.5 h-3.5" />
                            <span>Cancel</span>
                          </button>
                        )}

                      {typeof jobStatus.self_destruct_remaining_sec === 'number' &&
                        jobStatus.stage === 'ready' && (
                          <div className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.08] border border-white/14 px-3 py-1.5 text-xs font-mono tabular-nums text-white/90">
                            <Clock className="w-3.5 h-3.5 text-[#F6E9A4]" />
                            <span>Auto-delete in {formatSec(jobStatus.self_destruct_remaining_sec)}</span>
                          </div>
                        )}
                    </div>
                  </div>

                  {jobStatus.stage !== 'wiped' && jobStatus.stage !== 'failed' && (
                    <div className="mt-5 grid grid-cols-3 sm:grid-cols-6 gap-2">
                      {PIPELINE_STEPS.map((st, idx) => {
                        const completed = idx < currentStepIdx || jobStatus.stage === 'ready';
                        const active = idx === currentStepIdx && jobStatus.stage !== 'ready';
                        return (
                          <div key={st.id} className="flex flex-col gap-1.5">
                            <div
                              className={`h-1 rounded-full transition-colors ${
                                completed
                                  ? 'bg-[#D9EC8C]'
                                  : active
                                  ? 'bg-white'
                                  : 'bg-white/18'
                              }`}
                            />
                            <span
                              className={`text-[11px] leading-tight truncate ${
                                completed || active ? 'text-white/95' : 'text-white/45'
                              }`}
                            >
                              {st.label}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <p className="mt-4 text-sm text-white/75">{jobStatus.message}</p>

                  {jobStatus.stage === 'ready' &&
                    jobStatus.clips &&
                    jobStatus.clips.length > 0 && (
                      <div className="mt-5 space-y-3">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <button
                            type="button"
                            onClick={handleDownloadZip}
                            className="inline-flex items-center gap-2 rounded-full bg-white text-black px-5 py-2.5 text-sm font-semibold hover:bg-neutral-200 transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <Download className="w-4 h-4" />
                            <span>Download All Shorts (.zip)</span>
                          </button>
                          <button
                            type="button"
                            onClick={handleManualWipe}
                            className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] px-4 py-2.5 text-xs font-medium text-white/85 hover:bg-white/[0.12] transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Clear Now</span>
                          </button>
                        </div>

                        <div className="divide-y divide-white/10 rounded-2xl border border-white/12 bg-black/40">
                          {jobStatus.clips.map((clip) => (
                            <div
                              key={clip.index}
                              className="flex items-center justify-between gap-4 px-4 py-3"
                            >
                              <div className="min-w-0">
                                <p className="text-sm font-medium text-white truncate">
                                  {clip.index}. {clip.title}
                                </p>
                                <p className="mt-0.5 text-xs text-white/55 font-mono tabular-nums">
                                  {formatSec(clip.start_sec)} – {formatSec(clip.end_sec)} ·{' '}
                                  {Math.round(clip.duration_sec)}s · 1080×1920
                                </p>
                              </div>
                              <a
                                href={`/api/jobs/${jobStatus.job_id}/download/clip/${clip.index}`}
                                download={clip.filename}
                                className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.08] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-white hover:text-black transition-colors shrink-0 whitespace-nowrap"
                              >
                                <Download className="w-3.5 h-3.5" />
                                <span>MP4</span>
                              </a>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                </motion.section>
              )}
            </AnimatePresence>

            {/* Product Demonstration Video — Zero Native Player Controls, Single Top-Right Mute/Unmute */}
            <section
              aria-label="Product demonstration video"
              className="mt-11 w-full max-w-[820px]"
            >
              <div className="relative w-full overflow-hidden rounded-[24px] border border-black/12 bg-[#141A12] shadow-[0_22px_60px_rgba(18,26,16,0.22)]">
                <video
                  ref={videoRef}
                  src="/assets/clipthat-demo.mp4"
                  poster="/assets/clipthat-demo-poster.jpg"
                  autoPlay
                  loop
                  muted={isMuted}
                  playsInline
                  preload="metadata"
                  controlsList="nodownload noplaybackrate noremoteplayback"
                  disablePictureInPicture
                  disableRemotePlayback
                  onContextMenu={(e) => e.preventDefault()}
                  className="block w-full h-auto select-none"
                />

                {/* Only Visible Control: Small Transparent Mute/Unmute Button in Top-Right */}
                <button
                  type="button"
                  onClick={handleToggleMute}
                  aria-label={isMuted ? 'Unmute demonstration video' : 'Mute demonstration video'}
                  className="absolute top-3 right-3 h-9 w-9 rounded-full bg-black/32 backdrop-blur-md border border-white/25 text-white hover:bg-black/48 transition-colors flex items-center justify-center cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
                >
                  {isMuted ? (
                    <VolumeX className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <Volume2 className="w-4 h-4" aria-hidden="true" />
                  )}
                </button>
              </div>

              {/* Manual Explanatory Carousel Below Video (Autoplay & Countdown Removed) */}
              <div className="mt-5 px-1">
                <div className="flex items-end justify-between gap-4">
                  <div className="min-w-0 max-w-xl">
                    <div className="flex items-center gap-2 text-xs font-mono text-white/75 tabular-nums">
                      <span>{currentSlide.step} / 03</span>
                    </div>

                    <AnimatePresence mode="popLayout" initial={false}>
                      <motion.div
                        key={currentSlide.id}
                        initial={{ opacity: 0, x: slideDirection > 0 ? 16 : -16 }}
                        animate={{ opacity: 1, x: 0 }}
                        exit={{ opacity: 0, x: slideDirection > 0 ? -16 : 16 }}
                        transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                      >
                        <h2 className="mt-1 font-display text-lg sm:text-xl font-medium text-white">
                          {currentSlide.title}
                        </h2>
                        <p className="mt-1 text-sm text-white/82 leading-relaxed">
                          {currentSlide.description}
                        </p>
                      </motion.div>
                    </AnimatePresence>
                  </div>

                  {/* Minimal Transparent Rounded Previous / Next Slide Controls */}
                  <div className="flex items-center gap-2 shrink-0 pb-1">
                    <button
                      type="button"
                      onClick={handlePrevSlide}
                      aria-label="Previous slide"
                      className="h-9 w-9 rounded-full border border-white/30 bg-white/10 text-white hover:bg-white/22 transition-colors flex items-center justify-center cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50"
                    >
                      <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={handleNextSlide}
                      aria-label="Next slide"
                      className="h-9 w-9 rounded-full border border-white/30 bg-white/10 text-white hover:bg-white/22 transition-colors flex items-center justify-center cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50"
                    >
                      <ChevronRight className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                {/* Clickable Static Slide Progress Indicators */}
                <div
                  className="mt-4 grid grid-cols-3 gap-3"
                  role="tablist"
                  aria-label="Showcase slides"
                >
                  {HERO_SLIDES.map((slide, idx) => {
                    const isActive = idx === activeSlide;
                    return (
                      <button
                        key={slide.id}
                        type="button"
                        role="tab"
                        aria-selected={isActive}
                        aria-label={`Show slide ${idx + 1}: ${slide.title}`}
                        onClick={() => jumpToSlide(idx)}
                        className="group py-2 text-left cursor-pointer focus-visible:outline-none"
                      >
                        <div className="h-[3px] w-full overflow-hidden rounded-full bg-white/30">
                          <div
                            className={`h-full w-full transition-colors duration-200 ${
                              isActive
                                ? 'bg-white'
                                : 'bg-transparent group-hover:bg-white/45'
                            }`}
                          />
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </section>
          </section>

          {/* Why Choose Us — Wheel-Style Staggered Cards (Desktop) & Swipeable Single Card (Mobile) */}
          <WhyChooseUsWheel />

          {/* Built for Every Frame — Collage Grid (Desktop) & Scroll-Linked Story (Mobile) */}
          <BrandCollageSection />
        </main>
      </div>

      {/* Stationary Sticky Reveal Footer Directly Behind Rounded Bottom Boundary */}
      <RevealFooter />

      {/* Pipeline Error Modal */}
      <AnimatePresence>
        {errorPopup && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-md p-4"
          >
            <motion.div
              initial={{ scale: 0.96, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.96, opacity: 0 }}
              className="w-full max-w-md rounded-3xl border border-white/15 bg-[#151814] p-6 text-white shadow-2xl"
            >
              <div className="flex items-start gap-3">
                <AlertTriangle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
                <div>
                  <h3 className="font-display text-lg font-medium text-red-300">
                    Unable to process video
                  </h3>
                  <p className="mt-2 text-sm text-white/80 leading-relaxed">{errorPopup}</p>
                </div>
              </div>
              <div className="mt-6 flex justify-end">
                <button
                  type="button"
                  onClick={() => setErrorPopup(null)}
                  className="rounded-full bg-white text-black px-5 py-2 text-sm font-semibold hover:bg-neutral-200 transition-colors cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
