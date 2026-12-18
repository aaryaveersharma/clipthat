'use client';

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { getSupabaseBrowserClient } from '@/src/lib/supabase/client';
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
  defaultCaptionPage: 1 | 2;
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
  const [defaultCaptionPage, setDefaultCaptionPage] = useState<1 | 2>(1);
  const [loading, setLoading] = useState(true);
  const [supabaseConfigured, setSupabaseConfigured] = useState(true);
  const [googleOAuthConfigured, setGoogleOAuthConfigured] = useState(false);
  const initialLoadSettledRef = useRef(false);

  const refreshUser = useCallback(async (): Promise<PublicUserProfile | null> => {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const res = await fetch('/api/auth/me', {
          cache: 'no-store',
          credentials: 'same-origin',
        });
        if (!res.ok) {
          if (attempt === 0 && res.status >= 500) {
            await new Promise((r) => setTimeout(r, 200));
            continue;
          }
          setUser(null);
          setLedger([]);
          setAdminSession(null);
          initialLoadSettledRef.current = true;
          setLoading(false);
          return null;
        }
        const data = (await res.json()) as {
          authenticated: boolean;
          user: PublicUserProfile | null;
          ledger?: TokenLedgerEntry[];
          adminSession?: AdminSessionStatus | null;
          defaultCaptionPage?: 1 | 2;
          supabaseConfigured?: boolean;
          googleOAuthConfigured?: boolean;
        };
        setSupabaseConfigured(data.supabaseConfigured !== false);
        setGoogleOAuthConfigured(Boolean(data.googleOAuthConfigured));
        setAdminSession(data.adminSession?.authenticated ? data.adminSession : null);
        if (data.defaultCaptionPage === 1 || data.defaultCaptionPage === 2) {
          setDefaultCaptionPage(data.defaultCaptionPage);
        }
        if (data.authenticated && data.user) {
          setUser(data.user);
          setLedger(Array.isArray(data.ledger) ? data.ledger : []);
          initialLoadSettledRef.current = true;
          setLoading(false);
          return data.user;
        }
        setUser(null);
        setLedger([]);
        initialLoadSettledRef.current = true;
        setLoading(false);
        return null;
      } catch {
        if (attempt === 0) {
          await new Promise((r) => setTimeout(r, 250));
          continue;
        }
        setUser(null);
        setAdminSession(null);
        initialLoadSettledRef.current = true;
        setLoading(false);
        return null;
      }
    }
    setLoading(false);
    return null;
  }, []);

  useEffect(() => {
    void refreshUser();

    const browserClient = getSupabaseBrowserClient();
    if (!browserClient) return;

    const {
      data: { subscription },
    } = browserClient.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') {
        setUser(null);
        setLedger([]);
      } else if (
        (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') &&
        initialLoadSettledRef.current
      ) {
        void refreshUser();
      }
    });

    return () => {
      subscription.unsubscribe();
    };
  }, [refreshUser]);

  const logout = useCallback(async () => {
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'same-origin',
      });
      await getSupabaseBrowserClient()?.auth.signOut().catch(() => {});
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
        defaultCaptionPage,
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
