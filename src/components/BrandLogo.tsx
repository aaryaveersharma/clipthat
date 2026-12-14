'use client';

import React, { useRef, useState } from 'react';
import { useBrandLogo } from '@/src/components/BrandLogoProvider';
import type { BrandLogoConfig, LogoPlacement } from '@/src/shared/brand-logo';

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

interface DragState {
  pointerId: number;
  startX: number;
  startY: number;
  offsetX: number;
  offsetY: number;
  scale: number;
  resizing: boolean;
  moved: boolean;
}

const clampOffset = (value: number) => Math.max(-28, Math.min(28, value));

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
  const {
    editorEnabled,
    selectedPlacement,
    saveState,
    getConfig,
    selectPlacement,
    saveConfig,
  } = useBrandLogo();
  const persisted = getConfig(placement);
  const [preview, setPreview] = useState<BrandLogoConfig | null>(null);
  const drag = useRef<DragState | null>(null);
  const selected = editorEnabled && selectedPlacement === placement;
  const config = preview ?? persisted;

  const finishInteraction = (pointerId: number) => {
    const currentDrag = drag.current;
    if (!currentDrag || currentDrag.pointerId !== pointerId) return;
    drag.current = null;
    if (currentDrag.moved) {
      const next = preview ?? persisted;
      void saveConfig(placement, {
        offsetX: next.offsetX,
        offsetY: next.offsetY,
        scale: next.scale,
      }).then((saved) => {
        setPreview(null);
      });
    }
  };

  return (
    <span
      data-brand-logo={placement}
      className={`relative inline-flex max-w-full items-center justify-center ${
        editorEnabled ? 'touch-none' : ''
      }`}
      onPointerDown={(event) => {
        if (!editorEnabled) return;
        event.preventDefault();
        event.stopPropagation();
        if (saveState === 'saving') return;
        selectPlacement(placement);
        const target = event.target as HTMLElement;
        const resizing = target.dataset.resizeHandle === 'true';
        drag.current = {
          pointerId: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
          offsetX: config.offsetX,
          offsetY: config.offsetY,
          scale: config.scale,
          resizing,
          moved: false,
        };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        const currentDrag = drag.current;
        if (!editorEnabled || saveState === 'saving' || !currentDrag || currentDrag.pointerId !== event.pointerId) return;
        const dx = event.clientX - currentDrag.startX;
        const dy = event.clientY - currentDrag.startY;
        if (Math.abs(dx) + Math.abs(dy) > 2) currentDrag.moved = true;

        if (currentDrag.resizing) {
          const change = (dx - dy) / 180;
          setPreview({
            ...persisted,
            scale: Math.max(0.65, Math.min(1.5, Math.round((currentDrag.scale + change) * 100) / 100)),
          });
        } else {
          setPreview({
            ...persisted,
            offsetX: clampOffset(currentDrag.offsetX + dx),
            offsetY: clampOffset(currentDrag.offsetY + dy),
          });
        }
      }}
      onPointerUp={(event) => finishInteraction(event.pointerId)}
      onPointerCancel={(event) => finishInteraction(event.pointerId)}
      onClick={(event) => {
        if (!editorEnabled) return;
        event.preventDefault();
        event.stopPropagation();
        if (saveState === 'saving') return;
        selectPlacement(placement);
      }}
      onLostPointerCapture={(event) => finishInteraction(event.pointerId)}
      aria-label={editorEnabled ? `Select ${placement.replaceAll('_', ' ')} logo` : undefined}
    >
      <img
        src={config.imageUrl || src}
        alt={alt}
        width={width}
        height={height}
        loading={loading}
        decoding={decoding}
        draggable={false}
        className={`${className} ${editorEnabled ? 'select-none' : ''}`}
        style={{
          transform: `translate3d(${config.offsetX}px, ${config.offsetY}px, 0) scale(${config.scale})`,
          transformOrigin: 'center',
          transition: editorEnabled ? 'none' : 'transform 120ms ease-out',
        }}
      />
      {selected && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-[-5px] rounded-sm border-2 border-[#2B74E4] shadow-[0_0_0_2px_white]"
        >
          <span
            data-resize-handle="true"
            className="pointer-events-auto absolute -bottom-2 -right-2 h-4 w-4 rounded-full border-2 border-white bg-[#2B74E4] shadow"
          />
        </span>
      )}
    </span>
  );
}
