'use client';

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Loader2, RotateCcw, Upload, X } from 'lucide-react';
import { useAuth } from '@/src/components/AuthProvider';

export interface LogoConfigItem {
  placement: string;
  imageUrl: string;
  widthPx: number;
  heightPx: number;
  positionX: number;
  positionY: number;
  scale: number;
}

interface LogoEditorContextType {
  isAdminEditing: boolean;
  exitAdminEditing: () => void;
  selectedPlacement: string | null;
  setSelectedPlacement: (p: string | null) => void;
  getConfig: (placement: string, defaultSrc: string) => LogoConfigItem;
  hasCustomConfig: (placement: string) => boolean;
  previewConfig: (placement: string, patch: Partial<LogoConfigItem>) => void;
  commitConfig: (placement: string, patch?: Partial<LogoConfigItem>) => Promise<void>;
  resetConfig: (placement: string) => Promise<void>;
}

const ADMIN_EDIT_STORAGE_KEY = 'clipthat_admin_edit_mode';
const LOGO_CACHE_KEY = 'clipthat_logo_configs_v1';

const defaultConfigFor = (placement: string, defaultSrc: string): LogoConfigItem => ({
  placement,
  imageUrl: defaultSrc,
  widthPx: 160,
  heightPx: 48,
  positionX: 0,
  positionY: 0,
  scale: 1,
});

const LogoEditorContext = createContext<LogoEditorContextType>({
  isAdminEditing: false,
  exitAdminEditing: () => {},
  selectedPlacement: null,
  setSelectedPlacement: () => {},
  getConfig: defaultConfigFor,
  hasCustomConfig: () => false,
  previewConfig: () => {},
  commitConfig: async () => {},
  resetConfig: async () => {},
});

function mapServerConfigs(list: Array<Record<string, unknown>>): Record<string, LogoConfigItem> {
  const map: Record<string, LogoConfigItem> = {};
  for (const c of list) {
    if (!c || typeof c.placement !== 'string') continue;
    map[c.placement] = {
      placement: c.placement,
      imageUrl: String(c.image_url || ''),
      widthPx: Number(c.width_px || 160),
      heightPx: Number(c.height_px || 48),
      positionX: Number(c.position_x || 0),
      positionY: Number(c.position_y || 0),
      scale: Number(c.scale || 1),
    };
  }
  return map;
}

