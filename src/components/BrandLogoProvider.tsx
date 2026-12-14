'use client';

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ImagePlus, LogOut, Minus, Plus, Save } from 'lucide-react';
import type { BrandLogoConfig, LogoPlacement } from '@/src/shared/brand-logo';
export type { BrandLogoConfig, LogoPlacement } from '@/src/shared/brand-logo';

interface BrandLogoContextValue {
  configs: Partial<Record<LogoPlacement, BrandLogoConfig>>;
  editorEnabled: boolean;
  selectedPlacement: LogoPlacement | null;
  saveState: 'idle' | 'saving' | 'saved' | 'error';
  saveError: string | null;
  getConfig: (placement: LogoPlacement) => BrandLogoConfig;
  selectPlacement: (placement: LogoPlacement | null) => void;
  saveConfig: (
    placement: LogoPlacement,
    patch: Partial<Pick<BrandLogoConfig, 'offsetX' | 'offsetY' | 'scale'>>,
    file?: File
  ) => Promise<boolean>;
  exitEditor: () => Promise<void>;
}

const BrandLogoContext = createContext<BrandLogoContextValue | null>(null);

const DEFAULT_CONFIG: BrandLogoConfig = {
  imageUrl: null,
  offsetX: 0,
  offsetY: 0,
  scale: 1,
  version: 1,
};

const IMAGE_PLACEMENT_LABELS: Record<LogoPlacement, string> = {
  landing_navbar: 'Landing navbar logo',
  footer: 'Footer logo',
  workspace_header: 'Workspace header logo',
  workspace_menu: 'Workspace menu logo',
  auth: 'Login/signup logo',
  password_reset: 'Password reset logo',
  showcase_logo: 'Built for Every Frame wordmark',
  showcase_badge: 'Built for Every Frame badge icon',
  showcase_billboard: 'Built for Every Frame billboard icon',
  showcase_hand: 'Built for Every Frame image icon',
  showcase_app_icon: 'Built for Every Frame app icon',
  grain_tile: 'Site grain texture PNG',
};

