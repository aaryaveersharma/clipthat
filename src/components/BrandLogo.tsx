'use client';

import React from 'react';
import { useBrandLogo } from '@/src/components/BrandLogoProvider';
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
}

export function BrandLogo({
  placement,
  src,
  alt,
  className,
  width = 2172,
  height = 724,
  loading,
  decoding = 'async',
}: BrandLogoProps) {
  const { getConfig, ready } = useBrandLogo();
  const config = getConfig(placement);

  return (
    <span className="relative inline-flex max-w-full items-center justify-center">
      <img
        src={config.imageUrl || src}
        alt={alt}
        width={width}
        height={height}
        loading={loading}
        decoding={decoding}
        draggable={false}
        className={`${className} select-none`}
        style={{
          transform: `translate3d(${config.offsetX}px, ${config.offsetY}px, 0) scale(${config.scale})`,
          transformOrigin: 'center',
          transition: 'none',
          animation: 'none',
          visibility: ready ? 'visible' : 'hidden',
        }}
      />
    </span>
  );
}
