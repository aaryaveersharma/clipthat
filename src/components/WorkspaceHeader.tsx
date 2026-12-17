'use client';

import React from 'react';
import Link from 'next/link';
import { Coins, Menu } from 'lucide-react';
import { formatTokenCount } from '@/src/shared/clipthat-config';
import { useAuth } from '@/src/components/AuthProvider';
import { UserAvatar } from '@/src/components/UserAvatar';
import { BrandLogo } from '@/src/components/BrandLogo';
import { useNavbarScrollVisibility } from '@/src/hooks/useNavbarScrollVisibility';

import { SkeletonAvatar, SkeletonText } from '@/src/components/skeletons/SkeletonPrimitives';

interface WorkspaceHeaderProps {
  onToggleMenu?: () => void;
  menuOpen?: boolean;
}

export function WorkspaceHeader({ onToggleMenu, menuOpen = false }: WorkspaceHeaderProps) {
  const { user, loading } = useAuth();
  const navbarVisible = useNavbarScrollVisibility({ forceVisible: menuOpen });

  return (
    <header
      className={`sticky top-0 z-30 h-16 px-4 sm:px-6 bg-white/14 backdrop-blur-md border-b border-white/25 text-white transition-[transform,opacity] duration-200 ease-out will-change-transform ${
        navbarVisible
          ? 'translate-y-0 opacity-100'
          : '-translate-y-full opacity-0 pointer-events-none'
      }`}
    >
      <div className="mx-auto max-w-[1160px] h-full flex items-center justify-between gap-4">
        {/* Top-left Menu Trigger & Transparent ClipThat PNG Logo */}
        <div className="flex items-center gap-3 min-w-0">
          {onToggleMenu && (
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                onToggleMenu();
              }}
              aria-expanded={menuOpen}
              aria-label={menuOpen ? 'Close workspace menu' : 'Open workspace menu'}
              className="relative z-30 h-10 w-10 rounded-xl border border-white/35 bg-white/88 hover:bg-white text-[#141A12] flex items-center justify-center shadow-sm transition-colors shrink-0 cursor-pointer"
            >
              <Menu className="w-4 h-4 pointer-events-none" />
            </button>
          )}

          <Link
            href={user ? '/dashboard' : '/'}
            className="relative z-10 inline-flex items-center py-1 transition-opacity hover:opacity-90 shrink-0"
          >
            <BrandLogo
              placement="workspace_header"
              src="/assets/clipthat-logo-white.png"
              alt="ClipThat"
              className="h-9 sm:h-10 w-auto object-contain block"
            />
          </Link>
        </div>

        {/* Top-right Token Balance & User Profile Avatar */}
        <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
          {loading ? (
            <div className="flex items-center gap-2.5 sm:gap-3" aria-hidden="true">
              <div className="h-9 rounded-full border border-white/40 bg-white/90 px-3.5 inline-flex items-center gap-2 shadow-sm">
                <Coins className="w-3.5 h-3.5 text-[#2B74E4] shrink-0" aria-hidden="true" />
                <SkeletonText tone="light" delayMs={40} className="h-3.5 w-11 rounded-full" />
              </div>
              <SkeletonAvatar
                tone="hero"
                delayMs={110}
                className="h-9 w-9 rounded-full ring-2 ring-white/40"
              />
            </div>
          ) : user ? (
            <div className="skeleton-fade-in flex items-center gap-2.5 sm:gap-3">
              <Link
                href="/buy-tokens"
                className="h-9 rounded-full border border-white/40 bg-white/90 hover:bg-white text-[#141A12] px-3.5 inline-flex items-center gap-2 text-xs font-medium shadow-sm transition-colors whitespace-nowrap"
              >
                <Coins className="w-3.5 h-3.5 text-[#2B74E4] shrink-0" aria-hidden="true" />
                <span className="font-display text-xs sm:text-sm font-semibold tracking-tight tabular-nums">
                  {formatTokenCount(user.totalMillitokens)}
                </span>
                <span className="hidden sm:inline text-[#141A12]/70 font-medium">tokens</span>
              </Link>

              <Link
                href="/settings"
                aria-label="Account settings"
                className="rounded-full ring-2 ring-white/55 hover:ring-white transition-all"
              >
                <UserAvatar user={user} size="md" tone="dark" />
              </Link>
            </div>
          ) : (
            <Link
              href="/auth"
              className="skeleton-fade-in h-9 rounded-full bg-white text-[#141A12] px-4 inline-flex items-center text-xs font-semibold hover:bg-neutral-100 shadow-sm transition-colors whitespace-nowrap"
            >
              Sign in
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
