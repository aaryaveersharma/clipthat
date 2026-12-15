'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Play } from 'lucide-react';
import { BrandLogo } from '@/src/components/BrandLogo';

interface StoryPoint {
  title: string;
  description: string;
}

const MOBILE_STORY_POINTS: StoryPoint[] = [
  {
    title: 'Every Moment Matters',
    description: 'Find interesting moments hidden inside long-form videos.',
  },
  {
    title: 'Clips That Fit',
    description: 'Transform selected moments into vertical short-form videos.',
  },
  {
    title: 'Captions That Connect',
    description: 'Add synchronised, engaging captions to make content easier to follow.',
  },
  {
    title: 'Less Editing, More Creating',
    description: 'Spend less time manually editing and more time publishing content.',
  },
  {
    title: 'Ready for Every Platform',
    description: 'Create vertical content designed for modern short-form platforms.',
  },
];

export function BrandCollageSection() {
  const mobileStoryRef = useRef<HTMLDivElement | null>(null);
  const progressBarRef = useRef<HTMLDivElement | null>(null);
  const [activePointIdx, setActivePointIdx] = useState(0);

  // Scroll-linked mobile story progress bar synced to exact dot positions without per-pixel React re-renders
  useEffect(() => {
    const container = mobileStoryRef.current;
    if (!container) return;

    let rafId: number | null = null;

    const updateProgress = () => {
      rafId = null;
      const el = mobileStoryRef.current;
      const bar = progressBarRef.current;
      if (!el || !bar || el.offsetParent === null) return;

      const items = el.querySelectorAll('li');
      if (!items.length) return;

      const vh = window.innerHeight || 800;
      const readingY = vh * 0.66;
      const firstTop = items[0].getBoundingClientRect().top;
      const lastTop = items[items.length - 1].getBoundingClientRect().top;
      const span = Math.max(1, lastTop - firstTop);

      const nearPageBottom =
        window.scrollY + vh >= document.documentElement.scrollHeight - 24;

      const raw = nearPageBottom ? 1 : (readingY - firstTop) / span;
      const clamped = Math.max(0, Math.min(1, raw));

      bar.style.transform = `scaleY(${clamped.toFixed(4)})`;

      let highestLit = 0;
      if (nearPageBottom) {
        highestLit = items.length - 1;
      } else {
        items.forEach((li, idx) => {
          if (li.getBoundingClientRect().top <= readingY + 12) {
            highestLit = idx;
          }
        });
      }
      setActivePointIdx((prev) => (prev === highestLit ? prev : highestLit));
    };

    const onScroll = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(updateProgress);
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    updateProgress();

    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, []);

  return (
    <section
      id="showcase"
      className="relative mx-auto max-w-[1120px] px-4 sm:px-6 pt-12 sm:pt-18 pb-24 sm:pb-32"
    >
      <div className="mx-auto max-w-2xl text-center mb-12 sm:mb-14">
        <h2 className="font-display font-medium tracking-[-0.028em] leading-[1.1] text-white text-[clamp(2rem,4.2vw,3.25rem)] text-balance">
          Built for every frame
        </h2>
        <p className="mt-3.5 text-sm sm:text-base text-white/85 leading-relaxed">
          Repurpose long podcasts, tutorials, and interviews into vertical cuts with clean visual craft.
        </p>
      </div>

      {/* Mobile: Clean Text-Based Vertical Storytelling with Scroll-Linked Progress Line */}
      <div ref={mobileStoryRef} className="md:hidden relative pl-9 pr-1">
        {/* Background Rail */}
        <div
          aria-hidden="true"
          className="absolute left-[9px] top-3 bottom-3 w-[2px] rounded-full bg-white/20 overflow-hidden"
        >
          <div
            ref={progressBarRef}
            style={{ transform: 'scaleY(0)', transformOrigin: 'top center' }}
            className="w-full h-full bg-[#FAF0B8] will-change-transform"
          />
        </div>

        <ol className="space-y-9">
          {MOBILE_STORY_POINTS.map((point, idx) => {
            const illuminated = idx <= activePointIdx;
            const current = idx === activePointIdx;
            return (
              <li key={point.title} className="relative">
                <span
                  aria-hidden="true"
                  className={`absolute -left-[33px] top-1.5 h-3.5 w-3.5 rounded-full border-2 transition-all duration-300 ${
                    illuminated
                      ? 'bg-[#FAF0B8] border-white scale-110 shadow-[0_0_0_4px_rgba(250,240,184,0.22)]'
                      : 'bg-[#60804B] border-white/40'
                  }`}
                />
                <div
                  className={`transition-opacity duration-300 ${
                    illuminated ? 'opacity-100' : 'opacity-65'
                  }`}
                >
                  <p className="font-mono text-[11px] text-white/70 tabular-nums">
                    0{idx + 1}
                  </p>
                  <h3
                    className={`mt-1 font-display text-xl font-medium tracking-[-0.02em] ${
                      current ? 'text-[#FAF0B8]' : 'text-white'
                    }`}
                  >
                    {point.title}
                  </h3>
                  <p className="mt-1.5 text-sm text-white/85 leading-relaxed">
                    {point.description}
                  </p>
                </div>
              </li>
            );
          })}
        </ol>
      </div>

      {/* Desktop: Preserved Sense AI-inspired Collage Grid */}
      <div className="hidden md:grid grid-cols-12 gap-4">
        {/* Top Left: Editorial creator shoot + metric overlay */}
        <div className="col-span-4 relative min-h-[340px] rounded-[24px] overflow-hidden border border-black/[0.08] bg-[#0D131D] shadow-[0_16px_42px_rgba(18,26,18,0.14)]">
          <img
            src="/assets/images/sense_creator_edit_1797078986525.jpg"
            alt="Video creator producing short-form clips in studio lighting"
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent"
          />
          <div className="absolute inset-x-4 bottom-4 flex items-end justify-between gap-3">
            <div className="rounded-2xl border border-white/15 bg-black/65 px-4 py-3 text-white">
              <p className="text-[11px] text-white/65">Shorts generated</p>
              <p className="mt-0.5 font-display text-2xl font-medium tabular-nums">5× clips</p>
            </div>
            <div className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-black/50 px-3.5 py-2 text-xs font-medium text-white whitespace-nowrap">
              <BrandLogo
                placement="showcase_badge"
                src="/assets/clipthat-icon.png"
                alt=""
                className="h-4 w-4 object-contain"
              />
              <span>Auto-framed 9:16</span>
            </div>
          </div>
        </div>

        {/* Top Center Split Column: White Logo Card + Gradient Artwork Panel */}
        <div className="col-span-4 flex flex-col gap-4">
          <div className="rounded-[24px] bg-white border border-black/[0.07] px-8 py-10 flex items-center justify-center min-h-[158px] shadow-[0_12px_34px_rgba(18,26,18,0.08)]">
            <BrandLogo
              placement="showcase_logo"
              src="/assets/clipthat-logo.png"
              alt="ClipThat brand wordmark"
              loading="lazy"
              decoding="async"
              className="h-11 w-auto object-contain"
            />
          </div>

          <div
            className="relative flex-1 rounded-[24px] p-6 flex flex-col justify-between min-h-[166px] overflow-hidden border border-black/[0.08] text-white shadow-[0_16px_40px_rgba(18,26,18,0.12)]"
            style={{
              background:
                'radial-gradient(circle at 18% 22%, #EAD77E 0%, transparent 54%), radial-gradient(circle at 82% 28%, #4B85EF 0%, transparent 56%), radial-gradient(circle at 52% 88%, #5D8D5A 0%, transparent 60%), linear-gradient(135deg, #2D4A38 0%, #244B8A 100%)',
            }}
          >
            <div aria-hidden="true" className="grain-texture absolute inset-0 opacity-25 pointer-events-none" />
            <div className="relative z-10 flex items-center justify-between text-xs text-white/85">
              <span>Smart Hook Finder</span>
              <span className="rounded-full border border-white/25 bg-white/12 px-2.5 py-0.5 text-[11px] font-medium">
                Live Output
              </span>
            </div>
            <div className="relative z-10 flex items-end gap-4 mt-4">
              <span className="font-display text-5xl font-medium leading-none tabular-nums">
                5
              </span>
              <div className="pb-1 text-sm text-white/90 leading-snug">
                <p className="font-medium">Ready-to-post cuts</p>
                <p className="text-white/75">Synchronized captions included</p>
              </div>
            </div>
          </div>
        </div>

        {/* Top Right: Architectural Billboard Showcase */}
        <div className="col-span-4 relative min-h-[340px] rounded-[24px] overflow-hidden border border-black/[0.08] shadow-[0_16px_42px_rgba(18,26,18,0.14)]">
          <img
            src="/assets/images/sense_billboard_urban_1797078982942.jpg"
            alt="Architectural billboard showcasing ClipThat colors"
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover"
          />
          <div className="absolute left-[40%] right-[40.5%] top-[16%] bottom-[32%] flex flex-col justify-between p-3 pointer-events-none">
            <div className="flex items-center justify-between">
              <BrandLogo
                placement="showcase_billboard"
                src="/assets/clipthat-icon.png"
                alt=""
                className="h-4 w-4 object-contain drop-shadow"
              />
            </div>
            <div className="text-white drop-shadow-[0_2px_10px_rgba(0,0,0,0.3)]">
              <p className="font-display text-base font-medium leading-tight">
                Clip less.
              </p>
              <p className="font-display text-base font-medium leading-tight text-white/85">
                Reach more.
              </p>
            </div>
          </div>
        </div>

        {/* Bottom Left: Mobile Vertical Caption Preview on Signal Blue */}
        <div
          className="col-span-4 relative min-h-[350px] rounded-[24px] p-6 overflow-hidden border border-black/[0.08] flex items-center justify-center shadow-[0_16px_42px_rgba(18,26,18,0.14)]"
          style={{
            background:
              'radial-gradient(circle at 20% 20%, #86AAFF 0%, transparent 50%), linear-gradient(145deg, #3477E6 0%, #5B89F5 55%, #2450B2 100%)',
          }}
        >
          <div aria-hidden="true" className="grain-texture absolute inset-0 opacity-22 pointer-events-none" />
          <div className="relative z-10 w-[198px] rounded-[30px] border border-white/25 bg-[#0F1218] p-3 text-white shadow-[0_20px_50px_rgba(12,24,60,0.42)]">
            <div
              className="relative aspect-[9/14] w-full rounded-[22px] overflow-hidden flex flex-col justify-between p-3.5"
              style={{
                background:
                  'radial-gradient(circle at 75% 20%, #E7D486 0%, transparent 50%), radial-gradient(circle at 25% 78%, #6D975E 0%, transparent 55%), linear-gradient(180deg, #1D2520 0%, #10151C 100%)',
              }}
            >
              <div className="flex items-center justify-between text-[10px] text-white/80">
                <span>Short 01</span>
                <span className="font-mono tabular-nums">0:42</span>
              </div>
              <div className="mx-auto h-10 w-10 rounded-full bg-white/15 border border-white/25 flex items-center justify-center">
                <Play className="w-4 h-4 fill-white text-white ml-0.5" aria-hidden="true" />
              </div>
              <div className="text-center pb-1">
                <p className="inline-block rounded-lg bg-black/60 px-2.5 py-1 text-xs font-semibold leading-snug text-white">
                  Turn 30 minutes into <span className="text-[#F5E084]">viral clips</span>
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Center: Hand Holding Square Object with Standalone Gradient Icon */}
        <div className="col-span-4 relative min-h-[350px] rounded-[24px] overflow-hidden border border-black/[0.08] bg-[#DFDDD6] shadow-[0_16px_42px_rgba(18,26,18,0.14)]">
          <img
            src="/assets/images/sense_hand_square_1797078984034.jpg"
            alt="Hand holding a frosted square featuring the ClipThat video icon"
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover"
          />
          <div className="pointer-events-none absolute left-[43.8%] top-[49.5%] -translate-x-1/2 -translate-y-1/2 w-[17%] aspect-square flex items-center justify-center">
            <BrandLogo
              placement="showcase_hand"
              src="/assets/clipthat-icon.png"
              alt="ClipThat standalone icon"
              loading="lazy"
              decoding="async"
              className="w-full h-full object-contain drop-shadow-[0_4px_12px_rgba(72,48,140,0.2)]"
            />
          </div>
        </div>

        {/* Bottom Right Split Column: Color Palette Showcase + App Icon Card */}
        <div className="col-span-4 flex flex-col gap-4">
          <div className="relative rounded-[24px] overflow-hidden min-h-[168px] grid grid-cols-5 border border-black/[0.08] shadow-[0_12px_34px_rgba(18,26,18,0.08)]">
            <div className="bg-[#E6D38A]" title="Sandy Yellow" />
            <div className="bg-[#D5CCAA]" title="Warm Beige" />
            <div className="bg-[#6F935E]" title="Natural Green" />
            <div className="bg-[#4B84ED]" title="Signal Blue" />
            <div className="bg-[#151B14]" title="Obsidian Forest" />
            <div className="pointer-events-none absolute inset-x-0 bottom-0 p-4 flex items-center justify-between bg-gradient-to-t from-black/45 to-transparent">
              <span className="text-xs font-medium text-white">ClipThat Palette</span>
              <span className="text-[11px] font-mono text-white/85">Sand · Sage · Blue</span>
            </div>
          </div>

          <div className="flex-1 rounded-[24px] bg-[#14181E] border border-black/[0.08] p-6 flex flex-col items-center justify-center min-h-[168px] text-white shadow-[0_16px_40px_rgba(18,26,18,0.12)]">
            <div
              className="h-20 w-20 rounded-[22px] p-4 flex items-center justify-center shadow-[0_12px_30px_rgba(0,0,0,0.45)]"
              style={{
                background:
                  'linear-gradient(135deg, #FAF6EB 0%, #E7EBF8 52%, #DCE8D8 100%)',
              }}
            >
              <BrandLogo
                placement="showcase_app_icon"
                src="/assets/clipthat-icon.png"
                alt="ClipThat app icon"
                loading="lazy"
                decoding="async"
                className="h-full w-full object-contain"
              />
            </div>
            <p className="mt-3 text-xs text-white/75">ClipThat</p>
            <p className="text-[11px] text-white/45">Studio icon</p>
          </div>
        </div>
      </div>
    </section>
  );
}
