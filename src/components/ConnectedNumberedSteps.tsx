'use client';

import React, { useEffect, useRef, useState } from 'react';

export interface ConnectedStepItem {
  number: number;
  title: string;
  description?: string;
  content?: React.ReactNode;
  active?: boolean;
}

interface ConnectedNumberedStepsProps {
  steps: ConnectedStepItem[];
  className?: string;
  /** Progressively turn connecting lines black as user scrolls down. */
  animateLinesOnScroll?: boolean;
  /** Progressively turn step badges black (keeping completed steps black) as user scrolls down. */
  animateStepsOnScroll?: boolean;
  /** Keep all step numbers and connecting lines solid black statically. */
  allBlack?: boolean;
}

export function ConnectedNumberedSteps({
  steps,
  className = '',
  animateLinesOnScroll = false,
  animateStepsOnScroll = false,
  allBlack = false,
}: ConnectedNumberedStepsProps) {
  const listRef = useRef<HTMLOListElement | null>(null);
  const itemRefs = useRef<Array<HTMLLIElement | null>>([]);
  const lineFillRefs = useRef<Array<HTMLDivElement | null>>([]);
  const [scrollLitIndex, setScrollLitIndex] = useState(0);

  const shouldTrackScroll = !allBlack && (animateLinesOnScroll || animateStepsOnScroll);

  useEffect(() => {
    if (!shouldTrackScroll) return;

    let rafId: number | null = null;

    const updateProgress = () => {
      rafId = null;
      const items = itemRefs.current.slice(0, steps.length);
      if (items.length === 0) return;

      const vh = window.innerHeight || 800;
      const readingY = vh * 0.65;
      const nearPageBottom =
        window.scrollY + vh >= document.documentElement.scrollHeight - 24;

      if (animateLinesOnScroll || animateStepsOnScroll) {
        for (let i = 0; i < steps.length - 1; i++) {
          const cur = items[i];
          const next = items[i + 1];
          const fill = lineFillRefs.current[i];
          if (!cur || !next || !fill) continue;

          if (nearPageBottom) {
            fill.style.transform = 'scaleY(1)';
            continue;
          }

          const startY = cur.getBoundingClientRect().top + 36;
          const endY = next.getBoundingClientRect().top + 16;
          const span = Math.max(1, endY - startY);
          const ratio = Math.max(0, Math.min(1, (readingY - startY) / span));
          fill.style.transform = `scaleY(${ratio.toFixed(4)})`;
        }
      }

      if (animateStepsOnScroll) {
        let highest = 0;
        if (nearPageBottom) {
          highest = steps.length - 1;
        } else {
          items.forEach((li, idx) => {
            if (!li) return;
            if (idx === 0 || li.getBoundingClientRect().top <= readingY + 12) {
              highest = idx;
            }
          });
        }
        setScrollLitIndex((prev) => (prev === highest ? prev : highest));
      }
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
  }, [shouldTrackScroll, animateLinesOnScroll, animateStepsOnScroll, steps.length]);

  return (
    <ol ref={listRef} className={`relative ${className}`}>
      {steps.map((step, index) => {
        const isLast = index === steps.length - 1;
        const isStepActive = allBlack
          ? true
          : animateStepsOnScroll
            ? index <= scrollLitIndex || Boolean(step.active)
            : Boolean(step.active);

        return (
          <li
            key={step.number}
            ref={(el) => {
              itemRefs.current[index] = el;
            }}
            className="relative flex gap-4 sm:gap-5 pb-7 last:pb-0"
          >
            {!isLast && (
              <div
                aria-hidden="true"
                className={`absolute left-[15px] top-9 bottom-0 w-[1.5px] overflow-hidden ${
                  allBlack ? 'bg-[#141A12]' : 'bg-[#141A12]/14'
                }`}
              >
                {shouldTrackScroll && (
                  <div
                    ref={(el) => {
                      lineFillRefs.current[index] = el;
                    }}
                    style={{ transform: 'scaleY(0)', transformOrigin: 'top center' }}
                    className="w-full h-full bg-[#141A12] will-change-transform"
                  />
                )}
              </div>
            )}

            <div
              className={`relative z-10 h-8 w-8 rounded-full flex items-center justify-center shrink-0 font-mono text-xs font-semibold tabular-nums border transition-colors duration-200 ${
                isStepActive
                  ? 'bg-[#141A12] border-[#141A12] text-white shadow-sm'
                  : 'bg-white border-[#141A12]/22 text-[#141A12]'
              }`}
            >
              {step.number}
            </div>

            <div className="min-w-0 flex-1 pt-0.5">
              <h3 className="font-display text-base sm:text-lg font-medium tracking-[-0.015em] text-[#141A12]">
                {step.title}
              </h3>
              {step.description && (
                <p className="mt-1 text-sm text-[#141A12]/72 leading-relaxed">
                  {step.description}
                </p>
              )}
              {step.content && <div className="mt-3.5">{step.content}</div>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
