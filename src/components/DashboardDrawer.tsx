'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  BadgePercent,
  Clock,
  Coins,
  Gamepad2,
  Gift,
  HelpCircle,
  LayoutDashboard,
  LogIn,
  LogOut,
  Mail,
  Mic2,
  Settings,
  ShieldCheck,
  Video,
  X,
} from 'lucide-react';
import { formatTokenCount } from '@/src/shared/clipthat-config';
import { useAuth } from '@/src/components/AuthProvider';
import { UserAvatar } from '@/src/components/UserAvatar';
import { BrandLogo } from '@/src/components/BrandLogo';

interface DashboardDrawerProps {
  open: boolean;
  onClose: () => void;
}

export function DashboardDrawer({ open, onClose }: DashboardDrawerProps) {
  const pathname = usePathname();
  const { user, adminSession, logout } = useAuth();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const handleSignOut = async () => {
    await logout();
    onClose();
    window.location.assign('/');
  };

  const primaryItems = [
    { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { href: '/your-videos', label: 'Your Videos', icon: Video },
    { href: '/referral', label: 'Refer & Earn', icon: Gift },
    { href: '/clipper-hub', label: 'Clipper Hub', icon: Clock },
    { href: '/buy-tokens', label: 'Buy Tokens', icon: Coins },
  ];

  const secondaryItems = [
    { href: '/pricing', label: 'Pricing Plans', icon: BadgePercent },
    { href: '/gaming', label: 'Gaming Clips', icon: Gamepad2 },
    { href: '/podcast', label: 'Podcast Cuts', icon: Mic2 },
    { href: 'mailto:contact@clipthat.in', label: 'Contact', icon: Mail, external: true },
    { href: '/support', label: 'Creator Guide', icon: HelpCircle },
    { href: '/settings', label: 'Account Settings', icon: Settings },
    ...(adminSession?.authenticated
      ? [{ href: '/admin', label: 'Admin Panel', icon: ShieldCheck }]
      : []),
  ];

  return (
    <aside
      aria-label="Workspace Navigation"
      aria-hidden={!open}
      className={`fixed inset-y-0 left-0 z-40 w-[272px] bg-[#101114] text-white border-r border-white/[0.08] flex flex-col justify-between transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${
        open ? 'translate-x-0 pointer-events-auto' : '-translate-x-full pointer-events-none'
      }`}
    >
      {/* Top: Brand PNG & Main Refero-style navigation */}
      <div className="flex flex-col min-h-0 overflow-y-auto">
        <div className="px-4 h-16 flex items-center justify-between border-b border-white/[0.06]">
          <Link
            href={user ? '/dashboard' : '/'}
            onClick={onClose}
            className="relative z-10 inline-flex items-center py-1 hover:opacity-90 transition-opacity"
          >
            <BrandLogo
              placement="workspace_menu"
              src="/assets/clipthat-logo-white.png"
              alt="ClipThat"
              className="h-8 sm:h-9 w-auto object-contain block"
            />
          </Link>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close navigation menu"
            className="relative z-20 h-9 w-9 rounded-xl text-neutral-400 hover:text-white hover:bg-white/[0.08] flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="w-4 h-4 pointer-events-none" />
          </button>
        </div>

        <nav className="px-3 pt-4 space-y-1" aria-label="Primary Workspace Links">
          {primaryItems.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href || pathname.startsWith(item.href + '/');
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={onClose}
                className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-[14px] font-medium transition-colors min-h-[44px] whitespace-nowrap ${
                  active
                    ? 'bg-white text-[#101114] shadow-sm'
                    : 'text-neutral-200 hover:text-white hover:bg-white/[0.07]'
                }`}
              >
                <Icon className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
                <span className="truncate">{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="my-4 mx-4 h-px bg-white/[0.08]" />

        <nav className="px-3 space-y-1" aria-label="Account and Support Links">
          {secondaryItems.map((item) => {
            const Icon = item.icon;
            const active = !item.external && (pathname === item.href || pathname.startsWith(item.href + '/'));
            return (
              <a
                key={item.href}
                href={item.href}
                {...(item.external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
                onClick={item.external ? undefined : onClose}
                className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-[14px] font-medium transition-colors min-h-[44px] whitespace-nowrap ${
                  active
                    ? 'bg-white text-[#101114] shadow-sm'
                    : 'text-neutral-300 hover:text-white hover:bg-white/[0.07]'
                }`}
              >
                <Icon className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
                <span className="truncate">{item.label}</span>
              </a>
            );
          })}
        </nav>
      </div>

      {/* Bottom: Account card + Sign Out pinned at bottom */}
      <div className="p-3.5 border-t border-white/[0.08] space-y-2.5 bg-[#0C0D10]">
        {user && (
          <div className="flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-xl bg-white/[0.04] border border-white/[0.07]">
            <div className="flex items-center gap-2.5 min-w-0">
              <UserAvatar user={user} size="sm" tone="dark" />
              <div className="min-w-0">
                <p className="text-xs font-medium text-white truncate">{user.name}</p>
                <p className="text-[11px] text-neutral-400 truncate">{user.email}</p>
              </div>
            </div>
            <div className="text-right shrink-0">
              <p className="text-xs font-semibold tracking-tight tabular-nums text-white">
                {formatTokenCount(user.totalMillitokens)}
              </p>
              <p className="text-[10px] text-neutral-500 font-medium">tokens</p>
            </div>
          </div>
        )}

        {user ? (
          <button
            type="button"
            onClick={handleSignOut}
            className="w-full min-h-[44px] rounded-xl border border-white/15 hover:bg-white/[0.07] px-3.5 flex items-center justify-center gap-2 text-sm font-medium text-neutral-200 transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Sign Out</span>
          </button>
        ) : (
          <Link
            href="/auth"
            onClick={onClose}
            className="w-full min-h-[44px] rounded-xl border border-white/18 hover:bg-white/[0.08] px-3.5 flex items-center justify-center gap-2 text-sm font-medium text-white transition-colors"
          >
            <LogIn className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Log In / Sign Up</span>
          </Link>
        )}
      </div>
    </aside>
  );
}
