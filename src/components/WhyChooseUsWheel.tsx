'use client';

import React, { useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowLeft, ArrowRight, Captions, Coins, Wand2 } from 'lucide-react';

interface FeatureCardData {
  id: string;
  title: string;
  description: string;
  icon: 'coins' | 'wand' | 'captions';
  flowerVariant: 'petals' | 'burst' | 'rings';
  desktopClass: string;
}

const FEATURE_CARDS: FeatureCardData[] = [
  {
    id: 'affordable-pricing',
    title: 'Affordable Pricing',
    description:
      'Professional short-form content creation without expensive editing subscriptions or hiring dedicated editors.',
    icon: 'coins',
    flowerVariant: 'petals',
    desktopClass: '',
  },
  {
    id: 'ai-clip-gen',
    title: 'AI-Powered Clip Generation',
    description:
      'Automatically discover interesting moments from long-form videos and turn them into engaging short clips.',
    icon: 'wand',
    flowerVariant: 'burst',
    desktopClass: 'stagger-card-center',
  },
  {
    id: 'auto-captions',
    title: 'Automatic Captions',
    description:
      'Generate synchronized subtitles and beautifully styled captions without manually editing every clip.',
    icon: 'captions',
    flowerVariant: 'rings',
    desktopClass: '',
  },
];

function CardIcon({ kind }: { kind: FeatureCardData['icon'] }) {
  if (kind === 'coins') return <Coins className="w-5 h-5" aria-hidden="true" />;
  if (kind === 'wand') return <Wand2 className="w-5 h-5" aria-hidden="true" />;
  return <Captions className="w-5 h-5" aria-hidden="true" />;
}

