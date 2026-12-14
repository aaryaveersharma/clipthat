'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { PublicUserProfile, SubtitleCustomization, TokenLedgerEntry } from '@/src/shared/types';

export const PENDING_URL_STORAGE_KEY = 'clipthat_pending_youtube_url_v1';
export const PENDING_REF_STORAGE_KEY = 'clipthat_pending_ref_code_v1';

export function savePendingUrl(url: string): void {
  const trimmed = url.trim();
  if (!trimmed) return;
  try {
    window.sessionStorage.setItem(PENDING_URL_STORAGE_KEY, trimmed);
    window.localStorage.setItem(PENDING_URL_STORAGE_KEY, trimmed);
  } catch {
    // Ignore storage quota/privacy restrictions
  }
}

export function readPendingUrl(): string {
  try {
    return (
      window.sessionStorage.getItem(PENDING_URL_STORAGE_KEY) ||
      window.localStorage.getItem(PENDING_URL_STORAGE_KEY) ||
      ''
    );
  } catch {
    return '';
  }
}

export function clearPendingUrl(): void {
  try {
    window.sessionStorage.removeItem(PENDING_URL_STORAGE_KEY);
    window.localStorage.removeItem(PENDING_URL_STORAGE_KEY);
  } catch {
    // Ignore
  }
}

export function savePendingReferralCode(code: string): void {
  const clean = code.trim().toUpperCase();
  if (!clean) return;
  try {
    window.sessionStorage.setItem(PENDING_REF_STORAGE_KEY, clean);
    document.cookie = `clipthat_ref_code=${encodeURIComponent(clean)}; Path=/; Max-Age=3600; SameSite=Lax`;
  } catch {
    // Ignore
  }
}

export function readPendingReferralCode(): string {
  try {
    return (window.sessionStorage.getItem(PENDING_REF_STORAGE_KEY) || '').trim().toUpperCase();
  } catch {
    return '';
  }
}

export function clearPendingReferralCode(): void {
  try {
    window.sessionStorage.removeItem(PENDING_REF_STORAGE_KEY);
    document.cookie = 'clipthat_ref_code=; Path=/; Max-Age=0; SameSite=Lax';
  } catch {
    // Ignore
  }
}

interface AdminSessionStatus {
  authenticated: boolean;
  email: string;
}

interface AuthContextValue {
  user: PublicUserProfile | null;
  ledger: TokenLedgerEntry[];
  adminSession: AdminSessionStatus | null;
  loading: boolean;
  supabaseConfigured: boolean;
  googleOAuthConfigured: boolean;
  refreshUser: () => Promise<PublicUserProfile | null>;
  logout: () => Promise<void>;
  updatePreferences: (patch: {
    name?: string;
    defaultShorts?: number;
    subtitleSettings?: Partial<SubtitleCustomization>;
  }) => Promise<PublicUserProfile | null>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<PublicUserProfile | null>(null);
  const [ledger, setLedger] = useState<TokenLedgerEntry[]>([]);
  const [adminSession, setAdminSession] = useState<AdminSessionStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [supabaseConfigured, setSupabaseConfigured] = useState(true);
  const [googleOAuthConfigured, setGoogleOAuthConfigured] = useState(false);

  const refreshUser = useCallback(async (): Promise<PublicUserProfile | null> => {
    try {
      const res = await fetch('/api/auth/me', { cache: 'no-store' });
      if (!res.ok) {
        setUser(null);
        setLedger([]);
        setAdminSession(null);
        return null;
      }
      const data = (await res.json()) as {
        authenticated: boolean;
        user: PublicUserProfile | null;
        ledger?: TokenLedgerEntry[];
        adminSession?: AdminSessionStatus | null;
        supabaseConfigured?: boolean;
        googleOAuthConfigured?: boolean;
      };
      setSupabaseConfigured(data.supabaseConfigured !== false);
      setGoogleOAuthConfigured(Boolean(data.googleOAuthConfigured));
      setAdminSession(data.adminSession?.authenticated ? data.adminSession : null);
      if (data.authenticated && data.user) {
        setUser(data.user);
        setLedger(Array.isArray(data.ledger) ? data.ledger : []);
        return data.user;
      }
      setUser(null);
      setLedger([]);
      return null;
    } catch {
      setUser(null);
      setAdminSession(null);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshUser();
  }, [refreshUser]);

  const logout = useCallback(async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } finally {
      setUser(null);
      setLedger([]);
      setAdminSession(null);
    }
  }, []);

  const updatePreferences = useCallback(
    async (patch: {
      name?: string;
      defaultShorts?: number;
      subtitleSettings?: Partial<SubtitleCustomization>;
    }) => {
      const res = await fetch('/api/auth/me', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as { user?: PublicUserProfile };
      if (data.user) {
        setUser(data.user);
        return data.user;
      }
      return null;
    },
    []
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        ledger,
        adminSession,
        loading,
        supabaseConfigured,
        googleOAuthConfigured,
        refreshUser,
        logout,
        updatePreferences,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}
