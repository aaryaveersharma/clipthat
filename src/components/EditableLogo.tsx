'use client';

import React, { useRef, useState } from 'react';
import { useLogoEditor } from '@/src/components/LogoEditorProvider';

interface EditableLogoProps {
  placement: string;
  defaultSrc: string;
  alt: string;
  className?: string;
  width?: number;
  height?: number;
}

export function EditableLogo({
  placement,
  defaultSrc,
  alt,
  className = '',
  width = 2172,
  height = 724,
}: EditableLogoProps) {
  const {
    isAdminEditing,
    selectedPlacement,
    setSelectedPlacement,
    getConfig,
    hasCustomConfig,
    previewConfig,
    commitConfig,
  } = useLogoEditor();

  const cfg = getConfig(placement, defaultSrc);
  const isCustom = hasCustomConfig(placement);
  const isSelected = isAdminEditing && selectedPlacement === placement;

  const [interactionMode, setInteractionMode] = useState<'none' | 'drag' | 'resize'>('none');
  const startRef = useRef<{
    clientX: number;
    clientY: number;
    posX: number;
    posY: number;
    scale: number;
  }>({ clientX: 0, clientY: 0, posX: 0, posY: 0, scale: 1 });
  const latestPatchRef = useRef<{ positionX: number; positionY: number; scale: number }>({
    positionX: cfg.positionX,
    positionY: cfg.positionY,
    scale: cfg.scale,
  });

  const handleDragStart = (e: React.PointerEvent) => {
    if (!isAdminEditing) return;
    e.preventDefault();
    e.stopPropagation();
    setSelectedPlacement(placement);
    setInteractionMode('drag');
    startRef.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      posX: cfg.positionX,
      posY: cfg.positionY,
      scale: cfg.scale,
    };
    latestPatchRef.current = {
      positionX: cfg.positionX,
      positionY: cfg.positionY,
      scale: cfg.scale,
    };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handleResizeStart = (e: React.PointerEvent) => {
    if (!isAdminEditing) return;
    e.preventDefault();
    e.stopPropagation();
    setSelectedPlacement(placement);
    setInteractionMode('resize');
    startRef.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      posX: cfg.positionX,
      posY: cfg.positionY,
      scale: cfg.scale,
    };
    latestPatchRef.current = {
      positionX: cfg.positionX,
      positionY: cfg.positionY,
      scale: cfg.scale,
    };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (interactionMode === 'none' || !isAdminEditing) return;
    const dx = e.clientX - startRef.current.clientX;
    const dy = e.clientY - startRef.current.clientY;

    if (interactionMode === 'drag') {
      const nextX = Math.max(-240, Math.min(240, Math.round(startRef.current.posX + dx)));
      const nextY = Math.max(-120, Math.min(120, Math.round(startRef.current.posY + dy)));
      latestPatchRef.current = {
        positionX: nextX,
        positionY: nextY,
        scale: startRef.current.scale,
      };
      previewConfig(placement, { positionX: nextX, positionY: nextY });
    } else if (interactionMode === 'resize') {
      const delta = (dx + dy) / 140;
      const nextScale = Math.max(0.5, Math.min(2.5, Number((startRef.current.scale + delta).toFixed(2))));
      latestPatchRef.current = {
        positionX: startRef.current.posX,
        positionY: startRef.current.posY,
        scale: nextScale,
      };
      previewConfig(placement, { scale: nextScale });
    }
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (interactionMode === 'none') return;
    setInteractionMode('none');
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {
      // Ignore capture errors
    }
    void commitConfig(placement, latestPatchRef.current);
  };

  // Standard zero-overhead render for non-editing visitors with no custom override
  if (!isAdminEditing && !isCustom) {
    return (
      <img
        src={defaultSrc}
        alt={alt}
        width={width}
        height={height}
        className={className}
      />
    );
  }

  const hasTransform =
    cfg.positionX !== 0 || cfg.positionY !== 0 || Math.abs(cfg.scale - 1) > 0.001;

  return (
    <span
      role={isAdminEditing ? 'button' : undefined}
      tabIndex={isAdminEditing ? 0 : undefined}
      aria-label={isAdminEditing ? `Edit logo: ${placement}` : undefined}
      onClick={(e) => {
        if (isAdminEditing) {
          e.preventDefault();
          e.stopPropagation();
          setSelectedPlacement(placement);
        }
      }}
      onPointerDown={handleDragStart}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      style={{
        ...(hasTransform
          ? {
              transform: `translate(${cfg.positionX}px, ${cfg.positionY}px) scale(${cfg.scale})`,
              transformOrigin: 'center center',
            }
          : {}),
        ...(isAdminEditing ? { touchAction: 'none' } : {}),
      }}
      className={`relative inline-flex items-center select-none ${
        isAdminEditing
          ? 'cursor-grab active:cursor-grabbing rounded-md ring-1 ring-white/40 hover:ring-[#0D62EB]'
          : ''
      } ${isSelected ? 'ring-2 ring-[#0D62EB] ring-offset-2 ring-offset-transparent bg-[#0D62EB]/10' : ''}`}
    >
      <img
        src={cfg.imageUrl || defaultSrc}
        alt={alt}
        width={width}
        height={height}
        draggable={false}
        className={className}
      />

      {isSelected && (
        <span
          role="slider"
          aria-label="Resize logo"
          aria-valuenow={Math.round(cfg.scale * 100)}
          tabIndex={0}
          onPointerDown={handleResizeStart}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
          style={{ touchAction: 'none' }}
          className="absolute -bottom-2 -right-2 h-4 w-4 rounded-full bg-[#0D62EB] border-2 border-white shadow-md cursor-nwse-resize z-20"
        />
      )}
    </span>
  );
}
