'use client';

import React from 'react';

export type SkeletonTone = 'light' | 'hero' | 'dark' | 'selected';

interface SkeletonBaseProps {
  className?: string;
  tone?: SkeletonTone;
  delayMs?: number;
  breathe?: boolean;
  children?: React.ReactNode;
}

const TONE_CLASS: Record<SkeletonTone, string> = {
  light: 'bg-[#E3E7EE]',
  hero: 'bg-[#DCE6F7]/95',
  dark: 'bg-white/12 skeleton-shimmer-dark',
  selected: 'bg-[#AEB5BF]',
};

export function SkeletonBase({
  className = '',
  tone = 'light',
  delayMs = 0,
  breathe = false,
  children,
}: SkeletonBaseProps) {
  const style = delayMs
    ? ({ '--skeleton-delay': `${delayMs}ms` } as React.CSSProperties)
    : undefined;

  return (
    <div
      aria-hidden="true"
      style={style}
      className={`skeleton-shimmer ${TONE_CLASS[tone]} ${breathe ? 'skeleton-breathe' : ''} ${className}`}
    >
      {children}
    </div>
  );
}

export function SkeletonText({
  className = 'h-4 w-40 rounded-full',
  tone = 'light',
  delayMs = 0,
  breathe = false,
}: Omit<SkeletonBaseProps, 'children'>) {
  return (
    <SkeletonBase
      tone={tone}
      delayMs={delayMs}
      breathe={breathe}
      className={className}
    />
  );
}

export function SkeletonButton({
  className = 'h-10 w-32 rounded-xl',
  tone = 'light',
  delayMs = 0,
  breathe = false,
}: Omit<SkeletonBaseProps, 'children'>) {
  return (
    <SkeletonBase
      tone={tone}
      delayMs={delayMs}
      breathe={breathe}
      className={className}
    />
  );
}

export function SkeletonAvatar({
  className = 'h-9 w-9 rounded-full',
  tone = 'hero',
  delayMs = 80,
  breathe = true,
}: Omit<SkeletonBaseProps, 'children'>) {
  return (
    <SkeletonBase
      tone={tone}
      delayMs={delayMs}
      breathe={breathe}
      className={`shrink-0 ${className}`}
    />
  );
}

export function SkeletonInput({
  className = 'h-11 w-full rounded-xl',
  tone = 'light',
  delayMs = 120,
}: Omit<SkeletonBaseProps, 'children' | 'breathe'>) {
  return <SkeletonBase tone={tone} delayMs={delayMs} className={className} />;
}

export function SkeletonCard({
  className = 'rounded-[22px] border border-black/[0.08] bg-white p-5 shadow-sm',
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div aria-hidden="true" className={className}>
      {children}
    </div>
  );
}
