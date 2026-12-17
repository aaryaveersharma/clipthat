'use client';

import React from 'react';
import { ArrowUp, Plus } from 'lucide-react';
import { CurvedSplitDivider } from '@/src/components/CurvedSplitDivider';
import {
  SkeletonAvatar,
  SkeletonBase,
  SkeletonButton,
  SkeletonCard,
  SkeletonInput,
  SkeletonText,
} from '@/src/components/skeletons/SkeletonPrimitives';

/**
 * Exact Dashboard loading skeleton matching the visual reference screenshot:
 * - Preserves blue sandy hero, dark YouTube composer with single top placeholder,
 *   plus & arrow buttons, 4 staggered action pills, curved divider, and white
 *   customization steps + 5-swatch Shorts selector.
 */
export function DashboardSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading dashboard">
      {/* UPPER HALF — Blue Sandy Workspace Surface */}
      <section className="relative pt-8 sm:pt-12 pb-12 px-4 sm:px-6">
        <div className="mx-auto max-w-[820px] flex flex-col items-center text-center">
          {/* Welcome Heading & Subtitle */}
          <SkeletonText
            tone="hero"
            delayMs={0}
            className="h-9 sm:h-[46px] w-full max-w-[460px] rounded-xl"
          />
          <SkeletonText
            tone="hero"
            delayMs={90}
            breathe
            className="mt-3.5 h-4 sm:h-5 w-[76%] max-w-[340px] rounded-full"
          />

          {/* Dark YouTube Composer — Exact shape, ONLY ONE text placeholder at top + plus & arrow buttons */}
          <div className="mt-8 w-full max-w-[680px] text-left rounded-[26px] bg-[#151814]/94 border border-white/15 shadow-[0_20px_56px_rgba(12,24,60,0.28)] text-white">
            <div className="px-4 sm:px-5 pt-4 pb-2 flex items-center">
              <span className="w-full text-base sm:text-[17px] text-white/45 py-1.5 select-none">
                Paste a YouTube link or upload a video
              </span>
            </div>

            <div className="px-3.5 sm:px-4 pb-3.5 pt-2 flex items-center justify-between gap-2 sm:gap-3">
              <div
                aria-hidden="true"
                className="h-9 w-9 sm:h-10 sm:w-10 rounded-full bg-white/[0.08] border border-white/12 flex items-center justify-center text-white/90 shrink-0"
              >
                <Plus className="w-4 h-4" />
              </div>

              <div
                aria-hidden="true"
                className="h-9 w-9 sm:h-10 sm:w-10 rounded-full bg-white/15 text-white/40 flex items-center justify-center shrink-0"
              >
                <ArrowUp className="w-4 h-4 stroke-[2.2]" />
              </div>
            </div>
          </div>

          {/* Four Action Button Placeholders */}
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5 max-w-[540px]">
            <SkeletonButton
              tone="hero"
              delayMs={140}
              className="min-h-[40px] w-[158px] sm:w-[176px] rounded-xl border border-white/35 shadow-sm"
            />
            <SkeletonButton
              tone="hero"
              delayMs={210}
              className="min-h-[40px] w-[124px] sm:w-[132px] rounded-xl border border-white/35 shadow-sm"
            />
            <SkeletonButton
              tone="hero"
              delayMs={280}
              className="min-h-[40px] w-[134px] sm:w-[144px] rounded-xl border border-white/35 shadow-sm"
            />
            <SkeletonButton
              tone="hero"
              delayMs={350}
              className="min-h-[40px] w-[122px] sm:w-[130px] rounded-xl border border-white/35 shadow-sm"
            />
          </div>
        </div>
      </section>

      <CurvedSplitDivider />

      {/* LOWER HALF — White Customization Section */}
      <main className="flex-1 bg-white text-[#141A12] px-4 sm:px-6 pt-4 pb-20">
        <div className="mx-auto max-w-[1040px] space-y-14">
          <section className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b border-black/[0.08] pb-4">
              <div className="w-full space-y-2.5">
                <SkeletonText
                  delayMs={100}
                  className="h-7 sm:h-8 w-44 sm:w-52 rounded-lg"
                />
                <SkeletonText
                  delayMs={160}
                  className="h-3.5 sm:h-4 w-full max-w-[520px] rounded-full"
                />
                <SkeletonText
                  delayMs={220}
                  breathe
                  className="h-3.5 sm:h-4 w-[70%] max-w-[340px] rounded-full"
                />
              </div>
              <SkeletonButton
                delayMs={260}
                breathe
                className="h-6 w-24 rounded-md shrink-0"
              />
            </div>

            {/* Vertical Stepper matching ConnectedNumberedSteps */}
            <ol className="relative">
              <li className="relative flex gap-4 sm:gap-5 pb-7">
                <div
                  aria-hidden="true"
                  className="absolute left-[15px] top-9 bottom-0 w-[1.5px] bg-[#141A12]/14"
                />
                <div className="relative z-10 h-8 w-8 rounded-full bg-[#4A4F4B] shrink-0 skeleton-breathe" />

                <div className="min-w-0 flex-1 pt-0.5 space-y-3">
                  <div className="space-y-2">
                    <SkeletonText delayMs={140} className="h-5 w-32 rounded-md" />
                    <SkeletonText
                      delayMs={200}
                      className="h-3.5 w-64 max-w-full rounded-full"
                    />
                  </div>

                  {/* Shorts Selection Container */}
                  <div className="rounded-2xl border border-black/[0.08] bg-[#F8FAFC] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="flex items-center gap-2 sm:gap-1.5 w-full sm:w-auto">
                      {[0, 1, 2, 3, 4].map((idx) => (
                        <SkeletonButton
                          key={idx}
                          tone={idx === 4 ? 'selected' : 'light'}
                          delayMs={220 + idx * 55}
                          className="h-10 flex-1 sm:flex-none sm:w-[46px] rounded-lg"
                        />
                      ))}
                    </div>
                    <SkeletonText
                      delayMs={420}
                      breathe
                      className="hidden sm:block h-4 w-28 rounded-full"
                    />
                  </div>
                </div>
              </li>

              <li className="relative flex gap-4 sm:gap-5 pb-7">
                <div
                  aria-hidden="true"
                  className="absolute left-[15px] top-9 bottom-0 w-[1.5px] bg-[#141A12]/14"
                />
                <div className="relative z-10 h-8 w-8 rounded-full border border-[#141A12]/22 bg-white shrink-0" />
                <div className="min-w-0 flex-1 pt-0.5 space-y-3">
                  <div className="space-y-2">
                    <SkeletonText delayMs={180} className="h-5 w-36 rounded-md" />
                    <SkeletonText
                      delayMs={240}
                      className="h-3.5 w-72 max-w-full rounded-full"
                    />
                  </div>
                  <div className="rounded-2xl border border-black/[0.08] bg-[#F8FAFC] p-4 sm:p-5 grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
                    <div className="lg:col-span-4 flex flex-col items-center lg:items-start">
                      <SkeletonText delayMs={260} className="h-3 w-28 rounded-full mb-2.5" />
                      <SkeletonBase
                        delayMs={300}
                        className="aspect-[9/16] w-[190px] rounded-2xl"
                      />
                    </div>
                    <div className="lg:col-span-8 space-y-4">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <SkeletonInput delayMs={320} className="h-12 w-full rounded-xl" />
                        <SkeletonInput delayMs={380} className="h-12 w-full rounded-xl" />
                      </div>
                      <SkeletonText delayMs={420} className="h-7 w-56 rounded-full" />
                    </div>
                  </div>
                </div>
              </li>
            </ol>
          </section>
        </div>
      </main>
    </div>
  );
}

