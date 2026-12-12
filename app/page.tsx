'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowUp,
  Check,
  Clock,
  Coins,
  Download,
  FileVideo,
  Link2,
  Loader2,
  Menu,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { AdminHealthResponse, LiveJobStatus } from '@/src/shared/types';
import { WhyChooseUsWheel } from '@/src/components/WhyChooseUsWheel';
import { BrandCollageSection } from '@/src/components/BrandCollageSection';
import { RevealFooter } from '@/src/components/RevealFooter';

const SLIDE_DURATION_MS = 5000;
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
  const [activeView, setActiveView] = useState<'generator' | 'limits'>('generator');
  const [menuOpen, setMenuOpen] = useState(false);
  const [footerHeight, setFooterHeight] = useState(320);

  // Clean zero default for new users — no automatic starter bonus
  const [credits, setCredits] = useState<number>(0);

  const [inputMode, setInputMode] = useState<'youtube' | 'upload'>('youtube');
  const [youtubeUrl, setYoutubeUrl] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [jobId, setJobId] = useState<string | null>(null);
  const [jobStatus, setJobStatus] = useState<LiveJobStatus | null>(null);
  const [errorPopup, setErrorPopup] = useState<string | null>(null);

  const [adminHealth, setAdminHealth] = useState<AdminHealthResponse | null>(null);
  const [adminLoading, setAdminLoading] = useState(false);

  const [activeSlide, setActiveSlide] = useState(0);
  const [slideProgressKey, setSlideProgressKey] = useState(0);
  const [carouselPaused, setCarouselPaused] = useState(false);
  const [slideRemainingSec, setSlideRemainingSec] = useState(5);
  const slideElapsedRef = useRef(0);

  // Hydrate existing credit accounting without granting automatic starter credits
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(CREDITS_STORAGE_KEY);
      if (saved !== null && !Number.isNaN(Number(saved))) {
        setCredits(Math.max(0, Number(saved)));
      }
    } catch {
      // Ignore storage failures
    }
  }, []);

  const updateCredits = useCallback((nextVal: number) => {
    const clamped = Math.max(0, nextVal);
    setCredits(clamped);
    try {
      window.localStorage.setItem(CREDITS_STORAGE_KEY, String(clamped));
    } catch {
      // Ignore storage failures
    }
  }, []);

  // Auto-advancing explanatory slides below video demonstration
  useEffect(() => {
    if (carouselPaused) return;
    const tickMs = 100;
    const interval = window.setInterval(() => {
      slideElapsedRef.current += tickMs;
      const remaining = Math.max(1, Math.ceil((SLIDE_DURATION_MS - slideElapsedRef.current) / 1000));
      setSlideRemainingSec(remaining);
      if (slideElapsedRef.current >= SLIDE_DURATION_MS) {
        slideElapsedRef.current = 0;
        setSlideRemainingSec(5);
        setActiveSlide((prev) => (prev + 1) % HERO_SLIDES.length);
        setSlideProgressKey((k) => k + 1);
      }
    }, tickMs);
    return () => window.clearInterval(interval);
  }, [carouselPaused]);

  const jumpToSlide = (idx: number) => {
    slideElapsedRef.current = 0;
    setSlideRemainingSec(5);
    setActiveSlide(idx);
    setSlideProgressKey((k) => k + 1);
  };

  const loadAdminHealth = useCallback(async () => {
    setAdminLoading(true);
    try {
      const res = await fetch('/api/health/admin', { cache: 'no-store' });
      const parsed = await parseApiResponse<AdminHealthResponse>(res);
      if (parsed.ok && parsed.data) {
        setAdminHealth(parsed.data);
      } else {
        setErrorPopup(parsed.errorDetail || 'Unable to inspect system limits.');
      }
    } catch {
      setErrorPopup('Could not reach /api/health/admin.');
    } finally {
      setAdminLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activeView === 'limits') {
      void loadAdminHealth();
    }
  }, [activeView, loadAdminHealth]);

  // Poll active job status every 1s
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
        if (parsed.data.stage === 'failed') {
          setErrorPopup(parsed.data.error || parsed.data.message || 'Pipeline failed.');
          setJobId(null);
        } else if (parsed.data.stage === 'wiped' || parsed.data.wiped) {
          setJobId(null);
        }
      } catch {
        // Keep polling on transient network hiccup
      }
    };

    void poll();
    const timer = window.setInterval(() => void poll(), 1000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [jobId]);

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
          body: JSON.stringify({ url: youtubeUrl.trim() }),
        });
      } else {
        const form = new FormData();
        form.append('file', selectedFile as File);
        res = await fetch('/api/jobs/upload', {
          method: 'POST',
          body: form,
        });
      }

      const parsed = await parseApiResponse<{ job_id: string; stage: string; message: string }>(res);
      if (!parsed.ok || !parsed.data) {
        setErrorPopup(parsed.errorDetail || 'Failed to start job.');
        return;
      }

      if (credits > 0) {
        updateCredits(credits - 1);
      }
      setJobId(parsed.data.job_id);
      setJobStatus({
        job_id: parsed.data.job_id,
        stage: parsed.data.stage,
        message: parsed.data.message,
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

  const handleFooterNavigate = useCallback((view: 'generator' | 'limits', sectionId?: string) => {
    setActiveView(view);
    setMenuOpen(false);
    window.setTimeout(() => {
      if (sectionId) {
        document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth' });
      } else {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    }, 60);
  }, []);

  const currentSlide = HERO_SLIDES[activeSlide];
  const currentStepIdx = jobStatus ? getStepIndex(jobStatus.stage) : 0;

  return (
    <div className="relative min-h-screen">
      {/* Main Website Content Layer — Slides upward smoothly over fixed Reveal Footer */}
      <div
        style={{ marginBottom: `${footerHeight}px` }}
        className="sandy-canvas-base relative z-10 overflow-x-clip rounded-b-[32px] md:rounded-b-[44px] shadow-[0_28px_72px_rgba(16,32,64,0.34)]"
      >
        {/* Continuous Slowly Evolving Sandy Yellow -> Warm Beige -> Muted Green Layers */}
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden z-0">
          {/* Upper Hero Atmospheric Luminance Balance so Accent Gold & Crisp White Headline Pop Cleanly */}
          <div
            className="absolute inset-x-0 top-0 h-[860px]"
            style={{
              background:
                'radial-gradient(ellipse 90% 60% at 50% 24%, rgba(36, 48, 28, 0.34) 0%, rgba(56, 72, 42, 0.14) 52%, transparent 80%)',
            }}
          />
          <div
            className="sandy-orb-a absolute -top-36 -left-32 w-[900px] h-[900px] rounded-full blur-[130px]"
            style={{
              background:
                'radial-gradient(circle, rgba(235, 217, 134, 0.72) 0%, rgba(215, 206, 155, 0.35) 52%, transparent 75%)',
            }}
          />
          <div
            className="sandy-orb-b absolute top-[26%] -right-40 w-[960px] h-[960px] rounded-full blur-[140px]"
            style={{
              background:
                'radial-gradient(circle, rgba(84, 122, 68, 0.65) 0%, rgba(126, 154, 96, 0.34) 55%, transparent 78%)',
            }}
          />
          <div
            className="sandy-orb-a absolute top-[62%] -left-24 w-[880px] h-[880px] rounded-full blur-[135px]"
            style={{
              background:
                'radial-gradient(circle, rgba(218, 206, 158, 0.62) 0%, rgba(154, 174, 114, 0.34) 54%, transparent 78%)',
            }}
          />
          <div
            className="sandy-orb-b absolute bottom-0 right-[-10%] w-[820px] h-[720px] rounded-full blur-[120px]"
            style={{
              background:
                'radial-gradient(circle, rgba(232, 215, 136, 0.68) 0%, rgba(186, 189, 132, 0.25) 60%, transparent 80%)',
            }}
          />
          {/* Continuous Tactile Grain Overlay */}
          <div className="grain-texture absolute inset-0 opacity-45 mix-blend-overlay" />
        </div>

        {/* Frosted Translucent Glass Navbar */}
        <header className="sticky top-4 z-40 px-4 pt-1">
          <div className="mx-auto max-w-[820px]">
            <nav
              aria-label="Primary Navigation"
              className="h-16 rounded-full bg-[#FAF6EA]/58 backdrop-blur-2xl border border-[#141A12]/12 px-5 sm:px-6 flex items-center justify-between gap-4 shadow-[0_12px_36px_rgba(22,30,18,0.1)]"
            >
              {/* Untouched Original ClipThat PNG Logo */}
              <button
                type="button"
                onClick={() => handleFooterNavigate('generator')}
                aria-label="ClipThat Home"
                className="flex items-center py-1.5 pl-0.5 shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#141A12]/30 rounded-lg"
              >
                <img
                  src="/assets/clipthat-logo.png"
                  alt="ClipThat"
                  className="h-8 sm:h-9 w-auto object-contain block"
                />
              </button>

              {/* Right Controls: Clean Credits Balance (zero neon glow) + Plus + Menu */}
              <div className="flex items-center gap-2.5 shrink-0">
                <div className="flex items-center rounded-full border border-[#141A12]/14 bg-white/55 pl-3.5 pr-1.5 py-1.5 gap-2">
                  <Coins className="w-4 h-4 text-[#141A12] shrink-0" aria-hidden="true" />
                  <span className="font-mono text-xs font-semibold tabular-nums text-[#141A12] whitespace-nowrap">
                    {credits}
                  </span>
                  <button
                    type="button"
                    aria-label="Credits"
                    className="h-7 w-7 rounded-full bg-[#141A12] text-white hover:bg-[#2a3326] transition-colors flex items-center justify-center shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#141A12]/40"
                  >
                    <Plus className="w-3.5 h-3.5 stroke-[2.2]" />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setMenuOpen((o) => !o)}
                  aria-expanded={menuOpen}
                  aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
                  className="h-10 w-10 rounded-full flex items-center justify-center text-[#141A12] hover:bg-black/[0.06] transition-colors shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#141A12]/30"
                >
                  {menuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
                </button>
              </div>
            </nav>

            {/* Dropdown Navigation Menu */}
            <AnimatePresence>
              {menuOpen && (
                <motion.div
                  initial={{ opacity: 0, y: -8, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -8, scale: 0.98 }}
                  transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                  className="mt-2.5 rounded-2xl bg-[#FAF6EA]/90 backdrop-blur-2xl border border-[#141A12]/12 p-2 shadow-[0_24px_60px_rgba(20,28,16,0.16)]"
                >
                  <div className="flex flex-col gap-1">
                    <button
                      type="button"
                      onClick={() => handleFooterNavigate('generator')}
                      className={`w-full text-left px-4 py-2.5 rounded-xl text-sm font-medium transition-colors flex items-center justify-between cursor-pointer ${
                        activeView === 'generator'
                          ? 'bg-[#141A12] text-white'
                          : 'text-[#141A12]/80 hover:text-[#141A12] hover:bg-black/[0.05]'
                      }`}
                    >
                      <span>Live Shorts Generator</span>
                      {activeView === 'generator' && <Check className="w-4 h-4" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleFooterNavigate('generator', 'why-choose-us')}
                      className="w-full text-left px-4 py-2.5 rounded-xl text-sm font-medium text-[#141A12]/80 hover:text-[#141A12] hover:bg-black/[0.05] transition-colors cursor-pointer"
                    >
                      Why Choose Us
                    </button>
                    <button
                      type="button"
                      onClick={() => handleFooterNavigate('generator', 'showcase')}
                      className="w-full text-left px-4 py-2.5 rounded-xl text-sm font-medium text-[#141A12]/80 hover:text-[#141A12] hover:bg-black/[0.05] transition-colors cursor-pointer"
                    >
                      Creator Showcase
                    </button>
                    <button
                      type="button"
                      onClick={() => handleFooterNavigate('limits')}
                      className={`w-full text-left px-4 py-2.5 rounded-xl text-sm font-medium transition-colors flex items-center justify-between cursor-pointer ${
                        activeView === 'limits'
                          ? 'bg-[#141A12] text-white'
                          : 'text-[#141A12]/80 hover:text-[#141A12] hover:bg-black/[0.05]'
                      }`}
                    >
                      <span>System Limits & Status</span>
                      {activeView === 'limits' && <Check className="w-4 h-4" />}
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </header>

        <main className="relative z-10 pt-12 sm:pt-16">
          {activeView === 'generator' ? (
            <>
              {/* Hero Section (Optimism Typography Hierarchy) */}
              <section className="mx-auto max-w-[1040px] px-4 sm:px-6 flex flex-col items-center">
                {/* Get Free Credits Pill — Consistent Coins Icon, No Popup */}
                <button
                  type="button"
                  className="mb-6 inline-flex items-center gap-2 rounded-full border border-white/25 bg-[#151A13]/82 px-4 py-1.5 text-xs font-medium text-white backdrop-blur-md transition-colors hover:bg-[#151A13] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
                >
                  <Coins className="w-3.5 h-3.5 text-white shrink-0" aria-hidden="true" />
                  <span className="whitespace-nowrap">Get free credits</span>
                </button>

                {/* Two-Line Hero Headline: Line 1 Accent + Line 2 Pure White */}
                <h1 className="font-display text-center font-medium tracking-[-0.028em] leading-[1.07] text-[clamp(2.35rem,5.4vw,4.35rem)] text-balance max-w-4xl drop-shadow-[0_2px_18px_rgba(20,28,16,0.16)]">
                  <span className="block text-[#FAF0B8]">Turn long form videos</span>
                  <span className="block text-white">into viral shorts</span>
                </h1>

                <p className="mt-4 max-w-xl text-center text-sm sm:text-base text-white/92 leading-relaxed font-normal drop-shadow-[0_1px_10px_rgba(20,28,16,0.18)]">
                  Automatically find interesting moments, generate vertical short clips, and add synchronized captions effortlessly.
                </p>

                {/* YouTube Link / MP4 Upload Input Composer (Preserved Functionality) */}
                <form
                  onSubmit={handleStartJob}
                  className="mt-8 w-full max-w-[680px] rounded-[26px] bg-[#151814]/92 backdrop-blur-xl border border-white/15 focus-within:border-white/35 shadow-[0_24px_70px_rgba(18,26,16,0.28)] transition-colors text-white"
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

                  <div className="px-5 pt-4 pb-2">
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

                  <div className="px-4 pb-3.5 pt-2 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2 min-w-0">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        title="Upload MP4 or MOV video"
                        aria-label="Upload MP4 or MOV video"
                        className="h-10 w-10 rounded-full bg-white/[0.08] hover:bg-white/[0.15] border border-white/12 flex items-center justify-center text-white/90 transition-colors shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
                      >
                        <Plus className="w-4 h-4" />
                      </button>

                      <div className="inline-flex items-center rounded-full bg-white/[0.07] border border-white/12 p-1">
                        <button
                          type="button"
                          onClick={() => setInputMode('youtube')}
                          className={`px-3 py-1 rounded-full text-xs font-medium transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer ${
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
                          className={`px-3 py-1 rounded-full text-xs font-medium transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer ${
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
                      className="h-10 w-10 rounded-full bg-white text-black hover:bg-neutral-200 disabled:bg-white/15 disabled:text-white/40 transition-colors flex items-center justify-center shrink-0 cursor-pointer disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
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
                      className="mt-7 w-full max-w-[680px] rounded-[24px] bg-[#141712]/94 backdrop-blur-xl border border-white/15 p-5 sm:p-6 text-white shadow-[0_24px_70px_rgba(18,26,16,0.28)]"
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

                        {typeof jobStatus.self_destruct_remaining_sec === 'number' &&
                          jobStatus.stage === 'ready' && (
                            <div className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.08] border border-white/14 px-3 py-1.5 text-xs font-mono tabular-nums text-white/90">
                              <Clock className="w-3.5 h-3.5 text-[#F6E9A4]" />
                              <span>Auto-delete in {formatSec(jobStatus.self_destruct_remaining_sec)}</span>
                            </div>
                          )}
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

                {/* Video Demonstration Section (Replaces 3 Images, Preserves Native Video Aspect Ratio) */}
                <section
                  aria-label="Product demonstration video"
                  onMouseEnter={() => setCarouselPaused(true)}
                  onMouseLeave={() => setCarouselPaused(false)}
                  className="mt-12 w-full max-w-[820px]"
                >
                  {/* Adaptive Video Frame — zero fixed height, zero cropping or stretching */}
                  <div className="w-full overflow-hidden rounded-[24px] border border-[#141A12]/12 bg-black/5 shadow-[0_26px_70px_rgba(18,26,16,0.22)]">
                    <video
                      src="/assets/aistudio/VID_20261212103543_46f0cd16.mp4"
                      autoPlay
                      loop
                      muted
                      playsInline
                      controls
                      className="block w-full h-auto"
                    />
                  </div>

                  {/* Preserved Explanatory Slides Below Demonstration Video */}
                  <div className="mt-5 px-1">
                    <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
                      <div className="max-w-xl">
                        <div className="flex items-center gap-2 text-xs font-mono text-[#141A12]/70 tabular-nums">
                          <span>{currentSlide.step} / 03</span>
                          <span aria-hidden="true">·</span>
                          <span>
                            {carouselPaused
                              ? 'Paused'
                              : `Next slide in ${slideRemainingSec}s`}
                          </span>
                        </div>
                        <h2 className="mt-1 font-display text-lg sm:text-xl font-medium text-[#141A12]">
                          {currentSlide.title}
                        </h2>
                        <p className="mt-1 text-sm text-[#141A12]/80 leading-relaxed">
                          {currentSlide.description}
                        </p>
                      </div>
                    </div>

                    {/* White Auto-Advancing Progress Lines Synced to Slide Duration */}
                    <div
                      className="mt-5 grid grid-cols-3 gap-3"
                      role="tablist"
                      aria-label="Showcase slides"
                    >
                      {HERO_SLIDES.map((slide, idx) => {
                        const isActive = idx === activeSlide;
                        const isDone = idx < activeSlide;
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
                            <div className="relative h-[3px] w-full overflow-hidden rounded-full bg-white/35">
                              {isActive ? (
                                <div
                                  key={`${slide.id}-${slideProgressKey}`}
                                  style={{ animationDuration: `${SLIDE_DURATION_MS}ms` }}
                                  className={`slide-progress-active h-full w-full bg-white ${
                                    carouselPaused ? 'slide-progress-paused' : ''
                                  }`}
                                />
                              ) : (
                                <div
                                  className={`h-full w-full transition-opacity ${
                                    isDone
                                      ? 'bg-white/75'
                                      : 'bg-transparent group-hover:bg-white/45'
                                  }`}
                                />
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </section>
              </section>

              {/* Why Choose Us — Wheel-Style Staggered Horizontal Arc */}
              <WhyChooseUsWheel />

              {/* Visual Brand Collage Section — Inspired by Sense AI */}
              <BrandCollageSection />
            </>
          ) : (
            /* System Limits & Operational Status View */
            <section className="mx-auto max-w-[780px] px-4 sm:px-6 pb-24 space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h1 className="font-display text-2xl sm:text-3xl font-medium tracking-[-0.025em] text-[#141A12]">
                    System Limits & Status
                  </h1>
                  <p className="mt-1 text-sm text-[#141A12]/75">
                    Live processing capacity, safety guards, and service health.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={loadAdminHealth}
                  disabled={adminLoading}
                  className="inline-flex items-center gap-2 rounded-full border border-[#141A12]/15 bg-white/60 px-4 py-2 text-xs font-medium text-[#141A12] hover:bg-white/85 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${adminLoading ? 'animate-spin' : ''}`} />
                  <span>Refresh Status</span>
                </button>
              </div>

              {adminHealth ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="rounded-2xl border border-[#141A12]/10 bg-[#FAF6EA]/80 backdrop-blur-md p-5">
                    <div className="flex items-center gap-2 text-xs text-[#141A12]/65">
                      <ShieldCheck className="w-4 h-4 text-[#3F6B36]" />
                      <span>Monthly Safety Limit</span>
                    </div>
                    <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-[#141A12]">
                      {adminHealth.safety_guard.monthly_jobs} /{' '}
                      {adminHealth.safety_guard.max_monthly_jobs}
                    </p>
                    <p className="mt-1 text-xs text-[#141A12]/60">
                      UTC Month {adminHealth.safety_guard.month} · Region {adminHealth.region}
                    </p>
                  </div>

                  <div className="rounded-2xl border border-[#141A12]/10 bg-[#FAF6EA]/80 backdrop-blur-md p-5">
                    <div className="flex items-center gap-2 text-xs text-[#141A12]/65">
                      <Coins className="w-4 h-4 text-[#3F6B36]" />
                      <span>Active Processing Slots</span>
                    </div>
                    <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-[#141A12]">
                      {adminHealth.safety_guard.active_fargate_tasks} /{' '}
                      {adminHealth.safety_guard.max_concurrent_tasks} active
                    </p>
                    <p className="mt-1 text-xs text-[#141A12]/60 font-mono tabular-nums">
                      Cookies: {adminHealth.cookies_configured ? 'Configured' : 'Missing'}
                    </p>
                  </div>

                  <div className="sm:col-span-2 rounded-2xl border border-[#141A12]/10 bg-[#FAF6EA]/80 backdrop-blur-md p-5 space-y-2 text-sm">
                    <p className="font-medium text-[#141A12]">Environment Check</p>
                    <p className="text-[#141A12]/75">
                      {adminHealth.missing_env_vars.length === 0
                        ? 'All required configuration keys are active.'
                        : `Missing variables: ${adminHealth.missing_env_vars.join(', ')}`}
                    </p>
                    {adminHealth.safety_guard.ecs_check_error && (
                      <p className="text-xs text-amber-800 font-mono">
                        Notice: {adminHealth.safety_guard.ecs_check_error}
                      </p>
                    )}
                  </div>
                </div>
              ) : (
                <div className="rounded-2xl border border-[#141A12]/10 bg-[#FAF6EA]/80 p-8 text-center text-sm text-[#141A12]/70">
                  {adminLoading ? 'Loading live system telemetry...' : 'No telemetry loaded yet.'}
                </div>
              )}
            </section>
          )}
        </main>
      </div>

      {/* Stationary Fixed Reveal Footer Positioned Behind Main Website */}
      <RevealFooter onHeightChange={setFooterHeight} onNavigateView={handleFooterNavigate} />

      {/* Pipeline Halted Error Modal */}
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
