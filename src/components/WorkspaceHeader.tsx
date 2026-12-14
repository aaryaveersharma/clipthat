'use client';

import React from 'react';
import Link from 'next/link';
import { Coins, Menu } from 'lucide-react';
import { formatTokenCount } from '@/src/shared/clipthat-config';
import { useAuth } from '@/src/components/AuthProvider';
import { UserAvatar } from '@/src/components/UserAvatar';

interface WorkspaceHeaderProps {
  onToggleMenu?: () => void;
  menuOpen?: boolean;
}

export function WorkspaceHeader({ onToggleMenu, menuOpen = false }: WorkspaceHeaderProps) {
  const { user } = useAuth();

  return (
    <header className="sticky top-0 z-30 h-16 px-4 sm:px-6 bg-white/14 backdrop-blur-md border-b border-white/25 text-white">
      <div className="mx-auto max-w-[1160px] h-full flex items-center justify-between gap-4">
        {/* Top-left Menu Trigger & Official ClipThat PNG Logo */}
        <div className="flex items-center gap-3 min-w-0">
          {onToggleMenu && (
            <button
              type="button"
              onClick={onToggleMenu}
              aria-expanded={menuOpen}
              aria-label={menuOpen ? 'Close workspace menu' : 'Open workspace menu'}
              className="h-10 w-10 rounded-xl border border-white/35 bg-white/88 hover:bg-white text-[#141A12] flex items-center justify-center shadow-sm transition-colors shrink-0 cursor-pointer"
            >
              <Menu className="w-4 h-4" />
            </button>
          )}

          <Link
            href={user ? '/dashboard' : '/'}
            className="inline-flex items-center rounded-xl bg-white/92 hover:bg-white px-3 py-1.5 shadow-sm transition-colors shrink-0"
          >
            <img
              src="/assets/clipthat-logo.png"
              alt="ClipThat"
              width={1274}
              height={296}
              className="h-5 sm:h-[22px] w-auto object-contain block"
            />
          </Link>
        </div>

        {/* Top-right Token Balance & User Profile Avatar */}
        <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
          {user ? (
            <>
              <Link
                href="/buy-tokens"
                className="h-9 rounded-full border border-white/40 bg-white/90 hover:bg-white text-[#141A12] px-3.5 inline-flex items-center gap-2 text-xs font-medium shadow-sm transition-colors whitespace-nowrap"
              >
                <Coins className="w-3.5 h-3.5 text-[#2B74E4] shrink-0" aria-hidden="true" />
                <span className="font-mono tabular-nums font-semibold">
                  {formatTokenCount(user.totalMillitokens)}
                </span>
                <span className="hidden sm:inline text-[#141A12]/70">tokens</span>
              </Link>

              <Link
                href="/settings"
                aria-label="Account settings"
                className="rounded-full ring-2 ring-white/55 hover:ring-white transition-all"
              >
                <UserAvatar user={user} size="md" tone="dark" />
              </Link>
            </>
          ) : (
            <Link
              href="/auth"
              className="h-9 rounded-full bg-white text-[#141A12] px-4 inline-flex items-center text-xs font-semibold hover:bg-neutral-100 shadow-sm transition-colors whitespace-nowrap"
            >
              Sign in
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