/**
 * Buy Tokens section-level & full-card skeleton helpers.
 */
export function BuyTokensBalanceSkeleton() {
  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3 pb-5 border-b border-black/[0.07]">
      <SkeletonText delayMs={0} className="h-3.5 w-36 rounded-full" />
      <SkeletonText delayMs={90} breathe className="h-4 w-28 rounded-full" />
    </div>
  );
}

export function TokenPageSkeleton() {
  return (
    <main
      aria-busy="true"
      aria-label="Loading token pricing"
      className="flex-1 mx-auto w-full max-w-[800px] px-4 sm:px-6 py-10 sm:py-14"
    >
      <div className="flex flex-col items-center text-center mb-8 sm:mb-10 space-y-3">
        <SkeletonText
          tone="hero"
          delayMs={0}
          className="h-9 sm:h-12 w-full max-w-[380px] rounded-xl"
        />
        <SkeletonText
          tone="hero"
          delayMs={90}
          breathe
          className="h-4 w-[82%] max-w-[460px] rounded-full"
        />
      </div>

      <SkeletonCard className="rounded-[4px] bg-white border border-black/[0.1] p-6 sm:p-9 shadow-[0_24px_70px_rgba(16,36,78,0.12)] space-y-6">
        <BuyTokensBalanceSkeleton />
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <SkeletonText delayMs={120} className="h-5 w-32 rounded-md" />
            <SkeletonButton delayMs={160} className="h-7 w-36 rounded-xl" />
          </div>
          <SkeletonInput delayMs={180} className="h-14 w-full rounded-lg" />
          <div className="flex flex-wrap gap-2 pt-2">
            {[0, 1, 2, 3, 4].map((idx) => (
              <SkeletonButton
                key={idx}
                tone={idx === 1 ? 'selected' : 'light'}
                delayMs={200 + idx * 45}
                className="h-[38px] w-20 rounded-xl"
              />
            ))}
          </div>
        </div>
        <div className="rounded-2xl border border-black/[0.07] bg-[#F7F9FC] p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-2">
            <SkeletonText delayMs={240} className="h-3 w-24 rounded-full" />
            <SkeletonText delayMs={290} className="h-10 w-36 rounded-lg" />
            <SkeletonText delayMs={340} className="h-3 w-44 rounded-full" />
          </div>
          <div className="space-y-2 sm:items-end flex flex-col">
            <SkeletonText delayMs={280} className="h-3 w-24 rounded-full" />
            <SkeletonText delayMs={340} className="h-7 w-44 rounded-lg" />
            <SkeletonText delayMs={390} className="h-3 w-28 rounded-full" />
          </div>
        </div>
        <SkeletonButton delayMs={360} className="h-12 w-full rounded-[17px]" />
      </SkeletonCard>
    </main>
  );
}

