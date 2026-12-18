'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  Captions,
  Check,
  Clock,
  Coins,
  Gift,
  LayoutDashboard,
  Loader2,
  LogOut,
  Plus,
  ReceiptText,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Ticket,
  Users,
  UserCheck,
  X,
} from 'lucide-react';
import {
  DEFAULT_MAX_VIDEO_DURATION_SEC,
  formatDurationLimitLabel,
  formatTokenCount,
  getSubtitleFontsForPage,
  VIDEO_DURATION_LIMIT_OPTIONS,
} from '@/src/shared/clipthat-config';
import { useAuth } from '@/src/components/AuthProvider';
import { WorkspaceShell } from '@/src/components/WorkspaceShell';
import { AdminCardsSkeleton, AdminRowsSkeleton } from '@/src/components/skeletons/PageSkeletons';
import type {
  AdminAuditLogEntry,
  AdminOverviewStats,
  AdminUserSummary,
  CaptionSelectionPage,
  ClipperWaitlistEntry,
  TokenLedgerEntry,
  VoucherRecord,
  VoucherRedemptionView,
} from '@/src/shared/types';

type AdminTab =
  | 'overview'
  | 'users'
  | 'tokens'
  | 'duration_limits'
  | 'vouchers'
  | 'waitlist'
  | 'referrals'
  | 'transactions';

interface AdminReferralRow {
  id: string;
  referrerEmail: string;
  referredEmail: string;
  referralCodeUsed: string;
  signupStatus: string;
  firstTopupStatus: string;
  tokensEarnedMillitokens: number;
  policyStatus: string;
  createdAt: string;
}

interface AdminTransactionRow {
  id: string;
  userId: string;
  userEmail: string;
  jobId: string | null;
  kind: string;
  deltaMillitokens: number;
  balanceAfterMillitokens: number;
  note: string;
  createdAt: string;
}

