'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useBrandLogo } from '@/src/components/BrandLogoProvider';
import { SkeletonBase, type SkeletonTone } from '@/src/components/skeletons/SkeletonPrimitives';
import type { LogoPlacement } from '@/src/shared/brand-logo';

interface BrandLogoProps {
  placement: LogoPlacement;
  src: string;
  alt: string;
  className: string;
  width?: number;
  height?: number;
  loading?: 'eager' | 'lazy';
  decoding?: 'async' | 'auto' | 'sync';
  skeletonTone?: SkeletonTone;
}

const SQUARE_ICON_PLACEMENTS = new Set<LogoPlacement>([
  'showcase_badge',
  'showcase_billboard',
  'showcase_hand',
  'showcase_app_icon',
]);

const DARK_SURFACE_PLACEMENTS = new Set<LogoPlacement>([
  'workspace_header',
  'workspace_menu',
  'footer',
  'showcase_badge',
  'showcase_billboard',
]);

export function BrandLogo({
  placement,
  src,
  alt,
  className,
  width,
  height,
  loading,
  decoding = 'async',
  skeletonTone,
}: BrandLogoProps) {
  const { getConfig, ready } = useBrandLogo();
  const config = getConfig(placement);
  const resolvedSrc = config.imageUrl || src;

  const isSquareIcon =
    SQUARE_ICON_PLACEMENTS.has(placement) || resolvedSrc.includes('clipthat-icon');

  // Match exact PNG natural dimensions (`296x296` 1:1 icon vs `2172x724` 3:1 wordmark)
  const resolvedWidth = width ?? (isSquareIcon ? 296 : 2172);
  const resolvedHeight = height ?? (isSquareIcon ? 296 : 724);
  const effectiveTone: SkeletonTone =
    skeletonTone ?? (DARK_SURFACE_PLACEMENTS.has(placement) ? 'hero' : 'light');

  const imgRef = useRef<HTMLImageElement | null>(null);
  const [imgLoaded, setImgLoaded] = useState(false);

  useEffect(() => {
    const img = imgRef.current;
    if (img && img.complete && img.naturalWidth > 0) {
      setImgLoaded(true);
    } else {
      setImgLoaded(false);
    }
  }, [resolvedSrc]);

  const showImage = ready && imgLoaded;

  return (
    <span
      className="relative inline-flex max-w-full max-h-full items-center justify-center shrink-0"
      style={{ aspectRatio: `${resolvedWidth} / ${resolvedHeight}` }}
    >
      {!showImage && (
        <SkeletonBase
          tone={effectiveTone}
          className={`absolute inset-0 ${
            isSquareIcon ? 'rounded-lg' : 'rounded-full'
          }`}
        />
      )}
      <img
        ref={imgRef}
        src={resolvedSrc}
        alt={alt}
        width={resolvedWidth}
        height={resolvedHeight}
        loading={loading}
        decoding={decoding}
        draggable={false}
        onLoad={() => setImgLoaded(true)}
        onError={() => setImgLoaded(true)}
        className={`${className} select-none ${
          showImage ? 'opacity-100' : 'opacity-0'
        } transition-opacity duration-150`}
        style={{
          transform: `translate3d(${config.offsetX}px, ${config.offsetY}px, 0) scale(${config.scale})`,
          transformOrigin: 'center',
          animation: 'none',
        }}
      />
    </span>
  );
}