/**
 * Your Videos card grid skeleton matching exact card heights & spacing.
 */
export function HistoryCardsSkeleton({ count = 6 }: { count?: number }) {
  return (
    <div
      aria-busy="true"
      aria-label="Loading videos"
      className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5"
    >
      {Array.from({ length: count }).map((_, idx) => (
        <SkeletonCard
          key={idx}
          className="rounded-2xl border border-white/40 bg-white/92 backdrop-blur-md p-5 shadow-xs flex flex-col justify-between min-h-[196px]"
        >
          <div>
            <div className="flex items-start justify-between gap-3 mb-3">
              <SkeletonBase
                delayMs={idx * 55}
                className="h-8 w-8 rounded-lg shrink-0"
              />
              <SkeletonButton
                delayMs={idx * 55 + 60}
                breathe
                className="h-5 w-20 rounded-full"
              />
            </div>
            <SkeletonText
              delayMs={idx * 55 + 90}
              className="h-4 w-[92%] rounded-md mb-2"
            />
            <SkeletonText
              delayMs={idx * 55 + 130}
              className="h-4 w-[65%] rounded-md mb-3"
            />
            <SkeletonText
              delayMs={idx * 55 + 170}
              breathe
              className="h-3 w-36 rounded-full"
            />
          </div>
          <div className="pt-4 mt-4 border-t border-black/[0.06] flex items-center justify-between">
            <SkeletonButton
              delayMs={idx * 55 + 200}
              className="h-8 w-28 rounded-xl"
            />
          </div>
        </SkeletonCard>
      ))}
    </div>
  );
}

/**
 * Generations metadata records page skeleton.
 */
