'use client';

import React, { useRef } from 'react';
import { motion, useScroll, useTransform } from 'motion/react';
import { Captions, Coins, Wand2 } from 'lucide-react';

export function WhyChooseUsWheel() {
  const sectionRef = useRef<HTMLElement | null>(null);
  const { scrollYProgress } = useScroll({
    target: sectionRef,
    offset: ['start end', 'end start'],
  });

  const leftY = useTransform(scrollYProgress, [0, 0.5, 1], [16, -24, 18]);
  const leftRotate = useTransform(scrollYProgress, [0, 0.5, 1], [-2.4, -0.8, 1.6]);

  const centerY = useTransform(scrollYProgress, [0, 0.5, 1], [48, 28, -8]);
  const centerScale = useTransform(scrollYProgress, [0, 0.5, 1], [0.97, 1.01, 0.98]);

  const rightY = useTransform(scrollYProgress, [0, 0.5, 1], [22, -20, 14]);
  const rightRotate = useTransform(scrollYProgress, [0, 0.5, 1], [2.4, 0.8, -1.6]);

  return (
    <section
      id="why-choose-us"
      ref={sectionRef}
      className="relative mx-auto max-w-[1120px] px-4 sm:px-6 pt-24 sm:pt-32 pb-20 sm:pb-28 overflow-x-clip"
    >
      <div className="mx-auto max-w-2xl text-center">
        <h2 className="font-display font-medium tracking-[-0.028em] leading-[1.1] text-[#141A12] text-[clamp(2rem,4.2vw,3.25rem)] text-balance">
          Why choose us
        </h2>
        <p className="mt-3.5 text-sm sm:text-base text-[#141A12]/78 leading-relaxed">
          Everything you need to turn long recordings into high-retention vertical shorts without tedious timeline editing.
        </p>
      </div>

      <div className="mt-12 sm:mt-16 grid grid-cols-1 md:grid-cols-3 gap-6 lg:gap-8 items-start">
        {/* Panel 1: Affordable Pricing */}
        <motion.article
          style={{ y: leftY, rotate: leftRotate }}
          className="relative rounded-[28px] bg-[#F5F1E8]/92 backdrop-blur-md border border-[#141A12]/[0.07] px-7 py-12 sm:py-14 text-center shadow-[0_20px_50px_rgba(20,28,16,0.08)] overflow-hidden"
        >
          {/* Subtle centered radial flower shape */}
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

          <div className="relative z-10 flex flex-col items-center">
            <div className="h-11 w-11 rounded-full bg-[#181B16] text-white flex items-center justify-center shadow-sm">
              <Coins className="w-5 h-5" aria-hidden="true" />
            </div>
            <h3 className="mt-5 font-display text-xl sm:text-2xl font-medium tracking-[-0.02em] text-[#141A12]">
              Affordable Pricing
            </h3>
            <p className="mt-2.5 text-sm text-[#141A12]/72 leading-relaxed max-w-[26ch]">
              Professional short-form content creation without expensive editing subscriptions or hiring dedicated editors.
            </p>
          </div>
        </motion.article>

        {/* Panel 2: AI-Powered Clip Generation (Centrally positioned lower) */}
        <motion.article
          style={{ y: centerY, scale: centerScale }}
          className="relative rounded-[28px] bg-[#F5F1E8]/94 backdrop-blur-md border border-[#141A12]/[0.08] px-7 py-12 sm:py-14 text-center shadow-[0_24px_60px_rgba(20,28,16,0.1)] overflow-hidden"
        >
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

          <div className="relative z-10 flex flex-col items-center">
            <div className="h-11 w-11 rounded-full bg-[#181B16] text-white flex items-center justify-center shadow-sm">
              <Wand2 className="w-5 h-5" aria-hidden="true" />
            </div>
            <h3 className="mt-5 font-display text-xl sm:text-2xl font-medium tracking-[-0.02em] text-[#141A12]">
              AI-Powered Clip Generation
            </h3>
            <p className="mt-2.5 text-sm text-[#141A12]/72 leading-relaxed max-w-[28ch]">
              Automatically discover interesting moments from long-form videos and turn them into engaging short clips.
            </p>
          </div>
        </motion.article>

        {/* Panel 3: Automatic Captions */}
        <motion.article
          style={{ y: rightY, rotate: rightRotate }}
          className="relative rounded-[28px] bg-[#F5F1E8]/92 backdrop-blur-md border border-[#141A12]/[0.07] px-7 py-12 sm:py-14 text-center shadow-[0_20px_50px_rgba(20,28,16,0.08)] overflow-hidden"
        >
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

          <div className="relative z-10 flex flex-col items-center">
            <div className="h-11 w-11 rounded-full bg-[#181B16] text-white flex items-center justify-center shadow-sm">
              <Captions className="w-5 h-5" aria-hidden="true" />
            </div>
            <h3 className="mt-5 font-display text-xl sm:text-2xl font-medium tracking-[-0.02em] text-[#141A12]">
              Automatic Captions
            </h3>
            <p className="mt-2.5 text-sm text-[#141A12]/72 leading-relaxed max-w-[27ch]">
              Generate synchronized subtitles and beautifully styled captions without manually editing every clip.
            </p>
          </div>
        </motion.article>
      </div>
    </section>
  );
}
