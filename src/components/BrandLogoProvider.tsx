'use client';

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { BrandLogoConfig, LogoPlacement } from '@/src/shared/brand-logo';
export type { BrandLogoConfig, LogoPlacement } from '@/src/shared/brand-logo';

interface BrandLogoContextValue {
  configs: Partial<Record<LogoPlacement, BrandLogoConfig>>;
  getConfig: (placement: LogoPlacement) => BrandLogoConfig;
}

const BrandLogoContext = createContext<BrandLogoContextValue | null>(null);

const DEFAULT_CONFIG: BrandLogoConfig = {
  imageUrl: null,
  offsetX: 0,
  offsetY: 0,
  scale: 1,
  version: 1,
};

export function BrandLogoProvider({ children }: { children: React.ReactNode }) {
  const [configs, setConfigs] = useState<Partial<Record<LogoPlacement, BrandLogoConfig>>>({});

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
    void fetch('/api/branding/logos', { cache: 'no-store' })
      .then(async (response) => {
        if (!response.ok) throw new Error('Logo configuration could not be loaded.');
        return (await response.json()) as {
          configs?: Partial<Record<LogoPlacement, BrandLogoConfig>>;
        };
      })
      .then((data) => {
        if (active) setConfigs(data.configs || {});
      })
      .catch(() => undefined);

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
  const value = useMemo(() => ({ configs, getConfig }), [configs, getConfig]);

  return <BrandLogoContext.Provider value={value}>{children}</BrandLogoContext.Provider>;
}

export function useBrandLogo() {
  const context = useContext(BrandLogoContext);
  if (!context) throw new Error('useBrandLogo must be used within BrandLogoProvider.');
  return context;
}
