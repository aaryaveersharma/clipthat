'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { Coins, Menu } from 'lucide-react';
import { formatTokenCount } from '@/src/shared/clipthat-config';
import { useAuth } from '@/src/components/AuthProvider';
import { DashboardDrawer } from '@/src/components/DashboardDrawer';
import { UserAvatar } from '@/src/components/UserAvatar';

interface WorkspaceHeaderProps {
  tone?: 'dark' | 'light' | 'green' | 'blue';
}

export function WorkspaceHeader({ tone = 'dark' }: WorkspaceHeaderProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const { user } = useAuth();

  const isDark = tone === 'dark';
  const headerClasses = isDark
    ? 'bg-black/85 border-b border-white/[0.08] text-white'
    : 'bg-black/15 border-b border-white/20 text-white backdrop-blur-md';

  const buttonClasses = isDark
    ? 'border border-white/12 bg-white/[0.04] hover:bg-white/[0.1] text-white'
    : 'border border-white/25 bg-black/20 hover:bg-black/35 text-white';

  return (
    <>
      <header className={`sticky top-0 z-30 h-16 px-4 sm:px-6 ${headerClasses}`}>
        <div className="mx-auto max-w-[1200px] h-full flex items-center justify-between gap-4">
          {/* Top-left Menu Trigger & Brand Wordmark */}
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="Open workspace menu"
              className={`h-10 w-10 rounded-xl flex items-center justify-center transition-colors shrink-0 cursor-pointer ${buttonClasses}`}
            >
              <Menu className="w-4 h-4" />
            </button>

            <Link
              href="/dashboard"
              className="font-display text-lg font-semibold tracking-tight text-white hover:opacity-85 transition-opacity whitespace-nowrap"
            >
              ClipThat
            </Link>
          </div>

          {/* Top-right Token Balance & User Profile Avatar */}
          <div className="flex items-center gap-3 shrink-0">
            {user ? (
              <>
                <Link
                  href="/buy-tokens"
                  className={`h-9 rounded-full px-3.5 inline-flex items-center gap-2 text-xs font-medium transition-colors whitespace-nowrap ${buttonClasses}`}
                >
                  <Coins className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="font-mono tabular-nums font-semibold">
                    {formatTokenCount(user.totalMillitokens)}
                  </span>
                  <span className="hidden sm:inline opacity-75">tokens</span>
                </Link>

                <Link
                  href="/settings"
                  aria-label="Account settings"
                  className="rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
                >
                  <UserAvatar user={user} size="md" tone="dark" />
                </Link>
              </>
            ) : (
              <Link
                href="/auth"
                className="h-9 rounded-full bg-white text-black px-4 inline-flex items-center text-xs font-semibold hover:bg-neutral-200 transition-colors whitespace-nowrap"
              >
                Sign in
              </Link>
            )}
          </div>
        </div>
      </header>

      <DashboardDrawer open={drawerOpen} onClose={() => setDrawerOpen(false)} />
    </>
  );
}
