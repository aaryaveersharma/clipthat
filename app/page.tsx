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
  Gift,
  Link2,
  Loader2,
  Menu,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { AdminHealthResponse, LiveJobStatus } from '@/src/shared/types';

const SLIDE_DURATION_MS = 5000;
const CREDITS_STORAGE_KEY = 'clipthat_credits_v1';
const BONUS_CLAIMED_KEY = 'clipthat_bonus_claimed_v1';

interface HeroSlide {
  id: string;
  step: string;
  title: string;
  description: string;
  src: string;
  alt: string;
}

const HERO_SLIDES: HeroSlide[] = [
  {
    id: 'paste-link',
    step: '01',
    title: 'Paste any YouTube link',
    description:
      'Drop a public YouTube link or upload an MP4/MOV up to 30 minutes. Zero sign-up friction and zero history saved.',
    src: '/assets/aistudio/file_00000000f5d082088aab8523fcb908e3_f05040d7.png',
    alt: 'Paste a YouTube link into ClipThat',
  },
  {
    id: 'long-to-shorts',
    step: '02',
    title: 'One long video into viral Shorts',
    description:
      'Ephemeral ARM64 AWS Fargate workers isolate up to five 30–59 second vertical 9:16 moments tailored for retention.',
    src: '/assets/aistudio/file_00000000c0c8820881825ee7474c63a5_4f6bd5e6.png',
    alt: 'Convert one long video into multiple viral Shorts',
  },
  {
    id: 'auto-captions',
    step: '03',
    title: 'Auto-burned dynamic captions',
    description:
      'Local faster-whisper timestamps burn crisp word-synced subtitles via FFmpeg before wiping temporary files.',
    src: '/assets/aistudio/file_000000001d5c8208856841eb28243790_a2695f9d.png',
    alt: 'Automatic vertical captions burned onto Shorts',
  },
];

const PIPELINE_STEPS = [
  { id: 'ecs_provisioning', label: 'Provisioning Worker' },
  { id: 'downloading_video', label: 'Fetching Video' },
  { id: 'transcribing', label: 'Whisper Speech' },
  { id: 'selecting_hooks', label: 'Viral Hooks' },
  { id: 'rendering_shorts', label: '9:16 Captions' },
  { id: 'ready', label: 'Ready' },
];

function getStepIndex(stage: string): number {
  if (stage === 'ecs_provisioning' || stage === 'booting_worker' || stage === 'initializing') return 0;
  if (stage === 'checking_duration' || stage === 'downloading_video' || stage === 'uploading_to_worker' || stage === 'uploaded') {
    return 1;
  }
  if (stage === 'transcribing') return 2;
  if (stage === 'selecting_hooks') return 3;
  if (stage === 'rendering_shorts') return 4;
  if (stage === 'ready') return 5;
  return 0;
}

