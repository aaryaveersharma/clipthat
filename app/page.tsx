'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Coins,
  Link2,
  Menu,
  Plus,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { savePendingUrl, useAuth } from '@/src/components/AuthProvider';
import { AuthFormCard } from '@/src/components/AuthFormCard';
import { UserAvatar } from '@/src/components/UserAvatar';
import { WhyChooseUsWheel } from '@/src/components/WhyChooseUsWheel';
import { BrandCollageSection } from '@/src/components/BrandCollageSection';
import { RevealFooter } from '@/src/components/RevealFooter';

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
      'Drop any public YouTube video up to 30 minutes. Sign in once to configure clip count, captions, and subject framing.',
  },
  {
    id: 'long-to-shorts',
    step: '02',
    title: 'One long video into viral Shorts',
    description:
      'Automatically discover standout highlights and isolate up to five 30–59 second vertical 9:16 moments with tracked framing.',
  },
  {
    id: 'auto-captions',
    step: '03',
    title: 'Custom colors, fonts & burned captions',
    description:
      'Choose subtitle colors, typography, and placement rendered straight into every crisp exported 1080×1920 MP4.',
  },
];

export default function ClipThatHomePage() {
  const router = useRouter();
  const { user } = useAuth();

  const [menuOpen, setMenuOpen] = useState(false);
  const [youtubeUrl, setYoutubeUrl] = useState('');
  const [errorPopup, setErrorPopup] = useState<string | null>(null);
  const [clipperAuthOpen, setClipperAuthOpen] = useState(false);

  const [activeSlide, setActiveSlide] = useState(0);
  const [slideDirection, setSlideDirection] = useState(1);

  const [isMuted, setIsMuted] = useState(true);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const urlInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.muted = isMuted;
    }
  }, [isMuted]);

  const handleToggleMute = () => setIsMuted((prev) => !prev);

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

  const handleHeroSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = youtubeUrl.trim();
    if (!trimmed) {
      setErrorPopup('Paste a valid YouTube link first.');
      return;
    }

    try {
      const parsed = new URL(trimmed);
      const host = parsed.hostname.toLowerCase();
      if (!['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be'].includes(host)) {
        setErrorPopup('Please enter a valid youtube.com or youtu.be URL.');
        return;
      }
    } catch {
      setErrorPopup('Please enter a valid YouTube link starting with https://.');
      return;
    }

    savePendingUrl(trimmed);
    const destDashboard = `/dashboard?url=${encodeURIComponent(trimmed)}`;
    if (user) {
      router.push(destDashboard);
    } else {
      router.push(`/auth?next=/dashboard&url=${encodeURIComponent(trimmed)}`);
    }
  };

  const handleGetFreeCredits = () => {
    if (user) {
      router.push('/clipper-hub');
      return;
    }
    setClipperAuthOpen(true);
  };

  const handlePlusClick = async () => {
    if (navigator.clipboard?.readText) {
      try {
        const clipText = (await navigator.clipboard.readText()).trim();
        if (clipText.includes('youtube.com') || clipText.includes('youtu.be')) {
          setYoutubeUrl(clipText);
          return;
        }
      } catch {
        // Fallback to focusing input cleanly
      }
    }
    urlInputRef.current?.focus();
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

  return (
    <div className="relative bg-[#3378E6] overflow-x-clip">
      {/* Main Website Content Layer — Scrolls smoothly above sticky Reveal Footer */}
      <div className="sandy-canvas-base relative z-10 overflow-x-clip rounded-b-[28px] md:rounded-b-[44px] shadow-[0_20px_50px_rgba(12,26,58,0.28)]">
        {/* Lightweight GPU-only Hero Drift + Pre-rendered Grain Tile */}
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden z-0">
          <div className="hero-ambient-layer absolute inset-x-0 top-0 h-[560px]" />
          <div className="grain-texture absolute inset-0 opacity-32" />
        </div>

        {/* Slim White Glass Navbar — Top credit counter removed; Menu dropdown positioned absolutely to overlay without shifting layout */}
        <header className="sticky top-3.5 z-40 px-4">
          <div className="relative mx-auto max-w-[820px]">
            <nav
              aria-label="Primary Navigation"
              className="h-12 sm:h-[52px] rounded-full bg-white/75 backdrop-blur-md border border-white/65 px-4 sm:px-5 flex items-center justify-between gap-3 shadow-[0_8px_28px_rgba(20,30,18,0.08)]"
            >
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

              <div className="flex items-center gap-2 shrink-0">
                {user ? (
                  <Link
                    href="/dashboard"
                    className="inline-flex items-center gap-2 rounded-full bg-[#141A12] text-white pl-1.5 pr-3 py-1 text-xs font-medium hover:bg-[#232b20] transition-colors whitespace-nowrap"
                  >
                    <UserAvatar user={user} size="sm" tone="dark" />
                    <span>Dashboard</span>
                  </Link>
                ) : (
                  <Link
                    href="/auth"
                    className="h-8 inline-flex items-center rounded-full bg-[#141A12] text-white px-3.5 text-xs font-medium hover:bg-[#273023] transition-colors whitespace-nowrap"
                  >
                    Sign in
                  </Link>
                )}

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

            {/* Fixed-Overlay Backdrop + Overlay Dropdown Menu — Never pushes hero content downward */}
            <AnimatePresence>
              {menuOpen && (
                <>
                  <div
                    aria-hidden="true"
                    onClick={() => setMenuOpen(false)}
                    className="fixed inset-0 z-30 bg-black/15"
                  />
                  <motion.div
                    initial={{ opacity: 0, y: -10, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: -10, scale: 0.98 }}
                    transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                    className="absolute inset-x-0 top-full z-50 mt-2 rounded-2xl bg-[#141812]/96 backdrop-blur-lg border border-white/15 p-2 text-white shadow-[0_24px_60px_rgba(12,18,12,0.38)]"
                  >
                    <div className="flex flex-col gap-1">
                      <Link
                        href={user ? '/dashboard' : '/auth?next=/dashboard'}
                        onClick={() => setMenuOpen(false)}
                        className="w-full text-left px-4 py-2.5 rounded-xl text-sm font-medium bg-white text-black hover:bg-neutral-200 transition-colors flex items-center justify-between min-h-[44px]"
                      >
                        <span>{user ? 'Open Dashboard' : 'Get Started / Sign In'}</span>
                        <ArrowUp className="w-4 h-4 rotate-45" />
                      </Link>
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          handleGetFreeCredits();
                        }}
                        className="w-full text-left px-4 py-2.5 rounded-xl text-sm font-medium text-white/90 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer min-h-[44px]"
                      >
                        Clipper Hub · Get Free Credits
                      </button>
                      <Link
                        href="/buy-tokens"
                        onClick={() => setMenuOpen(false)}
                        className="w-full text-left px-4 py-2.5 rounded-xl text-sm font-medium text-white/90 hover:text-white hover:bg-white/[0.08] transition-colors min-h-[44px] flex items-center"
                      >
                        Buy Tokens
                      </Link>
                      <button
                        type="button"
                        onClick={() => scrollToSection('why-choose-us')}
                        className="w-full text-left px-4 py-2.5 rounded-xl text-sm font-medium text-white/80 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer min-h-[44px]"
                      >
                        Why Choose Us
                      </button>
                      <button
                        type="button"
                        onClick={() => scrollToSection('showcase')}
                        className="w-full text-left px-4 py-2.5 rounded-xl text-sm font-medium text-white/80 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer min-h-[44px]"
                      >
                        Built for Every Frame
                      </button>
                    </div>
                  </motion.div>
                </>
              )}
            </AnimatePresence>
          </div>
        </header>

        <main className="relative z-10 pt-11 sm:pt-14">
          {/* Hero Section (Optimism Typography Hierarchy) */}
          <section className="mx-auto max-w-[1040px] px-4 sm:px-6 flex flex-col items-center">
            {/* Get Free Credits Pill -> Opens Auth Modal targeting /clipper-hub */}
            <button
              type="button"
              onClick={handleGetFreeCredits}
              className="mb-6 inline-flex items-center gap-2 rounded-full border border-white/30 bg-[#151A13]/82 px-4 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#151A13] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
            >
              <Coins className="w-3.5 h-3.5 text-white shrink-0" aria-hidden="true" />
              <span className="whitespace-nowrap">Get free credits</span>
            </button>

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

            {/* Preserved YouTube URL Composer — Redirects via Auth to Dashboard with Link Pre-Populated */}
            <form
              onSubmit={handleHeroSubmit}
              className="mt-8 w-full max-w-[680px] rounded-[26px] bg-[#151814]/94 border border-white/15 focus-within:border-white/35 shadow-[0_20px_56px_rgba(18,26,16,0.26)] transition-colors text-white"
            >
              <div className="px-4 sm:px-5 pt-4 pb-2 flex items-center gap-2">
                <input
                  ref={urlInputRef}
                  type="url"
                  value={youtubeUrl}
                  onChange={(e) => setYoutubeUrl(e.target.value)}
                  placeholder="Paste a YouTube link"
                  aria-label="Paste a YouTube link"
                  className="w-full bg-transparent text-base sm:text-[17px] text-white placeholder:text-white/45 focus:outline-none py-1.5"
                />
              </div>

              <div className="px-3.5 sm:px-4 pb-3.5 pt-2 flex items-center justify-between gap-2 sm:gap-3">
                <div className="flex items-center gap-2 min-w-0">
                  <button
                    type="button"
                    onClick={handlePlusClick}
                    title="Paste link from clipboard"
                    aria-label="Paste YouTube link"
                    className="h-9 w-9 sm:h-10 sm:w-10 rounded-full bg-white/[0.08] hover:bg-white/[0.15] border border-white/12 flex items-center justify-center text-white/90 transition-colors shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
                  >
                    <Plus className="w-4 h-4" />
                  </button>

                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-white/75 whitespace-nowrap">
                    <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>YouTube URL</span>
                  </span>
                </div>

                <button
                  type="submit"
                  disabled={!youtubeUrl.trim()}
                  aria-label="Continue with YouTube link"
                  className="h-9 w-9 sm:h-10 sm:w-10 rounded-full bg-white text-black hover:bg-neutral-200 disabled:bg-white/15 disabled:text-white/40 transition-colors flex items-center justify-center shrink-0 cursor-pointer disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                >
                  <ArrowUp className="w-4 h-4 stroke-[2.2]" />
                </button>
              </div>
            </form>

            {/* Product Demonstration Video */}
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

              {/* Manual Explanatory Carousel Below Video */}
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

          <WhyChooseUsWheel />
          <BrandCollageSection />
        </main>
      </div>

      <RevealFooter />

      {/* Get Free Credits -> Pure-Black Auth Modal Redirecting to Clipper Hub */}
      <AnimatePresence>
        {clipperAuthOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Clipper Hub Sign In"
          >
            <div className="relative w-full max-w-[420px]">
              <button
                type="button"
                onClick={() => setClipperAuthOpen(false)}
                aria-label="Close authentication modal"
                className="absolute right-3 top-3 z-10 h-9 w-9 rounded-full bg-white/10 text-white hover:bg-white/20 flex items-center justify-center transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
              <AuthFormCard
                nextPath="/clipper-hub"
                headingOverride="Join Clipper Hub"
                subheadingOverride="Authenticate to open Clipper Hub, claim your creator ID, and earn up to 50 promotional credits."
                onSuccess={() => setClipperAuthOpen(false)}
              />
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* URL Validation Alert Modal */}
      <AnimatePresence>
        {errorPopup && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-md p-4"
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
                    Check your YouTube URL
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