export function LogoEditorProvider({ children }: { children: React.ReactNode }) {
  const { adminSession, loading: authLoading } = useAuth();
  const [editFlagRequested, setEditFlagRequested] = useState(false);
  const [selectedPlacement, setSelectedPlacement] = useState<string | null>(null);
  const [configs, setConfigs] = useState<Record<string, LogoConfigItem>>({});
  const [savingStatus, setSavingStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const configsRef = useRef(configs);
  configsRef.current = configs;

  // Read cached logos & admin edit flag cleanly after mount
  useEffect(() => {
    try {
      const cached = window.localStorage.getItem(LOGO_CACHE_KEY);
      if (cached) {
        const parsed = JSON.parse(cached) as Record<string, LogoConfigItem>;
        if (parsed && typeof parsed === 'object') {
          setConfigs(parsed);
        }
      }
    } catch {
      // Ignore storage errors
    }

    const params = new URLSearchParams(window.location.search);
    if (params.get('admin_edit') === 'true') {
      try {
        window.sessionStorage.setItem(ADMIN_EDIT_STORAGE_KEY, '1');
      } catch {
        // Ignore
      }
      setEditFlagRequested(true);
    } else {
      try {
        if (window.sessionStorage.getItem(ADMIN_EDIT_STORAGE_KEY) === '1') {
          setEditFlagRequested(true);
        }
      } catch {
        // Ignore
      }
    }

    fetch('/api/admin/logos', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { configs?: Array<Record<string, unknown>> } | null) => {
        if (data && Array.isArray(data.configs)) {
          const map = mapServerConfigs(data.configs);
          setConfigs(map);
          try {
            window.localStorage.setItem(LOGO_CACHE_KEY, JSON.stringify(map));
          } catch {
            // Ignore
          }
        }
      })
      .catch(() => {});
  }, []);

  // Only allow editing when BOTH admin session is verified AND edit flag was opened via Admin Panel
  const isAdminEditing = Boolean(!authLoading && adminSession?.authenticated && editFlagRequested);

  const exitAdminEditing = useCallback(() => {
    try {
      window.sessionStorage.removeItem(ADMIN_EDIT_STORAGE_KEY);
    } catch {
      // Ignore
    }
    setEditFlagRequested(false);
    setSelectedPlacement(null);
    window.location.href = '/';
  }, []);

  const getConfig = useCallback(
    (placement: string, defaultSrc: string): LogoConfigItem => {
      return configs[placement] || defaultConfigFor(placement, defaultSrc);
    },
    [configs]
  );

  const hasCustomConfig = useCallback(
    (placement: string): boolean => Boolean(configs[placement]),
    [configs]
  );

  const previewConfig = useCallback((placement: string, patch: Partial<LogoConfigItem>) => {
    setConfigs((prev) => {
      const existing =
        prev[placement] ||
        defaultConfigFor(
          placement,
          placement.includes('white') ? '/assets/clipthat-logo-white.png' : '/assets/clipthat-logo.png'
        );
      return {
        ...prev,
        [placement]: { ...existing, ...patch },
      };
    });
  }, []);

  const commitConfig = useCallback(async (placement: string, patch?: Partial<LogoConfigItem>) => {
    const existing =
      configsRef.current[placement] ||
      defaultConfigFor(
        placement,
        placement.includes('white') ? '/assets/clipthat-logo-white.png' : '/assets/clipthat-logo.png'
      );
    const updated = patch ? { ...existing, ...patch } : existing;

    setConfigs((prev) => {
      const next = { ...prev, [placement]: updated };
      try {
        window.localStorage.setItem(LOGO_CACHE_KEY, JSON.stringify(next));
      } catch {
        // Ignore
      }
      return next;
    });

    setSavingStatus('saving');
    try {
      const res = await fetch('/api/admin/logos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          placement: updated.placement,
          imageUrl: updated.imageUrl,
          widthPx: updated.widthPx,
          heightPx: updated.heightPx,
          positionX: updated.positionX,
          positionY: updated.positionY,
          scale: updated.scale,
        }),
      });
      setSavingStatus(res.ok ? 'saved' : 'error');
      window.setTimeout(() => setSavingStatus('idle'), 1600);
    } catch {
      setSavingStatus('error');
      window.setTimeout(() => setSavingStatus('idle'), 2000);
    }
  }, []);

  const resetConfig = useCallback(async (placement: string) => {
    setConfigs((prev) => {
      const next = { ...prev };
      delete next[placement];
      try {
        window.localStorage.setItem(LOGO_CACHE_KEY, JSON.stringify(next));
      } catch {
        // Ignore
      }
      return next;
    });

    setSavingStatus('saving');
    try {
      const res = await fetch(`/api/admin/logos?placement=${encodeURIComponent(placement)}`, {
        method: 'DELETE',
      });
      setSavingStatus(res.ok ? 'saved' : 'error');
      window.setTimeout(() => setSavingStatus('idle'), 1600);
    } catch {
      setSavingStatus('error');
    }
  }, []);

  return (
    <LogoEditorContext.Provider
      value={{
        isAdminEditing,
        exitAdminEditing,
        selectedPlacement,
        setSelectedPlacement,
        getConfig,
        hasCustomConfig,
        previewConfig,
        commitConfig,
        resetConfig,
      }}
    >
      {children}
      {isAdminEditing && <AdminEditBar savingStatus={savingStatus} />}
    </LogoEditorContext.Provider>
  );
}

export function useLogoEditor() {
  return useContext(LogoEditorContext);
}

