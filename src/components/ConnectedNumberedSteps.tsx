'use client';

import React from 'react';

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
  /** Kept for caller compatibility; connecting lines remain crisp and static with zero scroll-driven black loading animation. */
  animateLinesOnScroll?: boolean;
  /** Kept for caller compatibility; step badges remain clean and static without scroll-triggered black flashing. */
  animateStepsOnScroll?: boolean;
  /** Keep all step numbers and connecting lines solid black statically. */
  allBlack?: boolean;
}

export function ConnectedNumberedSteps({
  steps,
  className = '',
  allBlack = false,
}: ConnectedNumberedStepsProps) {
  return (
    <ol className={`relative ${className}`}>
      {steps.map((step, index) => {
        const isLast = index === steps.length - 1;
        const isStepActive = allBlack ? true : Boolean(step.active);

        return (
          <li
            key={step.number}
            className="relative flex gap-4 sm:gap-5 pb-7 last:pb-0"
          >
            {!isLast && (
              <div
                aria-hidden="true"
                className={`absolute left-[15px] top-9 bottom-0 w-[1.5px] ${
                  allBlack ? 'bg-[#141A12]' : 'bg-[#141A12]/16'
                }`}
              />
            )}

            <div
              className={`relative z-10 h-8 w-8 rounded-full flex items-center justify-center shrink-0 font-mono text-xs font-semibold tabular-nums border ${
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