export function GenerationsPageSkeleton({ includeHeader = true }: { includeHeader?: boolean }) {
  const inner = (
    <>
      {includeHeader && (
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-2.5">
            <SkeletonText tone="hero" delayMs={0} className="h-9 w-64 rounded-xl" />
            <SkeletonText tone="hero" delayMs={80} className="h-4 w-80 max-w-full rounded-full" />
          </div>
          <SkeletonButton tone="hero" delayMs={140} className="h-12 w-44 rounded-[17px]" />
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {[0, 1, 2].map((idx) => (
          <SkeletonCard
            key={idx}
            className="rounded-[22px] border border-black/[0.08] bg-white px-5 py-4 shadow-sm space-y-2"
          >
            <SkeletonText delayMs={idx * 60} className="h-3 w-24 rounded-full" />
            <SkeletonText delayMs={idx * 60 + 80} className="h-7 w-16 rounded-md" />
          </SkeletonCard>
        ))}
      </div>

      <div className="space-y-4">
        {[0, 1, 2, 3].map((idx) => (
          <SkeletonCard
            key={idx}
            className="rounded-[24px] border border-black/[0.08] bg-white p-5 sm:p-6 shadow-sm space-y-4"
          >
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div className="space-y-2 flex-1">
                <SkeletonText delayMs={idx * 65} className="h-3.5 w-48 rounded-full" />
                <SkeletonText delayMs={idx * 65 + 70} className="h-5 w-[80%] rounded-md" />
              </div>
              <div className="flex items-center gap-2.5">
                <SkeletonButton delayMs={idx * 65 + 110} className="h-10 w-32 rounded-xl" />
                <SkeletonButton delayMs={idx * 65 + 150} className="h-10 w-24 rounded-xl" />
              </div>
            </div>
            <div className="pt-2 border-t border-black/[0.06] flex gap-4">
              <SkeletonText delayMs={idx * 65 + 180} className="h-3 w-56 rounded-full" />
            </div>
          </SkeletonCard>
        ))}
      </div>
    </>
  );

  if (!includeHeader) {
    return (
      <div aria-busy="true" aria-label="Loading generation records" className="space-y-8">
        {inner}
      </div>
    );
  }

  return (
    <main
      aria-busy="true"
      aria-label="Loading generation records"
      className="mx-auto w-full max-w-[960px] px-4 sm:px-6 py-10 sm:py-14 space-y-8"
    >
      {inner}
    </main>
  );
}

/**
 * Individual Generation Details / Pipeline Progress skeleton matching /generate/[jobId].
 */
export function GenerationDetailSkeleton() {
  return (
    <main
      aria-busy="true"
      aria-label="Loading generation details"
      className="mx-auto w-full max-w-[1040px] px-4 sm:px-6 py-8 sm:py-12 space-y-8"
    >
      <div className="space-y-2.5">
        <SkeletonText tone="hero" delayMs={0} className="h-4 w-36 rounded-full" />
        <SkeletonText
          tone="hero"
          delayMs={70}
          className="h-9 sm:h-10 w-72 max-w-full rounded-xl"
        />
        <SkeletonText
          tone="hero"
          delayMs={140}
          breathe
          className="h-4 w-80 max-w-full rounded-full"
        />
      </div>

      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <SkeletonCard className="lg:col-span-8 rounded-[4px] border border-black/[0.08] bg-white p-6 sm:p-8 shadow-[0_16px_46px_rgba(16,32,68,0.09)]">
          <div className="flex items-center justify-between mb-6 pb-4 border-b border-black/[0.07]">
            <div className="space-y-2">
              <SkeletonText delayMs={100} className="h-4 w-36 rounded-md" />
              <SkeletonText delayMs={150} className="h-3 w-24 rounded-full" />
            </div>
            <SkeletonText delayMs={180} breathe className="h-3.5 w-20 rounded-full" />
          </div>

          <ol className="space-y-6">
            {[0, 1, 2, 3, 4].map((idx) => (
              <li key={idx} className="flex items-start gap-4">
                <SkeletonAvatar
                  tone="light"
                  delayMs={idx * 65}
                  className="h-10 w-10 rounded-full"
                />
                <div className="pt-1 flex-1 space-y-2">
                  <SkeletonText
                    delayMs={idx * 65 + 60}
                    className="h-4 w-44 rounded-md"
                  />
                  <SkeletonText
                    delayMs={idx * 65 + 110}
                    className="h-3 w-[82%] max-w-[360px] rounded-full"
                  />
                </div>
              </li>
            ))}
          </ol>
        </SkeletonCard>

        <SkeletonCard className="lg:col-span-4 rounded-[4px] border border-black/[0.08] bg-white p-5 sm:p-6 shadow-[0_14px_40px_rgba(16,32,68,0.07)] space-y-4">
          <SkeletonText delayMs={120} className="h-4 w-40 rounded-md" />
          <div className="space-y-3">
            {[0, 1, 2, 3].map((idx) => (
              <div key={idx} className="flex items-center justify-between gap-3">
                <SkeletonText delayMs={160 + idx * 50} className="h-3 w-28 rounded-full" />
                <SkeletonText delayMs={190 + idx * 50} className="h-3 w-20 rounded-full" />
              </div>
            ))}
          </div>
          <div className="border-t border-black/[0.07] pt-3 space-y-2">
            <SkeletonText delayMs={340} className="h-3 w-full rounded-full" />
            <SkeletonText delayMs={390} className="h-3 w-[85%] rounded-full" />
          </div>
        </SkeletonCard>
      </section>
    </main>
  );
}

/**
 * Account Settings skeleton matching /settings layout.
 */
export function AccountSettingsSkeleton() {
  return (
    <main
      aria-busy="true"
      aria-label="Loading account settings"
      className="mx-auto w-full max-w-[920px] px-4 sm:px-6 py-10 sm:py-14 space-y-7"
    >
      <div className="space-y-2">
        <SkeletonText tone="hero" delayMs={0} className="h-9 w-64 rounded-xl" />
        <SkeletonText
          tone="hero"
          delayMs={80}
          className="h-4 w-96 max-w-full rounded-full"
        />
      </div>

      <section className="grid grid-cols-1 md:grid-cols-12 gap-5">
        <SkeletonCard className="md:col-span-7 rounded-[24px] border border-black/[0.08] bg-white p-6 flex items-center gap-4 shadow-[0_14px_40px_rgba(16,32,68,0.08)]">
          <SkeletonAvatar tone="light" delayMs={80} className="h-14 w-14 rounded-full" />
          <div className="flex-1 space-y-2">
            <SkeletonText delayMs={120} className="h-5 w-40 rounded-md" />
            <SkeletonText delayMs={170} className="h-3.5 w-52 rounded-full" />
            <SkeletonText delayMs={220} className="h-3 w-36 rounded-full" />
          </div>
        </SkeletonCard>

        <SkeletonCard className="md:col-span-5 rounded-[24px] border border-black/[0.08] bg-white p-6 flex flex-col justify-center gap-2.5 shadow-[0_14px_40px_rgba(16,32,68,0.08)]">
          <SkeletonText delayMs={140} className="h-3 w-32 rounded-full" />
          <SkeletonText delayMs={190} className="h-8 w-24 rounded-lg" />
          <SkeletonText delayMs={240} className="h-3 w-44 rounded-full" />
        </SkeletonCard>
      </section>

      <SkeletonCard className="rounded-[24px] border border-black/[0.08] bg-white p-6 shadow-[0_12px_36px_rgba(16,32,68,0.06)] space-y-3">
        <SkeletonText delayMs={160} className="h-5 w-44 rounded-md" />
        <div className="flex flex-col sm:flex-row gap-3">
          <SkeletonInput delayMs={210} className="flex-1 h-[46px] rounded-xl" />
          <SkeletonButton delayMs={260} className="h-12 w-full sm:w-36 rounded-[17px]" />
        </div>
      </SkeletonCard>

      <div className="space-y-5 pt-2">
        <SkeletonText delayMs={200} className="h-6 w-64 rounded-md" />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
          <SkeletonInput delayMs={240} className="h-11 w-full rounded-xl" />
          <SkeletonInput delayMs={290} className="h-11 w-full rounded-xl" />
        </div>
      </div>
    </main>
  );
}

/**
 * Auth / Signup suspense fallback skeleton matching AuthFormCard cleanly.
 */
export function AuthPageSkeleton() {
  return (
    <div
      aria-busy="true"
      aria-label="Loading authentication"
      className="sandy-auth-canvas fixed inset-0 h-[100dvh] w-full overflow-hidden overscroll-none bg-white text-[#141A12] flex flex-col px-5 sm:px-6 pt-10 sm:pt-12 pb-6"
    >
      <div className="relative z-10 shrink-0 mx-auto w-full max-w-[400px] sm:max-w-[1120px] flex items-center pt-1">
        <SkeletonText tone="hero" delayMs={0} className="h-4 w-32 rounded-full" />
      </div>

      <main className="relative z-10 flex-1 min-h-0 w-full flex flex-col items-center justify-center pt-4 sm:pt-5">
        <div className="w-full max-w-[400px] mx-auto space-y-4">
          <div className="flex flex-col items-center text-center space-y-2.5">
            <SkeletonText delayMs={60} className="h-10 w-36 rounded-xl" />
            <SkeletonText delayMs={120} className="h-7 w-48 rounded-lg" />
            <SkeletonText delayMs={170} breathe className="h-3.5 w-60 rounded-full" />
          </div>
          <SkeletonButton delayMs={200} className="h-11 w-full rounded-xl" />
          <div className="space-y-3 pt-2">
            <SkeletonInput delayMs={240} className="h-11 w-full rounded-xl" />
            <SkeletonInput delayMs={290} className="h-11 w-full rounded-xl" />
            <SkeletonButton delayMs={340} className="h-12 w-full rounded-[17px] mt-2" />
          </div>
        </div>
      </main>
    </div>
  );
}

/**
 * Clipper Hub Waitlist form section skeleton.
 */
export function ClipperHubFormSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading waitlist form" className="space-y-4 py-2">
      <SkeletonText delayMs={0} className="h-7 w-56 rounded-lg" />
      <SkeletonText delayMs={70} className="h-3.5 w-[88%] rounded-full" />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
        <SkeletonInput delayMs={120} className="h-11 w-full rounded-xl" />
        <SkeletonInput delayMs={170} className="h-11 w-full rounded-xl" />
      </div>
      <SkeletonInput delayMs={220} className="h-11 w-full rounded-xl" />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <SkeletonInput delayMs={260} className="h-11 w-full rounded-xl" />
        <SkeletonInput delayMs={310} className="h-11 w-full rounded-xl" />
      </div>
      <SkeletonButton delayMs={350} className="h-12 w-40 rounded-[17px]" />
    </div>
  );
}