export function BrandLogoProvider({ children }: { children: React.ReactNode }) {
  const [configs, setConfigs] = useState<Partial<Record<LogoPlacement, BrandLogoConfig>>>({});
  const [editorEnabled, setEditorEnabled] = useState(false);
  const [selectedPlacement, selectPlacement] = useState<LogoPlacement | null>(null);
  const [saveState, setSaveState] = useState<BrandLogoContextValue['saveState']>('idle');
  const [saveError, setSaveError] = useState<string | null>(null);

  const refreshConfigs = useCallback(async () => {
    const response = await fetch('/api/branding/logos', { cache: 'no-store' });
    if (!response.ok) throw new Error('Logo configuration could not be loaded.');
    const data = (await response.json()) as {
      configs?: Partial<Record<LogoPlacement, BrandLogoConfig>>;
    };
    setConfigs((current) => {
      const merged = { ...current };
      for (const [rawPlacement, config] of Object.entries(data.configs || {})) {
        const placement = rawPlacement as LogoPlacement;
        const existing = merged[placement];
        if (config && (!existing || config.version >= existing.version)) {
          merged[placement] = config;
        }
      }
      return merged;
    });
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.all([
      fetch('/api/branding/logos', { cache: 'no-store' }),
      fetch('/api/admin/logo-editor/session', { cache: 'no-store' }),
    ])
      .then(async ([logosResponse, sessionResponse]) => {
        if (!logosResponse.ok) throw new Error('Logo configuration could not be loaded.');
        const [logosData, sessionData] = await Promise.all([
          logosResponse.json(),
          sessionResponse.ok ? sessionResponse.json() : Promise.resolve({ enabled: false }),
        ]);
        if (!active) return;
        const data = logosData as {
          configs?: Partial<Record<LogoPlacement, BrandLogoConfig>>;
        };
        const session = sessionData as { enabled?: boolean };
        setConfigs(data.configs || {});
        setEditorEnabled(Boolean(session.enabled));
      })
      .catch(() => {
        if (active) setEditorEnabled(false);
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const refresh = () => void refreshConfigs().catch(() => undefined);
    const interval = window.setInterval(refresh, 15000);
    window.addEventListener('focus', refresh);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', refresh);
    };
  }, [refreshConfigs]);

  useEffect(() => {
    const grain = { ...DEFAULT_CONFIG, ...configs.grain_tile };
    const imageUrl = grain.imageUrl
      ? `url("${grain.imageUrl.replace(/["\\\n\r]/g, '')}")`
      : "url('/assets/grain-tile.png')";
    document.documentElement.style.setProperty('--clipthat-grain-image', imageUrl);
    document.documentElement.style.setProperty(
      '--clipthat-grain-size',
      `${Math.round(256 * grain.scale)}px ${Math.round(256 * grain.scale)}px`
    );
    document.documentElement.style.setProperty(
      '--clipthat-grain-position',
      `${grain.offsetX}px ${grain.offsetY}px`
    );
  }, [configs.grain_tile]);

  const getConfig = useCallback(
    (placement: LogoPlacement) => ({ ...DEFAULT_CONFIG, ...configs[placement] }),
    [configs]
  );

  const saveConfig = useCallback(
    async (
      placement: LogoPlacement,
      patch: Partial<Pick<BrandLogoConfig, 'offsetX' | 'offsetY' | 'scale'>>,
      file?: File
    ) => {
      const current = getConfig(placement);
      setSaveState('saving');
      setSaveError(null);
      try {
        const formData = new FormData();
        formData.set('placement', placement);
        formData.set('expectedVersion', String(current.version));
        formData.set('offsetX', String(patch.offsetX ?? current.offsetX));
        formData.set('offsetY', String(patch.offsetY ?? current.offsetY));
        formData.set('scale', String(patch.scale ?? current.scale));
        if (file) formData.set('file', file);

        const response = await fetch('/api/admin/logo-editor/config', {
          method: 'POST',
          body: formData,
        });
        const data = (await response.json()) as {
          config?: BrandLogoConfig;
          detail?: string;
        };
        if (!response.ok || !data.config) {
          if (response.status === 409) await refreshConfigs();
          throw new Error(data.detail || 'Logo changes could not be saved.');
        }
        setConfigs((previous) => ({ ...previous, [placement]: data.config }));
        setSaveError(null);
        setSaveState('saved');
        return true;
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Logo changes could not be saved.';
        setSaveState('error');
        setSaveError(message);
        return false;
      }
    },
    [getConfig, refreshConfigs]
  );

  const exitEditor = useCallback(async () => {
    try {
      await fetch('/api/admin/logo-editor/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: false }),
      });
    } finally {
      setEditorEnabled(false);
      selectPlacement(null);
      window.location.assign('/');
    }
  }, []);

  const selectedConfig = selectedPlacement ? getConfig(selectedPlacement) : null;
  const value = useMemo(
    () => ({
      configs,
      editorEnabled,
      selectedPlacement,
      saveState,
      saveError,
      getConfig,
      selectPlacement,
      saveConfig,
      exitEditor,
    }),
    [
      configs,
      editorEnabled,
      selectedPlacement,
      saveState,
      saveError,
      getConfig,
      saveConfig,
      exitEditor,
    ]
  );

  return (
    <BrandLogoContext.Provider value={value}>
      {children}
      {editorEnabled && (
        <aside
          aria-label="Website logo editor"
          className="fixed inset-x-3 bottom-3 z-[100] mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/15 bg-[#111318]/95 p-3 text-white shadow-[0_18px_48px_rgba(0,0,0,0.35)] backdrop-blur-xl"
        >
          <div className="min-w-[130px]">
            <p className="text-xs font-semibold">Live PNG editor</p>
            <p className="text-[11px] text-white/65">
              {selectedPlacement ? selectedPlacement.replaceAll('_', ' ') : 'Select a logo'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Select a PNG placement to customize"
              value={selectedPlacement || ''}
              onChange={(event) => {
                selectPlacement((event.target.value as LogoPlacement) || null);
              }}
              className="h-9 max-w-48 rounded-lg border border-white/15 bg-[#202329] px-2 text-xs text-white"
            >
              <option value="">Select a PNG</option>
              {Object.entries(IMAGE_PLACEMENT_LABELS).map(([placement, label]) => (
                <option key={placement} value={placement}>
                  {label}
                </option>
              ))}
            </select>
            <div className="grid grid-cols-3 gap-0.5" aria-label="Fine position adjustment">
              <span />
              <button
                type="button"
                onClick={() => {
                  if (selectedPlacement && selectedConfig) {
                    void saveConfig(selectedPlacement, { offsetY: Math.max(-28, selectedConfig.offsetY - 1) });
                  }
                }}
                disabled={!selectedPlacement || saveState === 'saving'}
                aria-label="Move logo up one pixel"
                className="h-7 w-7 rounded-md bg-white/10 disabled:opacity-40"
              >
                <ArrowUp className="mx-auto h-3.5 w-3.5" />
              </button>
              <span />
              <button
                type="button"
                onClick={() => {
                  if (selectedPlacement && selectedConfig) {
                    void saveConfig(selectedPlacement, { offsetX: Math.max(-28, selectedConfig.offsetX - 1) });
                  }
                }}
                disabled={!selectedPlacement || saveState === 'saving'}
                aria-label="Move logo left one pixel"
                className="h-7 w-7 rounded-md bg-white/10 disabled:opacity-40"
              >
                <ArrowLeft className="mx-auto h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  if (selectedPlacement && selectedConfig) {
                    void saveConfig(selectedPlacement, { offsetY: Math.min(28, selectedConfig.offsetY + 1) });
                  }
                }}
                disabled={!selectedPlacement || saveState === 'saving'}
                aria-label="Move logo down one pixel"
                className="h-7 w-7 rounded-md bg-white/10 disabled:opacity-40"
              >
                <ArrowDown className="mx-auto h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  if (selectedPlacement && selectedConfig) {
                    void saveConfig(selectedPlacement, { offsetX: Math.min(28, selectedConfig.offsetX + 1) });
                  }
                }}
                disabled={!selectedPlacement || saveState === 'saving'}
                aria-label="Move logo right one pixel"
                className="h-7 w-7 rounded-md bg-white/10 disabled:opacity-40"
              >
                <ArrowRight className="mx-auto h-3.5 w-3.5" />
              </button>
            </div>
            <button
              type="button"
              onClick={() => {
                if (!selectedPlacement || !selectedConfig) return;
                void saveConfig(selectedPlacement, {
                  scale: Math.max(0.65, Math.round((selectedConfig.scale - 0.05) * 100) / 100),
                });
              }}
              disabled={!selectedPlacement || saveState === 'saving'}
              aria-label="Shrink selected image"
              className="h-9 w-9 rounded-lg border border-white/15 bg-white/10 disabled:opacity-40"
            >
              <Minus className="mx-auto h-4 w-4" />
            </button>
            <span className="min-w-12 text-center text-xs tabular-nums">
              {selectedConfig ? `${Math.round(selectedConfig.scale * 100)}%` : '100%'}
            </span>
            <button
              type="button"
              onClick={() => {
                if (!selectedPlacement || !selectedConfig) return;
                void saveConfig(selectedPlacement, {
                  scale: Math.min(1.5, Math.round((selectedConfig.scale + 0.05) * 100) / 100),
                });
              }}
              disabled={!selectedPlacement || saveState === 'saving'}
              aria-label="Enlarge selected image"
              className="h-9 w-9 rounded-lg border border-white/15 bg-white/10 disabled:opacity-40"
            >
              <Plus className="mx-auto h-4 w-4" />
            </button>
            <label
              className={`inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-white/15 bg-white/10 px-3 text-xs ${
                !selectedPlacement || saveState === 'saving' ? 'pointer-events-none opacity-40' : ''
              }`}
            >
              <ImagePlus className="h-4 w-4" />
              Replace
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="sr-only"
                disabled={!selectedPlacement || saveState === 'saving'}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file && selectedPlacement) void saveConfig(selectedPlacement, {}, file);
                  event.currentTarget.value = '';
                }}
              />
            </label>
            <button
              type="button"
              onClick={() => void exitEditor()}
              className="inline-flex h-9 items-center gap-2 rounded-lg bg-white px-3 text-xs font-semibold text-[#111318]"
            >
              <LogOut className="h-4 w-4" />
              Exit Website
            </button>
          </div>
          <div className="flex w-full items-center gap-2 text-[11px]" aria-live="polite">
            {saveState === 'saving' ? (
              <span className="inline-flex items-center gap-1.5 text-white/75">
                <Save className="h-3.5 w-3.5 animate-pulse" /> Saving changes…
              </span>
            ) : saveState === 'error' ? (
              <span className="text-red-300">{saveError || 'Changes were not saved.'}</span>
            ) : saveState === 'saved' ? (
              <span className="text-emerald-300">Saved live</span>
            ) : (
              <span className="text-white/55">Select any PNG · Drag to move · Use the corner handle to resize</span>
            )}
          </div>
        </aside>
      )}
    </BrandLogoContext.Provider>
  );
}

export function useBrandLogo() {
  const context = useContext(BrandLogoContext);
  if (!context) throw new Error('useBrandLogo must be used within BrandLogoProvider.');
  return context;
}