function CardFlowerSvg({ variant }: { variant: FeatureCardData['flowerVariant'] }) {
  if (variant === 'petals') {
    return (
      <svg
        aria-hidden="true"
        viewBox="0 0 240 240"
        className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[210px] h-[210px] text-[#E6DDD0]"
      >
        {Array.from({ length: 8 }).map((_, idx) => (
          <rect
            key={idx}
            x="102"
            y="24"
            width="36"
            height="96"
            rx="18"
            fill="currentColor"
            transform={`rotate(${idx * 45} 120 120)`}
          />
        ))}
        <circle cx="120" cy="120" r="24" fill="#F5F1E8" />
      </svg>
    );
  }
  if (variant === 'burst') {
    return (
      <svg
        aria-hidden="true"
        viewBox="0 0 240 240"
        className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[220px] h-[220px] text-[#E5DDD0]"
      >
        {Array.from({ length: 10 }).map((_, idx) => (
          <ellipse
            key={idx}
            cx="120"
            cy="58"
            rx="22"
            ry="44"
            fill="currentColor"
            transform={`rotate(${idx * 36} 120 120)`}
          />
        ))}
        <circle cx="120" cy="120" r="32" fill="#F5F1E8" />
      </svg>
    );
  }
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 240 240"
      className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[210px] h-[210px] text-[#E5DDD0]"
    >
      <circle cx="120" cy="70" r="46" fill="none" stroke="currentColor" strokeWidth="18" />
      <circle cx="170" cy="120" r="46" fill="none" stroke="currentColor" strokeWidth="18" />
      <circle cx="120" cy="170" r="46" fill="none" stroke="currentColor" strokeWidth="18" />
      <circle cx="70" cy="120" r="46" fill="none" stroke="currentColor" strokeWidth="18" />
    </svg>
  );
}

export function WhyChooseUsWheel() {
  const [mobileIdx, setMobileIdx] = useState(0);
  const [direction, setDirection] = useState(1);
  const touchStartX = useRef<number | null>(null);

  const goNext = () => {
    if (mobileIdx >= FEATURE_CARDS.length - 1) return;
    setDirection(1);
    setMobileIdx((i) => Math.min(FEATURE_CARDS.length - 1, i + 1));
  };

  const goPrev = () => {
    if (mobileIdx <= 0) return;
    setDirection(-1);
    setMobileIdx((i) => Math.max(0, i - 1));
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches[0]?.clientX ?? null;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartX.current === null) return;
    const endX = e.changedTouches[0]?.clientX ?? touchStartX.current;
    const delta = touchStartX.current - endX;
    touchStartX.current = null;
    if (delta > 40) {
      goNext();
    } else if (delta < -40) {
      goPrev();
    }
  };

  const currentMobileCard = FEATURE_CARDS[mobileIdx];

  return (
    <section
      id="why-choose-us"
      className="relative mx-auto max-w-[1120px] px-4 sm:px-6 pt-20 sm:pt-28 pb-16 sm:pb-24"
    >
      <div className="mx-auto max-w-2xl text-center">
        <h2 className="font-display font-medium tracking-[-0.028em] leading-[1.1] text-white text-[clamp(2rem,4.2vw,3.25rem)] text-balance">
          Why choose us
        </h2>
        <p className="mt-3.5 text-sm sm:text-base text-white/85 leading-relaxed">
          Everything you need to turn long recordings into high-retention vertical shorts without tedious timeline editing.
        </p>
      </div>

      {/* Desktop: Clean Staggered Grid with subtle vertical lift (zero wheel/rotation tilt) */}
      <div className="hidden md:grid mt-14 grid-cols-3 gap-6 lg:gap-8 items-start pb-10">
        {FEATURE_CARDS.map((card) => (
          <article
            key={card.id}
            className={`${card.desktopClass} relative rounded-[28px] bg-[#F5F1E8] border border-black/[0.06] px-7 py-14 text-center shadow-[0_18px_44px_rgba(18,28,16,0.14)] overflow-hidden transition-[transform,box-shadow] duration-300 ease-out hover:-translate-y-1.5 hover:shadow-[0_24px_52px_rgba(18,28,16,0.18)]`}
          >
            <CardFlowerSvg variant={card.flowerVariant} />
            <div className="relative z-10 flex flex-col items-center">
              <div className="h-11 w-11 rounded-full bg-[#181B16] text-white flex items-center justify-center shadow-sm">
                <CardIcon kind={card.icon} />
              </div>
              <h3 className="mt-5 font-display text-2xl font-medium tracking-[-0.02em] text-[#141A12]">
                {card.title}
              </h3>
              <p className="mt-2.5 text-sm text-[#141A12]/74 leading-relaxed max-w-[27ch]">
                {card.description}
              </p>
            </div>
          </article>
        ))}
      </div>

      {/* Mobile: Smooth horizontal movement, soft fade & light blur (no wheel spin or rotation) */}
      <div
        className="md:hidden mt-10"
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        <div className="relative overflow-hidden rounded-[28px]">
          <AnimatePresence mode="wait" initial={false}>
            <motion.article
              key={currentMobileCard.id}
              initial={{
                opacity: 0,
                x: direction > 0 ? 28 : -28,
                filter: 'blur(4px)',
              }}
              animate={{
                opacity: 1,
                x: 0,
                filter: 'blur(0px)',
              }}
              exit={{
                opacity: 0,
                x: direction > 0 ? -28 : 28,
                filter: 'blur(4px)',
              }}
              transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
              className="relative rounded-[28px] bg-[#F5F1E8] border border-black/[0.06] px-7 py-12 text-center shadow-[0_16px_38px_rgba(18,28,16,0.16)] overflow-hidden"
            >
              <CardFlowerSvg variant={currentMobileCard.flowerVariant} />
              <div className="relative z-10 flex flex-col items-center">
                <div className="h-11 w-11 rounded-full bg-[#181B16] text-white flex items-center justify-center shadow-sm">
                  <CardIcon kind={currentMobileCard.icon} />
                </div>
                <h3 className="mt-5 font-display text-xl font-medium tracking-[-0.02em] text-[#141A12]">
                  {currentMobileCard.title}
                </h3>
                <p className="mt-2.5 text-sm text-[#141A12]/75 leading-relaxed max-w-[28ch]">
                  {currentMobileCard.description}
                </p>
              </div>
            </motion.article>
          </AnimatePresence>
        </div>

        <div
          className={`mt-5 flex items-center ${
            mobileIdx === 0
              ? 'justify-end'
              : mobileIdx === FEATURE_CARDS.length - 1
              ? 'justify-start'
              : 'justify-between'
          }`}
        >
          {mobileIdx > 0 && (
            <button
              type="button"
              onClick={goPrev}
              aria-label="Previous card"
              className="inline-flex items-center gap-2 rounded-full border border-white/35 bg-white/10 px-4 py-2 text-xs font-medium text-white hover:bg-white/20 active:scale-95 transition-all cursor-pointer whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Previous</span>
            </button>
          )}

          {mobileIdx < FEATURE_CARDS.length - 1 && (
            <button
              type="button"
              onClick={goNext}
              aria-label="Next card"
              className="inline-flex items-center gap-2 rounded-full border border-white/35 bg-white/10 px-4 py-2 text-xs font-medium text-white hover:bg-white/20 active:scale-95 transition-all cursor-pointer whitespace-nowrap"
            >
              <span>Next</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