/**
 * Referral Dashboard section skeleton matching Referral page cards.
 */
export function ReferralDashboardSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading referral dashboard" className="space-y-6">
      <SkeletonCard className="rounded-[24px] border border-black/[0.08] bg-white p-5 sm:p-6 shadow-[0_16px_46px_rgba(16,32,68,0.09)] space-y-3.5">
        <SkeletonInput delayMs={0} className="h-12 w-full rounded-xl" />
        <SkeletonButton delayMs={80} className="h-12 w-full rounded-[17px]" />
      </SkeletonCard>

      <SkeletonCard className="rounded-[24px] border border-black/[0.08] bg-white p-5 sm:p-6 shadow-[0_14px_40px_rgba(16,32,68,0.07)] space-y-4">
        <div className="flex items-center gap-4">
          <SkeletonAvatar tone="light" delayMs={100} className="h-12 w-12 rounded-full" />
          <div className="space-y-2">
            <SkeletonText delayMs={140} className="h-3 w-24 rounded-full" />
            <SkeletonText delayMs={190} className="h-7 w-20 rounded-md" />
          </div>
        </div>
        <SkeletonText delayMs={230} className="h-2.5 w-full rounded-full" />
      </SkeletonCard>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {[0, 1].map((idx) => (
          <SkeletonCard
            key={idx}
            className="rounded-[22px] border border-black/[0.08] bg-white p-5 shadow-[0_10px_30px_rgba(16,32,68,0.06)] flex items-start gap-3.5"
          >
            <SkeletonAvatar tone="light" delayMs={180 + idx * 60} className="h-10 w-10 rounded-full" />
            <div className="flex-1 space-y-2">
              <SkeletonText delayMs={220 + idx * 60} className="h-4 w-36 rounded-md" />
              <SkeletonText delayMs={260 + idx * 60} className="h-3 w-full rounded-full" />
            </div>
          </SkeletonCard>
        ))}
      </div>
    </div>
  );
}

