'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { AnimatePresence, motion } from 'motion/react';
import {
  Coins,
  Gift,
  HelpCircle,
  History,
  LayoutDashboard,
  LogOut,
  Settings,
  X,
} from 'lucide-react';
import { formatTokenCount } from '@/src/shared/clipthat-config';
import { useAuth } from '@/src/components/AuthProvider';
import { UserAvatar } from '@/src/components/UserAvatar';

interface DashboardDrawerProps {
  open: boolean;
  onClose: () => void;
}

const NAV_ITEMS = [
  {
    href: '/dashboard',
    label: 'Dashboard',
    icon: LayoutDashboard,
  },
  {
    href: '/clipper-hub',
    label: 'Clipper Hub / Referrals',
    icon: Gift,
  },
  {
    href: '/buy-tokens',
    label: 'Buy Tokens',
    icon: Coins,
  },
  {
    href: '/generations',
    label: 'Your Generations',
    icon: History,
  },
  {
    href: '/settings',
    label: 'Account Settings',
    icon: Settings,
  },
  {
    href: '/support',
    label: 'Help & Support',
    icon: HelpCircle,
  },
];

export function DashboardDrawer({ open, onClose }: DashboardDrawerProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, logout } = useAuth();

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
    router.push('/');
  };

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label="Workspace Navigation">
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/70 backdrop-blur-sm"
          />

          {/* Refero-inspired Minimal Sliding Overlay Panel */}
          <motion.aside
            initial={{ x: '-100%' }}
            animate={{ x: 0 }}
            exit={{ x: '-100%' }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className="fixed left-0 top-0 bottom-0 w-[290px] max-w-[85vw] bg-[#09090B] border-r border-white/10 text-white flex flex-col justify-between shadow-[0_24px_80px_rgba(0,0,0,0.75)]"
          >
            <div>
              <div className="px-5 h-16 flex items-center justify-between border-b border-white/[0.08]">
                <Link
                  href="/"
                  onClick={onClose}
                  className="font-display text-lg font-semibold tracking-tight text-white hover:opacity-85 transition-opacity whitespace-nowrap"
                >
                  ClipThat
                </Link>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close menu"
                  className="h-10 w-10 rounded-lg text-neutral-400 hover:text-white hover:bg-white/[0.06] flex items-center justify-center transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <nav className="p-3 space-y-1" aria-label="Sidebar Navigation">
                {NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const active = pathname === item.href || pathname.startsWith(item.href + '/');
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={onClose}
                      className={`flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors min-h-[44px] whitespace-nowrap ${
                        active
                          ? 'bg-white text-black'
                          : 'text-neutral-300 hover:text-white hover:bg-white/[0.06]'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span className="truncate">{item.label}</span>
                    </Link>
                  );
                })}
              </nav>
            </div>

            <div className="p-4 border-t border-white/[0.08] space-y-3">
              {user && (
                <div className="flex items-center justify-between gap-3 px-2 py-1.5 rounded-lg bg-white/[0.03] border border-white/[0.06]">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <UserAvatar user={user} size="sm" tone="dark" />
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-white truncate">{user.name}</p>
                      <p className="text-[11px] text-neutral-400 truncate">{user.email}</p>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="font-mono text-xs font-semibold tabular-nums text-white">
                      {formatTokenCount(user.totalMillitokens)}
                    </p>
                    <p className="text-[10px] text-neutral-500">tokens</p>
                  </div>
                </div>
              )}

              {user ? (
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium text-neutral-400 hover:text-white hover:bg-white/[0.06] transition-colors min-h-[44px] cursor-pointer"
                >
                  <LogOut className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Sign Out</span>
                </button>
              ) : (
                <Link
                  href="/auth"
                  onClick={onClose}
                  className="w-full flex items-center justify-center rounded-lg bg-white text-black py-2.5 text-sm font-semibold hover:bg-neutral-200 transition-colors min-h-[44px]"
                >
                  Log in / Sign up
                </Link>
              )}
            </div>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
}