function AdminEditBar({ savingStatus }: { savingStatus: 'idle' | 'saving' | 'saved' | 'error' }) {
  const {
    isAdminEditing,
    exitAdminEditing,
    selectedPlacement,
    setSelectedPlacement,
    commitConfig,
    resetConfig,
    getConfig,
  } = useLogoEditor();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);

  if (!isAdminEditing) return null;

  const currentCfg = selectedPlacement
    ? getConfig(
        selectedPlacement,
        selectedPlacement.includes('white')
          ? '/assets/clipthat-logo-white.png'
          : '/assets/clipthat-logo.png'
      )
    : null;

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !selectedPlacement) return;

    setUploading(true);
    try {
      const formData = new FormData();
      formData.append('placement', selectedPlacement);
      formData.append('file', file);
      const res = await fetch('/api/admin/logos/upload', {
        method: 'POST',
        body: formData,
      });
      const data = (await res.json().catch(() => null)) as { imageUrl?: string } | null;
      if (res.ok && data?.imageUrl) {
        await commitConfig(selectedPlacement, { imageUrl: data.imageUrl });
      }
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[90] w-[calc(100%-1.5rem)] max-w-2xl bg-[#101114]/95 text-white backdrop-blur-md px-4 py-3 rounded-2xl border border-white/25 shadow-2xl flex flex-wrap items-center justify-between gap-3 text-xs">
      <div className="flex items-center gap-2 shrink-0">
        <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
        <span className="font-semibold">Logo Editor</span>
        {savingStatus === 'saving' && (
          <span className="inline-flex items-center gap-1 text-[11px] text-white/70">
            <Loader2 className="w-3 h-3 animate-spin" /> Saving
          </span>
        )}
        {savingStatus === 'saved' && (
          <span className="text-[11px] text-emerald-400 font-medium">Saved</span>
        )}
        {savingStatus === 'error' && (
          <span className="text-[11px] text-red-400 font-medium">Save failed</span>
        )}
      </div>

      {selectedPlacement && currentCfg ? (
        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          <span className="text-white/70 font-mono text-[11px] truncate max-w-[130px]">
            {selectedPlacement}
          </span>

          <button
            type="button"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
            className="px-2.5 py-1.5 rounded-xl bg-[#0D62EB] hover:bg-[#0b53c7] font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            {uploading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Upload className="w-3.5 h-3.5" />
            )}
            <span>Replace</span>
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/svg+xml"
            className="hidden"
            onChange={handleFileUpload}
          />

          <div className="flex items-center gap-1.5 text-[11px] text-white/85">
            <button
              type="button"
              onClick={() =>
                void commitConfig(selectedPlacement, {
                  scale: Math.max(0.5, Number((currentCfg.scale - 0.1).toFixed(2))),
                })
              }
              aria-label="Shrink logo"
              className="h-7 w-7 rounded-lg bg-white/10 hover:bg-white/20 font-bold cursor-pointer"
            >
              -
            </button>
            <span className="font-mono tabular-nums w-10 text-center">
              {currentCfg.scale.toFixed(2)}x
            </span>
            <button
              type="button"
              onClick={() =>
                void commitConfig(selectedPlacement, {
                  scale: Math.min(2.5, Number((currentCfg.scale + 0.1).toFixed(2))),
                })
              }
              aria-label="Enlarge logo"
              className="h-7 w-7 rounded-lg bg-white/10 hover:bg-white/20 font-bold cursor-pointer"
            >
              +
            </button>
          </div>

          <button
            type="button"
            onClick={() => void resetConfig(selectedPlacement)}
            title="Reset logo position, size, and image to default"
            className="h-7 px-2 rounded-lg bg-white/10 hover:bg-white/20 text-white/80 hover:text-white inline-flex items-center gap-1 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Reset</span>
          </button>

          <button
            type="button"
            onClick={() => setSelectedPlacement(null)}
            aria-label="Deselect logo"
            className="h-7 w-7 rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      ) : (
        <span className="text-white/65">Tap or click any ClipThat logo to drag, resize, or replace</span>
      )}

      <button
        type="button"
        onClick={exitAdminEditing}
        className="px-3.5 py-1.5 rounded-xl bg-white text-[#101114] font-bold hover:bg-neutral-200 cursor-pointer shrink-0"
      >
        Exit Website
      </button>
    </div>
  );
}