/**
 * Reusable Admin section skeleton (rows & overview cards).
 */
export function AdminCardsSkeleton({ count = 6 }: { count?: number }) {
  return (
    <div aria-busy="true" aria-label="Loading administration data" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
      {Array.from({ length: count }).map((_, idx) => (
        <SkeletonCard
          key={idx}
          className="rounded-[22px] border border-black/[0.08] bg-white p-5 sm:p-6 shadow-sm space-y-3"
        >
          <SkeletonText delayMs={idx * 55} className="h-3 w-36 rounded-full" />
          <SkeletonText delayMs={idx * 55 + 70} className="h-8 w-20 rounded-lg" />
        </SkeletonCard>
      ))}
    </div>
  );
}

export function AdminRowsSkeleton({ count = 5 }: { count?: number }) {
  return (
    <div aria-busy="true" aria-label="Loading list rows" className="space-y-3 py-2">
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="rounded-xl border border-black/[0.06] bg-[#F8FAFD] px-4 py-3 flex items-center justify-between gap-4"
        >
          <div className="space-y-1.5 flex-1">
            <SkeletonText delayMs={idx * 50} className="h-4 w-44 rounded-md" />
            <SkeletonText delayMs={idx * 50 + 50} className="h-3 w-60 max-w-full rounded-full" />
          </div>
          <SkeletonButton delayMs={idx * 50 + 90} className="h-8 w-20 rounded-lg shrink-0" />
        </div>
      ))}
    </div>
  );
}
