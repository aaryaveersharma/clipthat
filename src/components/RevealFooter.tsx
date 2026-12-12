'use client';

import React, { useEffect, useRef } from 'react';

interface RevealFooterProps {
  onHeightChange: (height: number) => void;
  onNavigateView: (view: 'generator' | 'limits', sectionId?: string) => void;
}

export function RevealFooter({ onHeightChange, onNavigateView }: RevealFooterProps) {
  const footerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const el = footerRef.current;
    if (!el) return;
    const report = () => onHeightChange(el.offsetHeight);
    report();
    const ro = new ResizeObserver(report);
    ro.observe(el);
    window.addEventListener('resize', report);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', report);
    };
  }, [onHeightChange]);

  return (
    <footer
      ref={footerRef}
      className="fixed bottom-0 inset-x-0 z-0 overflow-hidden text-white"
      style={{
        background:
          'linear-gradient(135deg, #2D7AE6 0%, #4E8BF4 48%, #9BB7FB 100%)',
      }}
    >
      {/* Animated Blue Sandy Atmosphere */}
      <div
        aria-hidden="true"
        className="blue-pool-orb pointer-events-none absolute -top-24 -left-24 w-[520px] h-[520px] rounded-full blur-[90px]"
        style={{
          background:
            'radial-gradient(circle, rgba(28, 118, 240, 0.72) 0%, rgba(78, 139, 244, 0) 70%)',
        }}
      />
      <div
        aria-hidden="true"
        className="blue-pool-orb pointer-events-none absolute -bottom-28 right-0 w-[480px] h-[440px] rounded-full blur-[100px]"
        style={{
          background:
            'radial-gradient(circle, rgba(214, 228, 255, 0.55) 0%, rgba(155, 183, 251, 0) 72%)',
        }}
      />
      <div
        aria-hidden="true"
        className="grain-texture pointer-events-none absolute inset-0 opacity-45 mix-blend-overlay"
      />

      <div className="relative z-10 mx-auto max-w-[1120px] px-5 sm:px-8 pt-20 pb-12 sm:pt-24 sm:pb-14">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-10 pb-12 border-b border-white/25">
          <div className="max-w-md">
            <h2 className="font-display text-3xl sm:text-4xl font-medium tracking-[-0.028em] text-white">
              ClipThat
            </h2>
            <p className="mt-3 text-sm sm:text-base text-white/85 leading-relaxed">
              Turn long-form videos into crisp, captioned vertical clips ready for every short-form feed.
            </p>
          </div>

          <nav
            aria-label="Footer Navigation"
            className="flex flex-wrap items-center gap-x-7 gap-y-3 text-sm font-medium text-white/90"
          >
            <button
              type="button"
              onClick={() => onNavigateView('generator')}
              className="hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap cursor-pointer"
            >
              Generator
            </button>
            <button
              type="button"
              onClick={() => onNavigateView('generator', 'why-choose-us')}
              className="hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap cursor-pointer"
            >
              Why Choose Us
            </button>
            <button
              type="button"
              onClick={() => onNavigateView('generator', 'showcase')}
              className="hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap cursor-pointer"
            >
              Showcase
            </button>
            <button
              type="button"
              onClick={() => onNavigateView('limits')}
              className="hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap cursor-pointer"
            >
              System Status
            </button>
          </nav>
        </div>

        <div className="pt-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs sm:text-sm text-white/85">
          <p>© {new Date().getFullYear()} ClipThat. All rights reserved.</p>
          <p>
            Built by{' '}
            <a
              href="https://aaryaveersharma.in"
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-white underline underline-offset-4 decoration-white/60 hover:decoration-white transition-colors"
            >
              Aaryaveer Sharma
            </a>
          </p>
        </div>
      </div>
    </footer>
  );
}