function formatSec(totalSec: number): string {
  const m = Math.floor(totalSec / 60);
  const s = Math.floor(totalSec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

async function parseApiResponse<T>(res: Response): Promise<{ ok: boolean; status: number; data: T | null; errorDetail: string }> {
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
  const [creditsModalOpen, setCreditsModalOpen] = useState(false);

  const [credits, setCredits] = useState<number>(15);
  const [bonusClaimed, setBonusClaimed] = useState<boolean>(false);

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

  // Hydrate credits from localStorage safely
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(CREDITS_STORAGE_KEY);
      if (saved !== null && !Number.isNaN(Number(saved))) {
        setCredits(Math.max(0, Number(saved)));
      }
      setBonusClaimed(window.localStorage.getItem(BONUS_CLAIMED_KEY) === '1');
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

  // Auto-sliding showcase synced with visible countdown & white progress bars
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

  // Poll active Fargate job status every 2.5 seconds
  useEffect(() => {
    if (!jobId) return;
    let cancelled = false;

    const poll = async () => {
      try {
        const res = await fetch(`/api/jobs/${jobId}`, { cache: 'no-store' });
        const parsed = await parseApiResponse<LiveJobStatus>(res);
        if (cancelled) return;
        if (!parsed.ok || !parsed.data) {
          setErrorPopup(parsed.errorDetail || 'Unable to poll job status.');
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
        if (!cancelled) {
          // Keep polling quietly on single transient browser hiccup
        }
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

    if (credits <= 0) {
      setCreditsModalOpen(true);
      return;
    }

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
        setErrorPopup(parsed.errorDetail || 'Failed to start Fargate job.');
        return;
      }

      updateCredits(credits - 1);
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

  const handleClaimFreeCredits = () => {
    if (bonusClaimed) return;
    updateCredits(credits + 10);
    setBonusClaimed(true);
    try {
      window.localStorage.setItem(BONUS_CLAIMED_KEY, '1');
    } catch {
      // Ignore storage failures
    }
    setCreditsModalOpen(false);
  };

  const currentSlide = HERO_SLIDES[activeSlide];
  const currentStepIdx = jobStatus ? getStepIndex(jobStatus.stage) : 0;

  return (
    <div className="relative min-h-screen bg-black text-white overflow-x-hidden">
      {/* Vello-inspired Black Monochrome Aurora Top Gradient */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 top-0 h-[560px] overflow-hidden z-0"
      >
        <div
          className="aurora-layer-left absolute -top-44 left-1/2 -translate-x-[68%] w-[920px] h-[520px] rounded-full blur-[95px]"
          style={{
            background:
              'radial-gradient(ellipse at 50% 45%, rgba(255,255,255,0.14) 0%, rgba(180,180,196,0.06) 42%, rgba(0,0,0,0) 74%)',
          }}
        />
        <div
          className="aurora-layer-right absolute -top-36 left-1/2 -translate-x-[22%] w-[860px] h-[480px] rounded-full blur-[110px]"
          style={{
            background:
              'radial-gradient(ellipse at 50% 40%, rgba(226,226,238,0.12) 0%, rgba(110,110,128,0.05) 45%, rgba(0,0,0,0) 75%)',
          }}
        />
        <div
          className="aurora-layer-sheen absolute inset-x-0 top-0 h-[380px]"
          style={{
            background:
              'linear-gradient(180deg, rgba(255,255,255,0.055) 0%, rgba(25,25,30,0.35) 38%, rgba(0,0,0,0) 100%)',
          }}
        />
        <div
          className="absolute inset-x-0 bottom-0 h-44"
          style={{
            background: 'linear-gradient(180deg, rgba(0,0,0,0) 0%, #000000 100%)',
          }}
        />
      </div>

      {/* August-style Centered Pill Navbar */}
      <header className="sticky top-4 z-40 px-4 pt-1">
        <div className="mx-auto max-w-[780px]">
          <nav
            aria-label="Primary Navigation"
            className="h-14 rounded-full bg-[#131317]/82 backdrop-blur-2xl border border-white/14 px-4 sm:px-6 flex items-center justify-between gap-4 shadow-[0_14px_45px_rgba(0,0,0,0.72)]"
          >
            {/* Brand: Dual-layer ClipThat Logo PNG (Colorful icon + White wordmark) */}
            <button
              type="button"
              onClick={() => {
                setActiveView('generator');
                setMenuOpen(false);
              }}
              aria-label="ClipThat Home"
              className="relative h-8 w-[124px] sm:w-[138px] overflow-hidden shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 rounded-md"
            >
              <span className="block relative h-full w-[173%] -left-[37%] pointer-events-none select-none">
                <img
                  src="/assets/aistudio/file_00000000a3f8821183ff922eeeb988f6_39daa8c4.png"
                  alt="ClipThat"
                  referrerPolicy="no-referrer"
                  style={{ clipPath: 'inset(0 65.5% 0 0)' }}
                  className="absolute inset-0 h-full w-full object-contain"
                />
                <img
                  src="/assets/aistudio/file_00000000a3f8821183ff922eeeb988f6_39daa8c4.png"
                  alt=""
                  aria-hidden="true"
                  referrerPolicy="no-referrer"
                  style={{
                    clipPath: 'inset(0 0 0 34.5%)',
                    filter: 'brightness(0) invert(1)',
                  }}
                  className="absolute inset-0 h-full w-full object-contain"
                />
              </span>
            </button>

            {/* Right controls: Neon Credits Pill + Plus button + Menu trigger */}
            <div className="flex items-center gap-2.5 shrink-0">
              <div className="flex items-center rounded-full border border-[#9EFF00]/40 bg-[#9EFF00]/10 pl-3 pr-1 py-1 gap-2 shadow-[0_0_24px_rgba(158,255,0,0.16)]">
                <Coins className="w-3.5 h-3.5 text-[#B8FF3B] shrink-0" aria-hidden="true" />
                <span className="font-mono text-xs font-semibold tabular-nums text-[#C8FF66] whitespace-nowrap">
                  {credits}
                </span>
                <button
                  type="button"
                  onClick={() => setCreditsModalOpen(true)}
                  title="Get credits"
                  aria-label="Get credits"
                  className="h-6 w-6 rounded-full bg-[#9EFF00] text-black hover:bg-[#b8ff42] transition-colors flex items-center justify-center shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9EFF00]"
                >
                  <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                </button>
              </div>

              <button
                type="button"
                onClick={() => setMenuOpen((o) => !o)}
                aria-expanded={menuOpen}
                aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
                className="h-10 w-10 rounded-full flex items-center justify-center text-white/85 hover:text-white hover:bg-white/10 transition-colors shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
              >
                {menuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
              </button>
            </div>
          </nav>

          {/* Dropdown Navigation Drawer */}
          <AnimatePresence>
            {menuOpen && (
              <motion.div
                initial={{ opacity: 0, y: -8, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -8, scale: 0.98 }}
                transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                className="mt-2 rounded-2xl bg-[#131317]/95 backdrop-blur-2xl border border-white/14 p-2 shadow-[0_24px_60px_rgba(0,0,0,0.85)]"
              >
                <div className="flex flex-col gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveView('generator');
                      setMenuOpen(false);
                    }}
                    className={`w-full text-left px-4 py-2.5 rounded-xl text-sm font-medium transition-colors flex items-center justify-between cursor-pointer ${
                      activeView === 'generator'
                        ? 'bg-white/10 text-white'
                        : 'text-white/75 hover:text-white hover:bg-white/[0.05]'
                    }`}
                  >
                    <span>Live Shorts Generator</span>
                    {activeView === 'generator' && <Check className="w-4 h-4 text-[#B8FF3B]" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveView('limits');
                      setMenuOpen(false);
                    }}
                    className={`w-full text-left px-4 py-2.5 rounded-xl text-sm font-medium transition-colors flex items-center justify-between cursor-pointer ${
                      activeView === 'limits'
                        ? 'bg-white/10 text-white'
                        : 'text-white/75 hover:text-white hover:bg-white/[0.05]'
                    }`}
                  >
                    <span>System Limits & AWS Cost Audit</span>
                    {activeView === 'limits' && <Check className="w-4 h-4 text-[#B8FF3B]" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCreditsModalOpen(true);
                      setMenuOpen(false);
                    }}
                    className="w-full text-left px-4 py-2.5 rounded-xl text-sm font-medium text-[#C8FF66] hover:bg-[#9EFF00]/10 transition-colors flex items-center justify-between cursor-pointer"
                  >
                    <span>Get Free Credits</span>
                    <Gift className="w-4 h-4" />
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </header>

      <main className="relative z-10 mx-auto max-w-[1040px] px-4 sm:px-6 pt-12 sm:pt-16 pb-20">
        {activeView === 'generator' ? (
          <div className="flex flex-col items-center">
            {/* Floating Capsule Above Headline (Vello MCP Pill Style) */}
            <button
              type="button"
              onClick={() => setCreditsModalOpen(true)}
              className="group mb-6 inline-flex items-center gap-2 rounded-full border border-white/14 bg-white/[0.06] px-4 py-1.5 text-xs font-medium text-white/90 backdrop-blur-md transition-colors hover:bg-white/[0.12] hover:border-white/25 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#B8FF3B] shrink-0" aria-hidden="true" />
              <span className="whitespace-nowrap">Get free credits</span>
            </button>

            {/* Exact Two-Line Hero Headline */}
            <h1 className="font-display text-center font-semibold tracking-[-0.03em] leading-[1.07] text-white text-[clamp(2.25rem,5.4vw,4.15rem)] text-balance max-w-3xl">
              <span className="block">Turn long form videos</span>
              <span className="block">into viral shorts</span>
            </h1>

            <p className="mt-4 max-w-xl text-center text-sm sm:text-base text-white/65 leading-relaxed">
              Live ARM64 processing with word-level captions and automatic deletion after download.
            </p>

            {/* Gemini / AI Studio Style Input Composer */}
            <form
              onSubmit={handleStartJob}
              className="mt-8 w-full max-w-[680px] rounded-[26px] bg-[#141418]/95 border border-white/14 focus-within:border-white/30 shadow-[0_24px_80px_rgba(0,0,0,0.8)] transition-colors"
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
                    className="w-full bg-transparent text-base sm:text-[17px] text-white placeholder:text-white/40 focus:outline-none py-1.5"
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
                          <p className="text-xs font-mono text-white/50 tabular-nums">
                            {(selectedFile.size / (1024 * 1024)).toFixed(1)} MB
                          </p>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="text-left text-base text-white/45 hover:text-white/75 transition-colors cursor-pointer"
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
                    className="h-10 w-10 rounded-full bg-white/[0.06] hover:bg-white/[0.13] border border-white/10 flex items-center justify-center text-white/85 transition-colors shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
                  >
                    <Plus className="w-4 h-4" />
                  </button>

                  <div className="inline-flex items-center rounded-full bg-white/[0.05] border border-white/10 p-1">
                    <button
                      type="button"
                      onClick={() => setInputMode('youtube')}
                      className={`px-3 py-1 rounded-full text-xs font-medium transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer ${
                        inputMode === 'youtube'
                          ? 'bg-white text-black'
                          : 'text-white/65 hover:text-white'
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
                          : 'text-white/65 hover:text-white'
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
                  className="h-10 w-10 rounded-full bg-white text-black hover:bg-neutral-200 disabled:bg-white/12 disabled:text-white/35 transition-colors flex items-center justify-center shrink-0 cursor-pointer disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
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
                  className="mt-7 w-full max-w-[680px] rounded-[24px] bg-[#0e0e12] border border-white/12 p-5 sm:p-6"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-mono text-white/50 tabular-nums">
                        Live Session · {jobStatus.job_id.slice(0, 8)}
                        {typeof jobStatus.elapsed_sec === 'number' && jobStatus.elapsed_sec > 0
                          ? ` · ${jobStatus.elapsed_sec.toFixed(1)}s`
                          : ''}
                      </p>
                      <h2 className="mt-1 font-display text-lg font-semibold text-white">
                        {jobStatus.stage === 'ready'
                          ? 'Your Shorts are ready'
                          : jobStatus.stage === 'wiped'
                          ? 'Workspace wiped cleanly'
                          : 'Generating vertical Shorts'}
                      </h2>
                    </div>

                    {typeof jobStatus.self_destruct_remaining_sec === 'number' &&
                      jobStatus.stage === 'ready' && (
                        <div className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.06] border border-white/12 px-3 py-1.5 text-xs font-mono tabular-nums text-white/85">
                          <Clock className="w-3.5 h-3.5 text-[#B8FF3B]" />
                          <span>Auto-delete in {formatSec(jobStatus.self_destruct_remaining_sec)}</span>
                        </div>
                      )}
                  </div>

                  {/* Step Indicator Strip */}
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
                                  ? 'bg-[#B8FF3B]'
                                  : active
                                  ? 'bg-white'
                                  : 'bg-white/15'
                              }`}
                            />
                            <span
                              className={`text-[11px] leading-tight truncate ${
                                completed || active ? 'text-white/90' : 'text-white/40'
                              }`}
                            >
                              {st.label}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <p className="mt-4 text-sm text-white/70">{jobStatus.message}</p>

                  {/* Cost Audit Summary */}
                  {jobStatus.cost_audit && (
                    <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono text-white/55 tabular-nums border-t border-white/10 pt-3">
                      <span>Runtime: {jobStatus.cost_audit.fargate_runtime_sec}s</span>
                      <span aria-hidden="true">·</span>
                      <span>Cost: ${jobStatus.cost_audit.total_usd.toFixed(5)}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {jobStatus.cost_audit.bedrock_model_id === 'local-fallback'
                          ? 'Hooks: Local density engine'
                          : 'Hooks: Bedrock Nova Lite'}
                      </span>
                    </div>
                  )}

                  {/* Clips & ZIP Download */}
                  {jobStatus.stage === 'ready' && jobStatus.clips && jobStatus.clips.length > 0 && (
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
                          className="inline-flex items-center gap-1.5 rounded-full border border-white/14 bg-white/[0.04] px-4 py-2.5 text-xs font-medium text-white/80 hover:bg-white/[0.1] transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Wipe Now</span>
                        </button>
                      </div>

                      <div className="divide-y divide-white/10 rounded-2xl border border-white/10 bg-black/50">
                        {jobStatus.clips.map((clip) => (
                          <div
                            key={clip.index}
                            className="flex items-center justify-between gap-4 px-4 py-3"
                          >
                            <div className="min-w-0">
                              <p className="text-sm font-medium text-white truncate">
                                {clip.index}. {clip.title}
                              </p>
                              <p className="mt-0.5 text-xs text-white/50 font-mono tabular-nums">
                                {formatSec(clip.start_sec)} – {formatSec(clip.end_sec)} ·{' '}
                                {Math.round(clip.duration_sec)}s · 1080×1920
                              </p>
                            </div>
                            <a
                              href={`/api/jobs/${jobStatus.job_id}/download/clip/${clip.index}`}
                              download={clip.filename}
                              className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-white hover:text-black transition-colors shrink-0 whitespace-nowrap"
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

            {/* Vello-Inspired Auto-Sliding 3-Image Showcase */}
            <section
              aria-label="How ClipThat works"
              onMouseEnter={() => setCarouselPaused(true)}
              onMouseLeave={() => setCarouselPaused(false)}
              className="mt-12 w-full max-w-[820px]"
            >
              <div className="relative aspect-[16/10] w-full overflow-hidden rounded-[24px] border border-white/12 bg-[#0b0b0f] shadow-[0_28px_90px_rgba(0,0,0,0.85)]">
                <AnimatePresence mode="wait">
                  <motion.div
                    key={currentSlide.id}
                    initial={{ opacity: 0, x: 18 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -18 }}
                    transition={{ duration: 0.36, ease: [0.16, 1, 0.3, 1] }}
                    className="absolute inset-0"
                  >
                    <img
                      src={currentSlide.src}
                      alt={currentSlide.alt}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  </motion.div>
                </AnimatePresence>
              </div>

              {/* Below-Image Text + Next-Slide Countdown + 3 White Line Progress Indicators */}
              <div className="mt-5 px-1">
                <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
                  <div className="max-w-xl">
                    <div className="flex items-center gap-2 text-xs font-mono text-white/50 tabular-nums">
                      <span>{currentSlide.step} / 03</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {carouselPaused
                          ? 'Paused'
                          : `Next slide in ${slideRemainingSec}s`}
                      </span>
                    </div>
                    <h2 className="mt-1 font-display text-lg sm:text-xl font-semibold text-white">
                      {currentSlide.title}
                    </h2>
                    <p className="mt-1 text-sm text-white/60 leading-relaxed">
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
                        <div className="relative h-[3px] w-full overflow-hidden rounded-full bg-white/18">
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
                                isDone ? 'bg-white/60' : 'bg-transparent group-hover:bg-white/25'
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
          </div>
        ) : (
          /* System Limits & AWS Cost Audit View */
          <section className="mx-auto max-w-[780px] space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h1 className="font-display text-2xl sm:text-3xl font-semibold text-white">
                  System Limits & Cost Audit
                </h1>
                <p className="mt-1 text-sm text-white/60">
                  Live AWS ECS Fargate safety guards and per-video credit usage tracking.
                </p>
              </div>
              <button
                type="button"
                onClick={loadAdminHealth}
                disabled={adminLoading}
                className="inline-flex items-center gap-2 rounded-full border border-white/14 bg-white/[0.06] px-4 py-2 text-xs font-medium text-white hover:bg-white/[0.12] transition-colors cursor-pointer whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${adminLoading ? 'animate-spin' : ''}`} />
                <span>Refresh Status</span>
              </button>
            </div>

            {adminHealth ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="rounded-2xl border border-white/12 bg-[#0e0e12] p-5">
                  <div className="flex items-center gap-2 text-xs text-white/55">
                    <ShieldCheck className="w-4 h-4 text-[#B8FF3B]" />
                    <span>Monthly Job Circuit Breaker</span>
                  </div>
                  <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-white">
                    {adminHealth.safety_guard.monthly_jobs} /{' '}
                    {adminHealth.safety_guard.max_monthly_jobs}
                  </p>
                  <p className="mt-1 text-xs text-white/50">
                    UTC Month {adminHealth.safety_guard.month} · Region {adminHealth.region}
                  </p>
                </div>

                <div className="rounded-2xl border border-white/12 bg-[#0e0e12] p-5">
                  <div className="flex items-center gap-2 text-xs text-white/55">
                    <Coins className="w-4 h-4 text-[#B8FF3B]" />
                    <span>Active Workers & Cost Cap</span>
                  </div>
                  <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-white">
                    {adminHealth.safety_guard.active_fargate_tasks} /{' '}
                    {adminHealth.safety_guard.max_concurrent_tasks} active
                  </p>
                  <p className="mt-1 text-xs text-white/50 font-mono tabular-nums">
                    Target cap: ${adminHealth.cost_audit.target_usd_per_30m_video.toFixed(4)}/video ·
                    Cookies: {adminHealth.cookies_configured ? 'Loaded' : 'Missing'}
                  </p>
                </div>

                <div className="sm:col-span-2 rounded-2xl border border-white/12 bg-[#0e0e12] p-5 space-y-2 text-sm">
                  <p className="font-medium text-white">Environment Verification</p>
                  <p className="text-white/65">
                    {adminHealth.missing_env_vars.length === 0
                      ? 'All required AWS ECS environment variables are configured cleanly.'
                      : `Missing variables: ${adminHealth.missing_env_vars.join(', ')}`}
                  </p>
                  {adminHealth.safety_guard.ecs_check_error && (
                    <p className="text-xs text-amber-300 font-mono">
                      ECS notice: {adminHealth.safety_guard.ecs_check_error}
                    </p>
                  )}
                </div>
              </div>
            ) : (
              <div className="rounded-2xl border border-white/12 bg-[#0e0e12] p-8 text-center text-sm text-white/60">
                {adminLoading ? 'Loading live AWS telemetry...' : 'No telemetry loaded yet.'}
              </div>
            )}
          </section>
        )}
      </main>

      {/* Pipeline Halted Error Modal */}
      <AnimatePresence>
        {errorPopup && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-md p-4"
          >
            <motion.div
              initial={{ scale: 0.96, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.96, opacity: 0 }}
              className="w-full max-w-md rounded-3xl border border-white/15 bg-[#121216] p-6 shadow-2xl"
            >
              <div className="flex items-start gap-3">
                <AlertTriangle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
                <div>
                  <h3 className="font-display text-lg font-semibold text-red-300">
                    Pipeline Halted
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

      {/* Get Free Credits Modal */}
      <AnimatePresence>
        {creditsModalOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-md p-4"
          >
            <motion.div
              initial={{ scale: 0.96, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.96, opacity: 0 }}
              className="w-full max-w-md rounded-3xl border border-white/15 bg-[#121216] p-6 shadow-2xl"
            >
              <div className="flex items-center justify-between">
                <div className="inline-flex items-center gap-2 text-[#C8FF66]">
                  <Coins className="w-5 h-5" />
                  <h3 className="font-display text-lg font-semibold text-white">
                    ClipThat Credits
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setCreditsModalOpen(false)}
                  aria-label="Close credits modal"
                  className="h-8 w-8 rounded-full hover:bg-white/10 flex items-center justify-center text-white/60 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <p className="mt-3 text-sm text-white/70 leading-relaxed">
                Each full video run uses 1 credit and produces up to 5 captioned vertical Shorts.
                Current balance:{' '}
                <span className="font-mono font-semibold text-[#C8FF66] tabular-nums">
                  {credits} credits
                </span>
                .
              </p>

              <div className="mt-5 flex flex-wrap items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setCreditsModalOpen(false)}
                  className="rounded-full border border-white/14 px-4 py-2 text-xs font-medium text-white/80 hover:bg-white/[0.08] cursor-pointer"
                >
                  Close
                </button>
                <button
                  type="button"
                  disabled={bonusClaimed}
                  onClick={handleClaimFreeCredits}
                  className="inline-flex items-center gap-2 rounded-full bg-[#9EFF00] text-black px-5 py-2 text-xs font-semibold hover:bg-[#b8ff42] disabled:bg-white/15 disabled:text-white/40 transition-colors cursor-pointer disabled:cursor-not-allowed"
                >
                  <Gift className="w-3.5 h-3.5" />
                  <span>{bonusClaimed ? 'Starter Bonus Claimed' : 'Claim +10 Free Credits'}</span>
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