interface SelectedUserDetail {
  user: AdminUserSummary;
  ledger: TokenLedgerEntry[];
  referredCount: number;
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  try {
    return new Intl.DateTimeFormat('en-IN', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function AdminPanelClient({ adminEmail }: { adminEmail: string }) {
  const router = useRouter();
  const { refreshUser } = useAuth();

  const [tab, setTab] = useState<AdminTab>('overview');
  const [gateState, setGateState] = useState<'checking' | 'authorized' | 'denied' | 'unconfigured'>('checking');
  const [gateDetail, setGateDetail] = useState<string | null>(null);
  const [signingOut, setSigningOut] = useState(false);

  const [stats, setStats] = useState<AdminOverviewStats | null>(null);

  // Users & Selected User Profile/Ledger
  const [userSearch, setUserSearch] = useState('');
  const [users, setUsers] = useState<AdminUserSummary[]>([]);
  const [usersLoading, setUsersLoading] = useState(false);
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [selectedDetail, setSelectedDetail] = useState<SelectedUserDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  // Token Adjustment form
  const [tokenTargetId, setTokenTargetId] = useState('');
  const [tokenDelta, setTokenDelta] = useState('100');
  const [tokenKind, setTokenKind] = useState<'admin_adjustment' | 'test_credit' | 'promo_grant'>('test_credit');
  const [tokenReason, setTokenReason] = useState('');
  const [tokenSubmitting, setTokenSubmitting] = useState(false);
  const [tokenFeedback, setTokenFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  // Per-User Video Duration Limit form
  const [limitTargetId, setLimitTargetId] = useState('');
  const [limitValueSec, setLimitValueSec] = useState<number>(DEFAULT_MAX_VIDEO_DURATION_SEC);
  const [limitReason, setLimitReason] = useState('');
  const [limitSubmitting, setLimitSubmitting] = useState(false);
  const [limitFeedback, setLimitFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  // Vouchers
  const [vouchers, setVouchers] = useState<VoucherRecord[]>([]);
  const [redemptions, setRedemptions] = useState<VoucherRedemptionView[]>([]);
  const [vouchersLoading, setVouchersLoading] = useState(false);
  const [newVoucherCode, setNewVoucherCode] = useState('');
  const [newVoucherTokens, setNewVoucherTokens] = useState('5');
  const [newVoucherMax, setNewVoucherMax] = useState('1');
  const [newVoucherExpires, setNewVoucherExpires] = useState('');
  const [newVoucherNote, setNewVoucherNote] = useState('');
  const [voucherCreating, setVoucherCreating] = useState(false);
  const [voucherFeedback, setVoucherFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  // Clipper Hub Waitlist
  const [waitlistSearch, setWaitlistSearch] = useState('');
  const [waitlistStatusFilter, setWaitlistStatusFilter] = useState('all');
  const [waitlistEntries, setWaitlistEntries] = useState<ClipperWaitlistEntry[]>([]);
  const [waitlistLoading, setWaitlistLoading] = useState(false);

  // Referrals & Transactions
  const [referrals, setReferrals] = useState<AdminReferralRow[]>([]);
  const [auditLogs, setAuditLogs] = useState<AdminAuditLogEntry[]>([]);
  const [transactionRows, setTransactionRows] = useState<AdminTransactionRow[]>([]);
  const [refTxLoading, setRefTxLoading] = useState(false);

  // App-wide Default Caption Selection Page setting
  const [defaultCaptionPage, setDefaultCaptionPage] = useState<CaptionSelectionPage>(1);
  const [captionPageSaving, setCaptionPageSaving] = useState(false);
  const [captionPageFeedback, setCaptionPageFeedback] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  const loadAppSettings = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/settings', { cache: 'no-store' });
      if (res.ok) {
        const data = (await res.json()) as { defaultCaptionPage?: CaptionSelectionPage };
        if (data.defaultCaptionPage === 1 || data.defaultCaptionPage === 2) {
          setDefaultCaptionPage(data.defaultCaptionPage);
        }
      }
    } catch {
      // Safe fallback to Page 1
    }
  }, []);

  const loadOverview = useCallback(async () => {
    setGateState('checking');
    try {
      const res = await fetch('/api/admin/overview', { cache: 'no-store' });
      const data = (await res.json()) as { stats?: AdminOverviewStats; detail?: string; code?: string };
      if (res.status === 401) {
        router.replace('/auth?next=/admin');
        return;
      }
      if (res.status === 403) {
        setGateState('denied');
        setGateDetail(data.detail || 'Two-step administrator verification is required.');
        return;
      }
      if (res.status === 503 || data.code === 'SUPABASE_NOT_CONFIGURED') {
        setGateState('unconfigured');
        setGateDetail(data.detail || 'Supabase is not configured on this server.');
        return;
      }
      if (!res.ok || !data.stats) {
        setGateState('denied');
        setGateDetail(data.detail || 'Unable to verify administrator session.');
        return;
      }
      setStats(data.stats);
      setGateState('authorized');
      void loadAppSettings();
    } catch {
      setGateState('denied');
      setGateDetail('Unable to reach administrator API.');
    }
  }, [router, loadAppSettings]);

  const loadUsers = useCallback(async (query: string) => {
    setUsersLoading(true);
    try {
      const res = await fetch(`/api/admin/users?q=${encodeURIComponent(query)}`, { cache: 'no-store' });
      if (res.status === 401) {
        router.replace('/auth?next=/admin');
        return;
      }
      if (res.ok) {
        const data = (await res.json()) as { users?: AdminUserSummary[] };
        setUsers(Array.isArray(data.users) ? data.users : []);
      }
    } finally {
      setUsersLoading(false);
    }
  }, [router]);

  const loadUserDetail = useCallback(async (userId: string) => {
    setSelectedUserId(userId);
    setTokenTargetId(userId);
    setLimitTargetId(userId);
    setDetailLoading(true);
    setTokenFeedback(null);
    setLimitFeedback(null);
    try {
      const res = await fetch(`/api/admin/users/${encodeURIComponent(userId)}`, { cache: 'no-store' });
      if (res.ok) {
        const data = (await res.json()) as SelectedUserDetail;
        setSelectedDetail(data);
        setLimitValueSec(data.user.maxVideoDurationSec ?? DEFAULT_MAX_VIDEO_DURATION_SEC);
      }
    } finally {
      setDetailLoading(false);
    }
  }, []);

  const loadVouchers = useCallback(async () => {
    setVouchersLoading(true);
    try {
      const res = await fetch('/api/admin/vouchers', { cache: 'no-store' });
      if (res.ok) {
        const data = (await res.json()) as {
          vouchers?: VoucherRecord[];
          redemptions?: VoucherRedemptionView[];
        };
        setVouchers(Array.isArray(data.vouchers) ? data.vouchers : []);
        setRedemptions(Array.isArray(data.redemptions) ? data.redemptions : []);
      }
    } finally {
      setVouchersLoading(false);
    }
  }, []);

  const loadWaitlist = useCallback(async (q: string, status: string) => {
    setWaitlistLoading(true);
    try {
      const res = await fetch(
        `/api/admin/waitlist?q=${encodeURIComponent(q)}&status=${encodeURIComponent(status)}`,
        { cache: 'no-store' }
      );
      if (res.ok) {
        const data = (await res.json()) as { entries?: ClipperWaitlistEntry[] };
        setWaitlistEntries(Array.isArray(data.entries) ? data.entries : []);
      }
    } finally {
      setWaitlistLoading(false);
    }
  }, []);

  const loadReferralsAndTransactions = useCallback(async () => {
    setRefTxLoading(true);
    try {
      const res = await fetch('/api/admin/referrals', { cache: 'no-store' });
      if (res.ok) {
        const data = (await res.json()) as {
          referrals?: AdminReferralRow[];
          auditLogs?: AdminAuditLogEntry[];
          transactions?: AdminTransactionRow[];
        };
        setReferrals(Array.isArray(data.referrals) ? data.referrals : []);
        setAuditLogs(Array.isArray(data.auditLogs) ? data.auditLogs : []);
        setTransactionRows(Array.isArray(data.transactions) ? data.transactions : []);
      }
    } finally {
      setRefTxLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    if (gateState !== 'authorized') return;
    if (tab === 'users' || tab === 'tokens' || tab === 'duration_limits') {
      void loadUsers(userSearch);
    } else if (tab === 'vouchers') {
      void loadVouchers();
    } else if (tab === 'waitlist') {
      void loadWaitlist(waitlistSearch, waitlistStatusFilter);
    } else if (tab === 'referrals' || tab === 'transactions') {
      void loadReferralsAndTransactions();
    }
  }, [
    gateState,
    tab,
    userSearch,
    waitlistSearch,
    waitlistStatusFilter,
    loadUsers,
    loadVouchers,
    loadWaitlist,
    loadReferralsAndTransactions,
  ]);

  const handleAdminSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await fetch('/api/auth/admin/logout', { method: 'POST' });
      await refreshUser();
      router.replace('/auth');
      router.refresh();
    } finally {
      setSigningOut(false);
    }
  };

  const handleApplyTokenAdjustment = async (e: React.FormEvent, overrideTargetId?: string) => {
    e.preventDefault();
    const targetId = overrideTargetId || tokenTargetId;
    if (!targetId || tokenSubmitting) return;
    setTokenSubmitting(true);
    setTokenFeedback(null);

    try {
      const res = await fetch(`/api/admin/users/${encodeURIComponent(targetId)}/tokens`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          deltaTokens: Number(tokenDelta),
          kind: tokenKind,
          reason: tokenReason.trim(),
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        balanceMillitokens?: number;
        detail?: string | SelectedUserDetail;
      };

      if (!res.ok) {
        setTokenFeedback({
          ok: false,
          text: typeof data.detail === 'string' ? data.detail : 'Failed to adjust tokens.',
        });
        return;
      }

      if (data.detail && typeof data.detail === 'object') {
        setSelectedDetail(data.detail);
      }
      setTokenReason('');
      setTokenFeedback({
        ok: true,
        text: `Updated user balance cleanly to ${formatTokenCount(data.balanceMillitokens || 0)} tokens.`,
      });
      await Promise.all([loadUsers(userSearch), loadOverview(), refreshUser()]);
    } catch {
      setTokenFeedback({ ok: false, text: 'Network error applying token adjustment.' });
    } finally {
      setTokenSubmitting(false);
    }
  };

  const handleSaveDurationLimit = async (
    targetUserId: string,
    nextLimitSec: number,
    customReason?: string
  ) => {
    if (!targetUserId || limitSubmitting) return;
    setLimitSubmitting(true);
    setLimitFeedback(null);

    try {
      const res = await fetch(
        `/api/admin/users/${encodeURIComponent(targetUserId)}/duration-limit`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            maxVideoDurationSec: nextLimitSec,
            reason: (customReason ?? limitReason).trim(),
          }),
        }
      );
      const data = (await res.json()) as {
        ok?: boolean;
        maxVideoDurationSec?: number;
        detail?: string | SelectedUserDetail;
      };

      if (!res.ok) {
        setLimitFeedback({
          ok: false,
          text: typeof data.detail === 'string' ? data.detail : 'Failed to update duration limit.',
        });
        return;
      }

      if (data.detail && typeof data.detail === 'object') {
        setSelectedDetail(data.detail);
      }
      setLimitValueSec(data.maxVideoDurationSec ?? nextLimitSec);
      setLimitReason('');
      setLimitFeedback({
        ok: true,
        text: `Updated user maximum video duration limit to ${formatDurationLimitLabel(
          data.maxVideoDurationSec ?? nextLimitSec
        )}.`,
      });
      await Promise.all([loadUsers(userSearch), refreshUser()]);
    } catch {
      setLimitFeedback({ ok: false, text: 'Network error saving video duration limit.' });
    } finally {
      setLimitSubmitting(false);
    }
  };

  const handleCreateVoucher = async (e: React.FormEvent) => {
    e.preventDefault();
    if (voucherCreating) return;
    setVoucherCreating(true);
    setVoucherFeedback(null);

    try {
      const res = await fetch('/api/admin/vouchers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: newVoucherCode.trim() || undefined,
          tokensAmount: Number(newVoucherTokens),
          maxRedemptions: Number(newVoucherMax),
          expiresAt: newVoucherExpires ? new Date(newVoucherExpires).toISOString() : null,
          note: newVoucherNote.trim(),
        }),
      });
      const data = (await res.json()) as { voucher?: VoucherRecord; detail?: string };
      if (!res.ok || !data.voucher) {
        setVoucherFeedback({ ok: false, text: data.detail || 'Could not create voucher.' });
        return;
      }
      setNewVoucherCode('');
      setNewVoucherNote('');
      setVoucherFeedback({
        ok: true,
        text: `Created voucher ${data.voucher.code} (${formatTokenCount(data.voucher.millitokens)} tokens).`,
      });
      await Promise.all([loadVouchers(), loadOverview()]);
    } catch {
      setVoucherFeedback({ ok: false, text: 'Network error creating voucher.' });
    } finally {
      setVoucherCreating(false);
    }
  };

  const handleToggleVoucher = async (voucherId: string, nextActive: boolean) => {
    const res = await fetch('/api/admin/vouchers', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ voucherId, isActive: nextActive }),
    });
    if (res.ok) {
      await loadVouchers();
    }
  };

  const handleWaitlistStatusChange = async (
    entryId: string,
    status: 'waitlisted' | 'invited' | 'archived'
  ) => {
    const res = await fetch('/api/admin/waitlist', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ entryId, status }),
    });
    if (res.ok) {
      await loadWaitlist(waitlistSearch, waitlistStatusFilter);
    }
  };

  const handleSaveDefaultCaptionPage = async (nextPage: CaptionSelectionPage) => {
    if (captionPageSaving) return;
    setCaptionPageSaving(true);
    setCaptionPageFeedback(null);
    try {
      const res = await fetch('/api/admin/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ defaultCaptionPage: nextPage }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        defaultCaptionPage?: CaptionSelectionPage;
        detail?: string;
      };
      if (!res.ok) {
        setCaptionPageFeedback({
          ok: false,
          text: data.detail || 'Failed to update Default Caption Selection Page.',
        });
        return;
      }
      const savedPage = data.defaultCaptionPage === 2 ? 2 : 1;
      setDefaultCaptionPage(savedPage);
      setCaptionPageFeedback({
        ok: true,
        text: `Default Caption Selection Page set to Page ${savedPage}.`,
      });
      await refreshUser();
    } catch {
      setCaptionPageFeedback({
        ok: false,
        text: 'Network error saving Default Caption Selection Page.',
      });
    } finally {
      setCaptionPageSaving(false);
    }
  };

  const navTabs: { id: AdminTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'users', label: 'Users', icon: Users },
    { id: 'tokens', label: 'Token Management', icon: Coins },
    { id: 'duration_limits', label: 'Video Limits', icon: Clock },
    { id: 'vouchers', label: 'Vouchers', icon: Ticket },
    { id: 'waitlist', label: 'Clipper Hub Waitlist', icon: UserCheck },
    { id: 'referrals', label: 'Referral Activity', icon: Gift },
    { id: 'transactions', label: 'Transactions', icon: ReceiptText },
  ];

  return (
    <WorkspaceShell>
      <main className="mx-auto w-full max-w-[1160px] px-4 sm:px-6 pt-8 pb-20 space-y-7">
        {/* Header Banner */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 text-white">
          <div>
            <p className="text-xs font-mono text-white/85 uppercase tracking-wider inline-flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Verified Admin Session · {adminEmail}</span>
            </p>
            <h1 className="mt-1.5 font-display text-3xl sm:text-4xl font-semibold tracking-[-0.025em]">
              ClipThat Operations
            </h1>
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            <Link href="/dashboard" className="btn-clipthat-secondary text-xs">
              Back to Dashboard
            </Link>
            <button
              type="button"
              onClick={() => void handleAdminSignOut()}
              disabled={signingOut}
              className="min-h-[42px] px-4 rounded-xl bg-white/15 hover:bg-white/25 text-white border border-white/25 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              {signingOut ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <LogOut className="w-3.5 h-3.5" />
              )}
              <span>Admin Sign Out</span>
            </button>
          </div>
        </div>

        {gateState === 'checking' ? (
          <AdminCardsSkeleton count={6} />
        ) : gateState === 'denied' || gateState === 'unconfigured' ? (
          <section className="rounded-[26px] border border-black/[0.08] bg-white p-8 sm:p-10 max-w-xl mx-auto text-center space-y-4 shadow-[0_18px_50px_rgba(16,32,68,0.1)]">
            <div className="mx-auto h-12 w-12 rounded-full bg-red-50 text-red-600 flex items-center justify-center">
              <ShieldAlert className="w-6 h-6" />
            </div>
            <h2 className="font-display text-xl sm:text-2xl font-semibold text-[#141A12]">
              {gateState === 'unconfigured' ? 'Server Configuration Required' : 'Administrator Access Required'}
            </h2>
            <p className="text-sm text-[#141A12]/72 leading-relaxed">{gateDetail}</p>
            <div className="pt-2 flex justify-center gap-3">
              <Link href="/dashboard" className="btn-clipthat-black text-sm">
                Return to Dashboard
              </Link>
            </div>
          </section>
        ) : (
          <>
            {/* Navigation Tabs */}
            <nav
              aria-label="Admin sections"
              className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-black/[0.08] bg-white/95 p-1.5 shadow-sm"
            >
              {navTabs.map((item) => {
                const Icon = item.icon;
                const active = tab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setTab(item.id)}
                    className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs sm:text-sm font-medium inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-[#141A12] text-white shadow-sm'
                        : 'text-[#141A12]/72 hover:text-[#141A12] hover:bg-black/[0.04]'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>

            {/* OVERVIEW TAB */}
            {tab === 'overview' && stats && (
              <div className="space-y-6">
                <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {[
                    { label: 'Total Registered Users', value: String(stats.totalUsers) },
                    { label: 'Active Users (Last 30 Days)', value: String(stats.activeUsersLast30Days) },
                    { label: 'Tokens Currently Held', value: formatTokenCount(stats.totalHeldMillitokens) },
                    { label: 'Tokens Purchased', value: formatTokenCount(stats.totalPurchasedMillitokens) },
                    { label: 'Tokens Issued via Referrals', value: formatTokenCount(stats.totalReferralMillitokens) },
                    { label: 'Tokens Issued via Admin Adjustments', value: formatTokenCount(stats.totalAdminAdjustedMillitokens) },
                    { label: 'Total Vouchers Created', value: String(stats.totalVouchersCreated) },
                    { label: 'Total Voucher Redemptions', value: String(stats.totalVoucherRedemptions) },
                    { label: 'Clipper Hub Waitlisted People', value: String(stats.totalWaitlistedPeople) },
                  ].map((metric) => (
                    <div
                      key={metric.label}
                      className="rounded-[22px] border border-black/[0.08] bg-white p-5 sm:p-6 shadow-[0_10px_30px_rgba(16,32,68,0.06)]"
                    >
                      <p className="text-xs font-medium text-[#141A12]/60">{metric.label}</p>
                      <p className="mt-2 font-display text-3xl font-semibold tabular-nums text-[#141A12]">
                        {metric.value}
                      </p>
                    </div>
                  ))}
                </section>

                {/* Studio Default Caption Selection Page Control */}
                <section className="rounded-[24px] border border-black/[0.08] bg-white p-5 sm:p-6 shadow-[0_10px_30px_rgba(16,32,68,0.06)] space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="space-y-1">
                      <div className="inline-flex items-center gap-2 text-xs font-medium text-[#2B74E4]">
                        <Captions className="w-4 h-4" />
                        <span>Dashboard Customization Setting</span>
                      </div>
                      <h2 className="font-display text-lg font-semibold text-[#141A12]">
                        Default Caption Selection Page
                      </h2>
                      <p className="text-xs sm:text-sm text-[#141A12]/65 max-w-2xl">
                        Choose which caption font page displays first when creators open the Dashboard. Users can still switch pages anytime with the circular arrow, and saved personal font choices are never overwritten.
                      </p>
                    </div>

                    <div className="inline-flex items-center gap-1.5 rounded-xl border border-black/10 bg-[#F7F9FC] p-1 shrink-0 self-start sm:self-center">
                      {([1, 2] as const).map((pageNum) => {
                        const active = defaultCaptionPage === pageNum;
                        return (
                          <button
                            key={pageNum}
                            type="button"
                            disabled={captionPageSaving}
                            onClick={() => void handleSaveDefaultCaptionPage(pageNum)}
                            className={`min-h-[40px] px-4 rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60 inline-flex items-center gap-1.5 ${
                              active
                                ? 'bg-[#141A12] text-white shadow-sm'
                                : 'text-[#141A12]/70 hover:text-[#141A12] hover:bg-black/[0.04]'
                            }`}
                          >
                            {captionPageSaving && !active ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : null}
                            <span>Page {pageNum}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    {([1, 2] as const).map((pageNum) => {
                      const fonts = getSubtitleFontsForPage(pageNum);
                      const active = defaultCaptionPage === pageNum;
                      return (
                        <div
                          key={pageNum}
                          className={`rounded-xl border p-3.5 text-xs transition-colors ${
                            active
                              ? 'border-[#141A12]/35 bg-[#F8FAFC]'
                              : 'border-black/[0.07] bg-white opacity-80'
                          }`}
                        >
                          <p className="font-semibold text-[#141A12]">
                            Page {pageNum} · {pageNum === 1 ? 'Core Studio Fonts' : 'Classic & Editorial Fonts'}
                          </p>
                          <p className="mt-1 text-[#141A12]/65 leading-relaxed">
                            {fonts.map((f) => f.label).join(' · ')}
                          </p>
                        </div>
                      );
                    })}
                  </div>

                  {captionPageFeedback && (
                    <div
                      className={`rounded-xl border px-3.5 py-2.5 text-xs font-medium flex items-center gap-2 ${
                        captionPageFeedback.ok
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                          : 'border-red-200 bg-red-50 text-red-700'
                      }`}
                    >
                      {captionPageFeedback.ok ? (
                        <Check className="w-4 h-4 shrink-0" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                      )}
                      <span>{captionPageFeedback.text}</span>
                    </div>
                  )}
                </section>
              </div>
            )}

            {/* USERS TAB */}
            {tab === 'users' && (
              <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                <div className={`${selectedUserId ? 'lg:col-span-7' : 'lg:col-span-12'} rounded-[24px] border border-black/[0.08] bg-white p-5 sm:p-6 shadow-sm space-y-4`}>
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <h2 className="font-display text-lg font-semibold text-[#141A12]">
                      Registered Users
                    </h2>
                    <div className="relative w-full sm:w-72">
                      <Search className="w-4 h-4 text-[#141A12]/45 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={userSearch}
                        onChange={(e) => setUserSearch(e.target.value)}
                        placeholder="Search name, email, or code..."
                        className="w-full h-10 rounded-xl border border-black/14 bg-[#F7F9FC] pl-9 pr-3 text-xs sm:text-sm text-[#141A12] focus:outline-none focus:border-[#2B74E4]"
                      />
                    </div>
                  </div>

                  {usersLoading ? (
                    <AdminRowsSkeleton count={5} />
                  ) : users.length === 0 ? (
                    <p className="py-8 text-center text-sm text-[#141A12]/60">
                      No matching users found.
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs border-collapse">
                        <thead>
                          <tr className="border-b border-black/[0.08] text-[#141A12]/55">
                            <th className="py-2.5 pr-3 font-medium">User</th>
                            <th className="py-2.5 px-2 font-medium">Created</th>
                            <th className="py-2.5 px-2 font-medium text-right">Balance</th>
                            <th className="py-2.5 px-2 font-medium text-right">Purchased</th>
                            <th className="py-2.5 px-2 font-medium text-right">Used</th>
                            <th className="py-2.5 pl-2 font-medium">Referral</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-black/[0.06]">
                          {users.map((u) => {
                            const selected = selectedUserId === u.id;
                            return (
                              <tr
                                key={u.id}
                                onClick={() => void loadUserDetail(u.id)}
                                className={`cursor-pointer transition-colors ${
                                  selected ? 'bg-[#EEF4FF]' : 'hover:bg-[#F7F9FC]'
                                }`}
                              >
                                <td className="py-3 pr-3">
                                  <p className="font-semibold text-[#141A12]">{u.name}</p>
                                  <p className="text-[11px] text-[#141A12]/60">{u.email}</p>
                                </td>
                                <td className="py-3 px-2 text-[#141A12]/70 tabular-nums whitespace-nowrap">
                                  {new Date(u.createdAt).toLocaleDateString()}
                                </td>
                                <td className="py-3 px-2 text-right font-mono font-semibold tabular-nums text-[#141A12]">
                                  {formatTokenCount(u.currentMillitokens)}
                                </td>
                                <td className="py-3 px-2 text-right font-mono tabular-nums text-[#141A12]/75">
                                  {formatTokenCount(u.totalPurchasedMillitokens)}
                                </td>
                                <td className="py-3 px-2 text-right font-mono tabular-nums text-[#141A12]/75">
                                  {formatTokenCount(u.totalUsedMillitokens)}
                                </td>
                                <td className="py-3 pl-2 text-[#141A12]/70">
                                  {u.referredByUserId ? 'Referred' : `${u.referredCount} invited`}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                {/* Selected User Profile & Token Ledger Side Panel */}
                {selectedUserId && (
                  <aside className="lg:col-span-5 rounded-[24px] border border-black/[0.08] bg-white p-5 sm:p-6 shadow-sm space-y-5">
                    <div className="flex items-start justify-between gap-3 border-b border-black/[0.07] pb-3.5">
                      <div>
                        <h3 className="font-display text-base font-semibold text-[#141A12]">
                          User Account &amp; Ledger
                        </h3>
                        {selectedDetail && (
                          <p className="text-xs text-[#141A12]/65">
                            {selectedDetail.user.email} · Role: {selectedDetail.user.role}
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedUserId(null);
                          setSelectedDetail(null);
                        }}
                        aria-label="Close user inspector"
                        className="h-8 w-8 rounded-lg hover:bg-black/5 flex items-center justify-center text-[#141A12]/60 cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    {detailLoading || !selectedDetail ? (
                      <AdminRowsSkeleton count={4} />
                    ) : (
                      <>
                        <div className="grid grid-cols-3 gap-2.5 rounded-xl border border-black/[0.07] bg-[#F7F9FC] p-3.5 text-xs">
                          <div>
                            <p className="text-[#141A12]/55">Current Balance</p>
                            <p className="font-mono text-base font-semibold tabular-nums text-[#141A12]">
                              {formatTokenCount(selectedDetail.user.currentMillitokens)} tokens
                            </p>
                          </div>
                          <div>
                            <p className="text-[#141A12]/55">Video Limit</p>
                            <p className="font-mono text-sm font-semibold text-[#2B74E4]">
                              {formatDurationLimitLabel(selectedDetail.user.maxVideoDurationSec)}
                            </p>
                          </div>
                          <div>
                            <p className="text-[#141A12]/55">Referral Code</p>
                            <p className="font-mono text-sm font-semibold text-[#141A12]">
                              {selectedDetail.user.referralCode}
                            </p>
                          </div>
                        </div>

                        {/* Direct Token Adjustment Form */}
                        <form
                          onSubmit={(e) => void handleApplyTokenAdjustment(e, selectedDetail.user.id)}
                          className="space-y-3 rounded-xl border border-black/[0.08] p-4"
                        >
                          <p className="text-xs font-semibold text-[#141A12]">
                            Add or Deduct Tokens (Atomic Ledger)
                          </p>
                          <div className="grid grid-cols-2 gap-2.5">
                            <div>
                              <label className="block text-[11px] text-[#141A12]/65 mb-1">
                                Delta (+/- tokens)
                              </label>
                              <input
                                type="number"
                                step="0.2"
                                required
                                value={tokenDelta}
                                onChange={(e) => setTokenDelta(e.target.value)}
                                className="h-10 w-full rounded-lg border border-black/14 bg-[#F7F9FC] px-3 text-xs font-mono tabular-nums"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] text-[#141A12]/65 mb-1">
                                Entry Type
                              </label>
                              <select
                                value={tokenKind}
                                onChange={(e) =>
                                  setTokenKind(
                                    e.target.value as 'admin_adjustment' | 'test_credit' | 'promo_grant'
                                  )
                                }
                                className="h-10 w-full rounded-lg border border-black/14 bg-white px-2.5 text-xs"
                              >
                                <option value="test_credit">TEST_CREDIT</option>
                                <option value="admin_adjustment">Admin Adjustment</option>
                                <option value="promo_grant">Promo Grant</option>
                              </select>
                            </div>
                          </div>

                          <div>
                            <label className="block text-[11px] text-[#141A12]/65 mb-1">
                              Audit Reason
                            </label>
                            <input
                              type="text"
                              required
                              minLength={3}
                              value={tokenReason}
                              onChange={(e) => setTokenReason(e.target.value)}
                              placeholder="Required reason for audit log"
                              className="h-10 w-full rounded-lg border border-black/14 bg-[#F7F9FC] px-3 text-xs"
                            />
                          </div>

                          <div className="flex items-center justify-between text-[11px] text-[#141A12]/60 tabular-nums">
                            <span>Projected Balance:</span>
                            <span className="font-mono font-semibold text-[#141A12]">
                              {formatTokenCount(
                                Math.max(
                                  0,
                                  selectedDetail.user.currentMillitokens +
                                    Math.round((Number(tokenDelta) || 0) * 1000)
                                )
                              )}{' '}
                              tokens
                            </span>
                          </div>

                          {tokenFeedback && (
                            <p
                              className={`text-xs font-medium ${
                                tokenFeedback.ok ? 'text-emerald-700' : 'text-red-600'
                              }`}
                            >
                              {tokenFeedback.text}
                            </p>
                          )}

                          <button
                            type="submit"
                            disabled={tokenSubmitting}
                            className="btn-clipthat-black w-full text-xs"
                          >
                            {tokenSubmitting ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              'Apply Token Adjustment'
                            )}
                          </button>
                        </form>

                        {/* User Ledger Rows */}
                        <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                          <p className="text-xs font-semibold text-[#141A12]">Token Ledger</p>
                          {selectedDetail.ledger.length === 0 ? (
                            <p className="text-xs text-[#141A12]/55">No ledger entries.</p>
                          ) : (
                            selectedDetail.ledger.map((row) => (
                              <div
                                key={row.id}
                                className="rounded-xl border border-black/[0.06] bg-[#F8FAFC] px-3 py-2 text-xs flex items-center justify-between gap-2"
                              >
                                <div className="min-w-0">
                                  <p className="font-medium text-[#141A12] truncate">{row.note}</p>
                                  <p className="text-[11px] text-[#141A12]/55">
                                    {row.kind.toUpperCase()} · {formatDateTime(row.createdAt)}
                                  </p>
                                </div>
                                <span
                                  className={`font-mono font-semibold tabular-nums shrink-0 ${
                                    row.deltaMillitokens >= 0 ? 'text-emerald-700' : 'text-[#141A12]'
                                  }`}
                                >
                                  {row.deltaMillitokens >= 0 ? '+' : '-'}
                                  {formatTokenCount(Math.abs(row.deltaMillitokens))}
                                </span>
                              </div>
                            ))
                          )}
                        </div>
                      </>
                    )}
                  </aside>
                )}
              </section>
            )}

            {/* TOKEN MANAGEMENT TAB */}
            {tab === 'tokens' && (
              <section className="rounded-[24px] border border-black/[0.08] bg-white p-6 sm:p-8 shadow-sm max-w-2xl space-y-5">
                <div>
                  <h2 className="font-display text-xl font-semibold text-[#141A12]">
                    Token Balance Management
                  </h2>
                  <p className="mt-1 text-xs sm:text-sm text-[#141A12]/65">
                    Select any verified account and record an atomic ledger adjustment (including TEST_CREDIT allocations). Negative resulting balances are blocked automatically.
                  </p>
                </div>

                <form onSubmit={(e) => void handleApplyTokenAdjustment(e)} className="space-y-4">
                  <div>
                    <label className="block text-xs font-medium text-[#141A12]/75 mb-1.5">
                      Select User Account
                    </label>
                    <select
                      required
                      value={tokenTargetId}
                      onChange={(e) => setTokenTargetId(e.target.value)}
                      className="h-11 w-full rounded-xl border border-black/14 bg-white px-3.5 text-sm text-[#141A12]"
                    >
                      <option value="">Choose an account...</option>
                      {users.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.email} ({u.name}) — {formatTokenCount(u.currentMillitokens)} tokens
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-[#141A12]/75 mb-1.5">
                        Token Delta (+ add / - deduct)
                      </label>
                      <input
                        type="number"
                        step="0.2"
                        required
                        value={tokenDelta}
                        onChange={(e) => setTokenDelta(e.target.value)}
                        className="h-11 w-full rounded-xl border border-black/14 bg-[#F7F9FC] px-3.5 text-sm font-mono tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#141A12]/75 mb-1.5">
                        Transaction Type
                      </label>
                      <select
                        value={tokenKind}
                        onChange={(e) =>
                          setTokenKind(
                            e.target.value as 'admin_adjustment' | 'test_credit' | 'promo_grant'
                          )
                        }
                        className="h-11 w-full rounded-xl border border-black/14 bg-white px-3.5 text-sm"
                      >
                        <option value="test_credit">TEST_CREDIT</option>
                        <option value="admin_adjustment">ADMIN_ADJUSTMENT</option>
                        <option value="promo_grant">PROMO_GRANT</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#141A12]/75 mb-1.5">
                      Audit Reason
                    </label>
                    <input
                      type="text"
                      required
                      minLength={3}
                      value={tokenReason}
                      onChange={(e) => setTokenReason(e.target.value)}
                      placeholder="e.g. Verified TEST_CREDIT grant or manual billing correction"
                      className="h-11 w-full rounded-xl border border-black/14 bg-[#F7F9FC] px-3.5 text-sm"
                    />
                  </div>

                  {tokenFeedback && (
                    <div
                      className={`rounded-xl border px-4 py-3 text-xs font-medium flex items-center gap-2 ${
                        tokenFeedback.ok
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                          : 'border-red-200 bg-red-50 text-red-700'
                      }`}
                    >
                      {tokenFeedback.ok ? (
                        <Check className="w-4 h-4 shrink-0" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                      )}
                      <span>{tokenFeedback.text}</span>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={tokenSubmitting || !tokenTargetId}
                    className="btn-clipthat-black text-sm"
                  >
                    {tokenSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Commit Balance Update'}
                  </button>
                </form>
              </section>
            )}

            {/* USER VIDEO DURATION LIMITS TAB */}
            {tab === 'duration_limits' && (
              <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                <div className="lg:col-span-6 rounded-[24px] border border-black/[0.08] bg-white p-6 sm:p-7 shadow-sm space-y-5">
                  <div>
                    <h2 className="font-display text-xl font-semibold text-[#141A12]">
                      User Video Duration Limits
                    </h2>
                    <p className="mt-1 text-xs sm:text-sm text-[#141A12]/65">
                      Global default limit stays 30 minutes for all accounts. Grant extended limits (60 min, 2 hours, or 3 hours) to specific users with strict server-side enforcement.
                    </p>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#141A12]/75 mb-1.5">
                      Search Registered Accounts
                    </label>
                    <div className="relative">
                      <Search className="w-4 h-4 text-[#141A12]/45 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={userSearch}
                        onChange={(e) => setUserSearch(e.target.value)}
                        placeholder="Search by email, name, or referral code..."
                        className="w-full h-10 rounded-xl border border-black/14 bg-[#F7F9FC] pl-9 pr-3 text-xs sm:text-sm text-[#141A12] focus:outline-none focus:border-[#2B74E4]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#141A12]/75 mb-1.5">
                      Select User Account
                    </label>
                    <select
                      value={limitTargetId}
                      onChange={(e) => {
                        const uid = e.target.value;
                        setLimitTargetId(uid);
                        setLimitFeedback(null);
                        const matched = users.find((u) => u.id === uid);
                        if (matched) {
                          setLimitValueSec(
                            matched.maxVideoDurationSec ?? DEFAULT_MAX_VIDEO_DURATION_SEC
                          );
                        }
                      }}
                      className="h-11 w-full rounded-xl border border-black/14 bg-white px-3.5 text-sm text-[#141A12]"
                    >
                      <option value="">Choose a user account...</option>
                      {users.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.email} ({u.name}) — {formatDurationLimitLabel(u.maxVideoDurationSec)}
                        </option>
                      ))}
                    </select>
                  </div>

                  {(() => {
                    const activeUser = users.find((u) => u.id === limitTargetId);
                    if (!activeUser) return null;
                    const currentSec =
                      activeUser.maxVideoDurationSec ?? DEFAULT_MAX_VIDEO_DURATION_SEC;
                    return (
                      <div className="rounded-2xl border border-black/[0.08] bg-[#F7F9FC] p-4 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-[#141A12] truncate">
                            {activeUser.email}
                          </p>
                          <p className="text-[11px] text-[#141A12]/60">
                            {activeUser.name} · Current max source duration
                          </p>
                        </div>
                        <span
                          className={`px-3 py-1 rounded-full text-xs font-mono font-semibold shrink-0 ${
                            currentSec > DEFAULT_MAX_VIDEO_DURATION_SEC
                              ? 'bg-[#E9F1FF] text-[#1D5BC4] border border-[#2B74E4]/25'
                              : 'bg-white text-[#141A12] border border-black/12'
                          }`}
                        >
                          {formatDurationLimitLabel(currentSec)}
                        </span>
                      </div>
                    );
                  })()}

                  <div>
                    <p className="text-xs font-medium text-[#141A12]/75 mb-2">
                      Allowed Video Duration Limit
                    </p>
                    <div className="grid grid-cols-2 gap-2.5">
                      {VIDEO_DURATION_LIMIT_OPTIONS.map((opt) => {
                        const selected = limitValueSec === opt.seconds;
                        return (
                          <button
                            key={opt.seconds}
                            type="button"
                            onClick={() => setLimitValueSec(opt.seconds)}
                            className={`text-left rounded-xl border p-3 transition-colors cursor-pointer ${
                              selected
                                ? 'border-[#141A12] bg-[#141A12] text-white'
                                : 'border-black/12 bg-[#F8FAFC] text-[#141A12] hover:border-black/30'
                            }`}
                          >
                            <p className="text-sm font-semibold">{opt.label}</p>
                            <p
                              className={`text-[11px] mt-0.5 ${
                                selected ? 'text-white/75' : 'text-[#141A12]/60'
                              }`}
                            >
                              {opt.description}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#141A12]/75 mb-1.5">
                      Audit Note (Optional)
                    </label>
                    <input
                      type="text"
                      value={limitReason}
                      onChange={(e) => setLimitReason(e.target.value)}
                      placeholder="e.g. Approved podcast creator extended video cap"
                      className="h-10 w-full rounded-xl border border-black/14 bg-[#F7F9FC] px-3.5 text-sm"
                    />
                  </div>

                  {limitFeedback && (
                    <div
                      className={`rounded-xl border px-4 py-3 text-xs font-medium flex items-center gap-2 ${
                        limitFeedback.ok
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                          : 'border-red-200 bg-red-50 text-red-700'
                      }`}
                    >
                      {limitFeedback.ok ? (
                        <Check className="w-4 h-4 shrink-0" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                      )}
                      <span>{limitFeedback.text}</span>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      disabled={limitSubmitting || !limitTargetId}
                      onClick={() =>
                        void handleSaveDurationLimit(limitTargetId, limitValueSec)
                      }
                      className="btn-clipthat-black text-xs sm:text-sm"
                    >
                      {limitSubmitting ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        'Save Limit'
                      )}
                    </button>

                    <button
                      type="button"
                      disabled={limitSubmitting || !limitTargetId}
                      onClick={() => {
                        setLimitValueSec(DEFAULT_MAX_VIDEO_DURATION_SEC);
                        void handleSaveDurationLimit(
                          limitTargetId,
                          DEFAULT_MAX_VIDEO_DURATION_SEC,
                          'Reset user limit to default 30 minutes'
                        );
                      }}
                      className="btn-clipthat-secondary text-xs sm:text-sm inline-flex items-center gap-1.5"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Reset to 30 min</span>
                    </button>
                  </div>
                </div>

                {/* Accounts with Duration Summary */}
                <div className="lg:col-span-6 rounded-[24px] border border-black/[0.08] bg-white p-6 shadow-sm space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-display text-base font-semibold text-[#141A12]">
                      Account Duration Limits
                    </h3>
                    <span className="text-[11px] font-mono text-[#141A12]/60">
                      {users.filter((u) => u.maxVideoDurationSec > DEFAULT_MAX_VIDEO_DURATION_SEC).length} custom
                    </span>
                  </div>

                  {usersLoading ? (
                    <AdminRowsSkeleton count={5} />
                  ) : users.length === 0 ? (
                    <p className="py-8 text-center text-sm text-[#141A12]/60">
                      No matching users found.
                    </p>
                  ) : (
                    <div className="overflow-x-auto max-h-[520px] overflow-y-auto">
                      <table className="w-full text-left text-xs border-collapse">
                        <thead>
                          <tr className="border-b border-black/[0.08] text-[#141A12]/55">
                            <th className="py-2 pr-3 font-medium">User</th>
                            <th className="py-2 px-3 font-medium">Current Limit</th>
                            <th className="py-2 pl-3 font-medium text-right">Select</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-black/[0.06]">
                          {users.map((u) => {
                            const sec =
                              u.maxVideoDurationSec ?? DEFAULT_MAX_VIDEO_DURATION_SEC;
                            const isCustom = sec > DEFAULT_MAX_VIDEO_DURATION_SEC;
                            return (
                              <tr
                                key={u.id}
                                className={
                                  limitTargetId === u.id ? 'bg-[#EEF4FF]' : 'hover:bg-[#F7F9FC]'
                                }
                              >
                                <td className="py-2.5 pr-3">
                                  <p className="font-semibold text-[#141A12]">{u.name}</p>
                                  <p className="text-[11px] text-[#141A12]/60">{u.email}</p>
                                </td>
                                <td className="py-2.5 px-3">
                                  <span
                                    className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-mono font-medium ${
                                      isCustom
                                        ? 'bg-[#E9F1FF] text-[#1D5BC4]'
                                        : 'bg-[#F3F5F8] text-[#141A12]/75'
                                    }`}
                                  >
                                    {formatDurationLimitLabel(sec)}
                                  </span>
                                </td>
                                <td className="py-2.5 pl-3 text-right">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setLimitTargetId(u.id);
                                      setLimitValueSec(sec);
                                      setLimitFeedback(null);
                                    }}
                                    className="px-3 py-1.5 rounded-lg border border-black/14 hover:bg-white text-xs font-medium cursor-pointer"
                                  >
                                    Edit
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </section>
            )}

            {/* VOUCHERS TAB */}
            {tab === 'vouchers' && (
              <section className="space-y-6">
                <form
                  onSubmit={handleCreateVoucher}
                  className="rounded-[24px] border border-black/[0.08] bg-white p-6 shadow-sm space-y-4"
                >
                  <div className="flex items-center gap-2">
                    <Plus className="w-4 h-4 text-[#2B74E4]" />
                    <h2 className="font-display text-lg font-semibold text-[#141A12]">
                      Create Voucher
                    </h2>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-[#141A12]/75 mb-1.5">
                        Voucher Code (blank = auto)
                      </label>
                      <input
                        type="text"
                        value={newVoucherCode}
                        onChange={(e) => setNewVoucherCode(e.target.value.toUpperCase())}
                        placeholder="CLIP-WELCOME10"
                        className="h-11 w-full rounded-xl border border-black/14 bg-[#F7F9FC] px-3.5 text-sm font-mono uppercase"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#141A12]/75 mb-1.5">
                        Tokens Granted
                      </label>
                      <input
                        type="number"
                        step="0.2"
                        min="0.2"
                        required
                        value={newVoucherTokens}
                        onChange={(e) => setNewVoucherTokens(e.target.value)}
                        className="h-11 w-full rounded-xl border border-black/14 bg-[#F7F9FC] px-3.5 text-sm font-mono tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#141A12]/75 mb-1.5">
                        Max Redemptions
                      </label>
                      <input
                        type="number"
                        min="1"
                        required
                        value={newVoucherMax}
                        onChange={(e) => setNewVoucherMax(e.target.value)}
                        className="h-11 w-full rounded-xl border border-black/14 bg-[#F7F9FC] px-3.5 text-sm font-mono tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#141A12]/75 mb-1.5">
                        Expiry Date (Optional)
                      </label>
                      <input
                        type="datetime-local"
                        value={newVoucherExpires}
                        onChange={(e) => setNewVoucherExpires(e.target.value)}
                        className="h-11 w-full rounded-xl border border-black/14 bg-[#F7F9FC] px-3.5 text-xs"
                      />
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-end">
                    <div className="flex-1">
                      <label className="block text-xs font-medium text-[#141A12]/75 mb-1.5">
                        Campaign / Internal Note
                      </label>
                      <input
                        type="text"
                        value={newVoucherNote}
                        onChange={(e) => setNewVoucherNote(e.target.value)}
                        placeholder="Creator launch promo or support grant"
                        className="h-11 w-full rounded-xl border border-black/14 bg-[#F7F9FC] px-3.5 text-sm"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={voucherCreating}
                      className="btn-clipthat-black text-sm shrink-0"
                    >
                      {voucherCreating ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Create Voucher'}
                    </button>
                  </div>

                  {voucherFeedback && (
                    <p
                      className={`text-xs font-medium ${
                        voucherFeedback.ok ? 'text-emerald-700' : 'text-red-600'
                      }`}
                    >
                      {voucherFeedback.text}
                    </p>
                  )}
                </form>

                {/* Vouchers List */}
                <div className="rounded-[24px] border border-black/[0.08] bg-white p-6 shadow-sm space-y-4">
                  <h3 className="font-display text-base font-semibold text-[#141A12]">
                    All Created Vouchers
                  </h3>
                  {vouchersLoading ? (
                    <AdminRowsSkeleton count={4} />
                  ) : vouchers.length === 0 ? (
                    <p className="text-xs text-[#141A12]/60">No vouchers created yet.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs border-collapse">
                        <thead>
                          <tr className="border-b border-black/[0.08] text-[#141A12]/55">
                            <th className="py-2 pr-3 font-medium">Code</th>
                            <th className="py-2 px-3 font-medium">Tokens</th>
                            <th className="py-2 px-3 font-medium">Redemptions</th>
                            <th className="py-2 px-3 font-medium">Expires</th>
                            <th className="py-2 px-3 font-medium">Status</th>
                            <th className="py-2 pl-3 font-medium text-right">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-black/[0.06]">
                          {vouchers.map((v) => (
                            <tr key={v.id}>
                              <td className="py-3 pr-3 font-mono font-semibold text-[#141A12]">
                                {v.code}
                              </td>
                              <td className="py-3 px-3 font-mono tabular-nums">
                                {formatTokenCount(v.millitokens)}
                              </td>
                              <td className="py-3 px-3 font-mono tabular-nums">
                                {v.redemptionCount} / {v.maxRedemptions}
                              </td>
                              <td className="py-3 px-3 text-[#141A12]/70">
                                {v.expiresAt ? formatDateTime(v.expiresAt) : 'No expiry'}
                              </td>
                              <td className="py-3 px-3">
                                {v.isActive ? 'Enabled' : 'Disabled'}
                              </td>
                              <td className="py-3 pl-3 text-right">
                                <button
                                  type="button"
                                  onClick={() => void handleToggleVoucher(v.id, !v.isActive)}
                                  className="px-3 py-1.5 rounded-lg border border-black/14 hover:bg-black/5 text-xs font-medium cursor-pointer"
                                >
                                  {v.isActive ? 'Disable' : 'Enable'}
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                {/* Voucher Redemptions Log */}
                <div className="rounded-[24px] border border-black/[0.08] bg-white p-6 shadow-sm space-y-4">
                  <h3 className="font-display text-base font-semibold text-[#141A12]">
                    Voucher Redemptions
                  </h3>
                  {redemptions.length === 0 ? (
                    <p className="text-xs text-[#141A12]/60">No vouchers redeemed yet.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs border-collapse">
                        <thead>
                          <tr className="border-b border-black/[0.08] text-[#141A12]/55">
                            <th className="py-2 pr-3 font-medium">Code</th>
                            <th className="py-2 px-3 font-medium">Account</th>
                            <th className="py-2 px-3 font-medium">Tokens</th>
                            <th className="py-2 pl-3 font-medium text-right">Redeemed At</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-black/[0.06]">
                          {redemptions.map((r) => (
                            <tr key={r.id}>
                              <td className="py-2.5 pr-3 font-mono font-semibold">{r.voucherCode}</td>
                              <td className="py-2.5 px-3">{r.userEmail}</td>
                              <td className="py-2.5 px-3 font-mono tabular-nums">
                                +{formatTokenCount(r.millitokens)}
                              </td>
                              <td className="py-2.5 pl-3 text-right tabular-nums text-[#141A12]/65">
                                {formatDateTime(r.redeemedAt)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </section>
            )}

            {/* CLIPPER HUB WAITLIST TAB */}
            {tab === 'waitlist' && (
              <section className="rounded-[24px] border border-black/[0.08] bg-white p-6 shadow-sm space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-lg font-semibold text-[#141A12]">
                      Waitlisted People
                    </h2>
                    <p className="text-xs text-[#141A12]/60">
                      Clipper Hub waitlist registrations stored in Supabase (no free starter tokens granted).
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    <div className="relative">
                      <Search className="w-4 h-4 text-[#141A12]/45 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={waitlistSearch}
                        onChange={(e) => setWaitlistSearch(e.target.value)}
                        placeholder="Search email or page..."
                        className="h-10 rounded-xl border border-black/14 bg-[#F7F9FC] pl-9 pr-3 text-xs"
                      />
                    </div>
                    <select
                      value={waitlistStatusFilter}
                      onChange={(e) => setWaitlistStatusFilter(e.target.value)}
                      className="h-10 rounded-xl border border-black/14 bg-white px-3 text-xs"
                    >
                      <option value="all">All Statuses</option>
                      <option value="waitlisted">Waitlisted</option>
                      <option value="invited">Invited</option>
                      <option value="archived">Archived</option>
                    </select>
                  </div>
                </div>

                {waitlistLoading ? (
                  <AdminRowsSkeleton count={4} />
                ) : waitlistEntries.length === 0 ? (
                  <p className="py-8 text-center text-sm text-[#141A12]/60">
                    No waitlist registrations recorded yet.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="border-b border-black/[0.08] text-[#141A12]/55">
                          <th className="py-2.5 pr-3 font-medium">Email &amp; Name</th>
                          <th className="py-2.5 px-3 font-medium">Clipping Page</th>
                          <th className="py-2.5 px-3 font-medium">Platform</th>
                          <th className="py-2.5 px-3 font-medium">Handle / URL</th>
                          <th className="py-2.5 px-3 font-medium">Registered</th>
                          <th className="py-2.5 pl-3 font-medium text-right">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-black/[0.06]">
                        {waitlistEntries.map((entry) => (
                          <tr key={entry.id}>
                            <td className="py-3 pr-3">
                              <p className="font-semibold text-[#141A12]">{entry.email}</p>
                              {entry.name && (
                                <p className="text-[11px] text-[#141A12]/60">{entry.name}</p>
                              )}
                            </td>
                            <td className="py-3 px-3 font-medium text-[#141A12]">{entry.pageName}</td>
                            <td className="py-3 px-3 text-[#141A12]/75">{entry.platform}</td>
                            <td className="py-3 px-3 font-mono text-[11px] text-[#141A12]/75">
                              {entry.handleOrUrl}
                            </td>
                            <td className="py-3 px-3 tabular-nums text-[#141A12]/65 whitespace-nowrap">
                              {formatDateTime(entry.createdAt)}
                            </td>
                            <td className="py-3 pl-3 text-right">
                              <select
                                value={entry.status}
                                onChange={(e) =>
                                  void handleWaitlistStatusChange(
                                    entry.id,
                                    e.target.value as 'waitlisted' | 'invited' | 'archived'
                                  )
                                }
                                className="h-8 rounded-lg border border-black/14 bg-white px-2 text-xs capitalize"
                              >
                                <option value="waitlisted">waitlisted</option>
                                <option value="invited">invited</option>
                                <option value="archived">archived</option>
                              </select>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            )}

            {/* REFERRAL ACTIVITY TAB */}
            {tab === 'referrals' && (
              <section className="rounded-[24px] border border-black/[0.08] bg-white p-6 shadow-sm space-y-4">
                <h2 className="font-display text-lg font-semibold text-[#141A12]">
                  Referral Activity
                </h2>
                {refTxLoading ? (
                  <AdminRowsSkeleton count={4} />
                ) : referrals.length === 0 ? (
                  <p className="py-8 text-center text-sm text-[#141A12]/60">
                    No referral relationships recorded yet.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="border-b border-black/[0.08] text-[#141A12]/55">
                          <th className="py-2 pr-3 font-medium">Referrer</th>
                          <th className="py-2 px-3 font-medium">Referred User</th>
                          <th className="py-2 px-3 font-medium">Code</th>
                          <th className="py-2 px-3 font-medium">Signup</th>
                          <th className="py-2 px-3 font-medium">First Top-Up</th>
                          <th className="py-2 px-3 font-medium text-right">Rewarded</th>
                          <th className="py-2 pl-3 font-medium text-right">Date</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-black/[0.06]">
                        {referrals.map((r) => (
                          <tr key={r.id}>
                            <td className="py-3 pr-3 font-medium">{r.referrerEmail}</td>
                            <td className="py-3 px-3">{r.referredEmail}</td>
                            <td className="py-3 px-3 font-mono">{r.referralCodeUsed}</td>
                            <td className="py-3 px-3 capitalize">{r.signupStatus.replace('_', ' ')}</td>
                            <td className="py-3 px-3 capitalize">{r.firstTopupStatus.replace('_', ' ')}</td>
                            <td className="py-3 px-3 text-right font-mono tabular-nums">
                              {formatTokenCount(r.tokensEarnedMillitokens)}
                            </td>
                            <td className="py-3 pl-3 text-right tabular-nums text-[#141A12]/65">
                              {formatDateTime(r.createdAt)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            )}

            {/* TRANSACTIONS & AUDIT LOGS TAB */}
            {tab === 'transactions' && (
              <section className="space-y-6">
                <div className="rounded-[24px] border border-black/[0.08] bg-white p-6 shadow-sm space-y-4">
                  <h2 className="font-display text-lg font-semibold text-[#141A12]">
                    Immutable Token Ledger
                  </h2>
                  {refTxLoading ? (
                    <AdminRowsSkeleton count={4} />
                  ) : transactionRows.length === 0 ? (
                    <p className="py-6 text-xs text-[#141A12]/60">No ledger transactions yet.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs border-collapse">
                        <thead>
                          <tr className="border-b border-black/[0.08] text-[#141A12]/55">
                            <th className="py-2 pr-3 font-medium">Type</th>
                            <th className="py-2 px-3 font-medium">Account</th>
                            <th className="py-2 px-3 font-medium">Note</th>
                            <th className="py-2 px-3 font-medium text-right">Delta</th>
                            <th className="py-2 px-3 font-medium text-right">Balance After</th>
                            <th className="py-2 pl-3 font-medium text-right">Timestamp</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-black/[0.06]">
                          {transactionRows.map((entry) => (
                            <tr key={entry.id}>
                              <td className="py-2.5 pr-3 font-mono uppercase">{entry.kind}</td>
                              <td className="py-2.5 px-3 text-[11px] text-[#141A12]/75">
                                {entry.userEmail}
                              </td>
                              <td className="py-2.5 px-3">{entry.note}</td>
                              <td
                                className={`py-2.5 px-3 text-right font-mono font-semibold tabular-nums ${
                                  entry.deltaMillitokens >= 0 ? 'text-emerald-700' : 'text-[#141A12]'
                                }`}
                              >
                                {entry.deltaMillitokens >= 0 ? '+' : '-'}
                                {formatTokenCount(Math.abs(entry.deltaMillitokens))}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                                {formatTokenCount(entry.balanceAfterMillitokens)}
                              </td>
                              <td className="py-2.5 pl-3 text-right tabular-nums text-[#141A12]/65 whitespace-nowrap">
                                {formatDateTime(entry.createdAt)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                <div className="rounded-[24px] border border-black/[0.08] bg-white p-6 shadow-sm space-y-4">
                  <h2 className="font-display text-lg font-semibold text-[#141A12]">
                    Admin Audit Logs
                  </h2>
                  {auditLogs.length === 0 ? (
                    <p className="py-6 text-xs text-[#141A12]/60">No admin actions recorded yet.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs border-collapse">
                        <thead>
                          <tr className="border-b border-black/[0.08] text-[#141A12]/55">
                            <th className="py-2 pr-3 font-medium">Action</th>
                            <th className="py-2 px-3 font-medium">Admin</th>
                            <th className="py-2 px-3 font-medium">Target</th>
                            <th className="py-2 px-3 font-medium">Reason</th>
                            <th className="py-2 px-3 font-medium text-right">Amount</th>
                            <th className="py-2 pl-3 font-medium text-right">Date</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-black/[0.06]">
                          {auditLogs.map((log) => (
                            <tr key={log.id}>
                              <td className="py-2.5 pr-3 font-mono uppercase">{log.actionType}</td>
                              <td className="py-2.5 px-3">{log.adminEmail}</td>
                              <td className="py-2.5 px-3">{log.targetEmail || '—'}</td>
                              <td className="py-2.5 px-3">{log.reason}</td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                                {log.amountMillitokens !== null
                                  ? `${log.amountMillitokens >= 0 ? '+' : '-'}${formatTokenCount(
                                      Math.abs(log.amountMillitokens)
                                    )}`
                                  : '—'}
                              </td>
                              <td className="py-2.5 pl-3 text-right tabular-nums text-[#141A12]/65 whitespace-nowrap">
                                {formatDateTime(log.createdAt)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </section>
            )}
          </>
        )}
      </main>
    </WorkspaceShell>
  );
}
