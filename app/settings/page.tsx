'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Check,
  Coins,
  Loader2,
  Save,
  SlidersHorizontal,
  Ticket,
} from 'lucide-react';
import {
  DEFAULT_SUBTITLE_SETTINGS,
  formatTokenCount,
  SUBTITLE_COLOR_PRESETS,
  VERIFIED_SUBTITLE_FONTS,
} from '@/src/shared/clipthat-config';
import { useAuth } from '@/src/components/AuthProvider';
import { UserAvatar } from '@/src/components/UserAvatar';
import { WorkspaceShell } from '@/src/components/WorkspaceShell';
import type { SubtitleCustomization } from '@/src/shared/types';

function formatLedgerDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat('en-IN', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export default function SettingsPage() {
  const router = useRouter();
  const { user, ledger, loading, refreshUser, updatePreferences } = useAuth();

  const [name, setName] = useState('');
  const [defaultShorts, setDefaultShorts] = useState(5);
  const [subtitleSettings, setSubtitleSettings] = useState<SubtitleCustomization>(
    DEFAULT_SUBTITLE_SETTINGS
  );
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const [voucherCode, setVoucherCode] = useState('');
  const [redeeming, setRedeeming] = useState(false);
  const [voucherNotice, setVoucherNotice] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (!loading && !user) {
      router.replace('/auth?next=/settings');
      return;
    }
    if (user) {
      setName(user.name);
      setDefaultShorts(user.preferences?.defaultShorts || 5);
      setSubtitleSettings(user.preferences?.subtitleSettings || DEFAULT_SUBTITLE_SETTINGS);
    }
  }, [loading, user, router]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setSavedNotice(null);
    const updated = await updatePreferences({
      name: name.trim() || undefined,
      defaultShorts,
      subtitleSettings,
    });
    setSaving(false);
    if (updated) {
      setSavedNotice('Settings saved to your Supabase account.');
    }
  };

  const handleRedeemVoucher = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!voucherCode.trim() || redeeming) return;
    setRedeeming(true);
    setVoucherNotice(null);
    try {
      const res = await fetch('/api/vouchers/redeem', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: voucherCode.trim() }),
      });
      const data = (await res.json()) as {
        code?: string;
        creditedMillitokens?: number;
        detail?: string;
      };
      if (!res.ok) {
        setVoucherNotice({
          ok: false,
          text: data.detail || 'Unable to redeem voucher code.',
        });
        return;
      }
      setVoucherCode('');
      await refreshUser();
      setVoucherNotice({
        ok: true,
        text: `Redeemed ${data.code}: +${formatTokenCount(data.creditedMillitokens || 0)} tokens credited.`,
      });
    } catch {
      setVoucherNotice({ ok: false, text: 'Unable to redeem voucher right now.' });
    } finally {
      setRedeeming(false);
    }
  };

  if (loading || !user) {
    return (
      <WorkspaceShell>
        <div className="flex-1 flex items-center justify-center py-24">
          <Loader2 className="w-5 h-5 animate-spin text-white" />
        </div>
      </WorkspaceShell>
    );
  }

  return (
    <WorkspaceShell>
      <main className="mx-auto w-full max-w-[920px] px-4 sm:px-6 py-10 sm:py-14 space-y-7">
        <div className="text-white space-y-1.5">
          <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-[-0.025em]">
            Account Settings
          </h1>
          <p className="text-sm text-white/88">
            Manage your profile, voucher redemptions, default caption styles, and token ledger.
          </p>
        </div>

        {/* Profile & Balance Summary */}
        <section className="grid grid-cols-1 md:grid-cols-12 gap-5">
          <div className="md:col-span-7 rounded-[24px] border border-black/[0.08] bg-white p-6 flex items-center gap-4 shadow-[0_14px_40px_rgba(16,32,68,0.08)]">
            <UserAvatar user={user} size="lg" tone="dark" />
            <div className="min-w-0 space-y-1">
              <div className="font-display text-lg font-semibold text-[#141A12] truncate">
                {user.name}
              </div>
              <div className="text-sm text-[#141A12]/65 truncate">{user.email}</div>
              <div className="text-xs text-[#141A12]/50">
                Signed in with{' '}
                <span className="text-[#141A12]/80 font-medium">
                  {user.provider === 'google' ? 'Google OAuth' : 'Email & Password'}
                </span>
              </div>
            </div>
          </div>

          <div className="md:col-span-5 rounded-[24px] border border-black/[0.08] bg-white p-6 flex flex-col justify-center gap-1.5 shadow-[0_14px_40px_rgba(16,32,68,0.08)]">
            <div className="text-xs text-[#141A12]/60 flex items-center gap-1.5">
              <Coins className="w-3.5 h-3.5 text-[#2B74E4]" />
              <span>Total Token Balance</span>
            </div>
            <div className="font-display text-3xl font-semibold tabular-nums text-[#141A12]">
              {formatTokenCount(user.totalMillitokens)}
            </div>
            <div className="text-xs text-[#141A12]/60 tabular-nums">
              Purchased: {formatTokenCount(user.purchasedMillitokens)} · Promo:{' '}
              {formatTokenCount(user.promoMillitokens)}
            </div>
          </div>
        </section>

        {/* Redeem Voucher Code */}
        <section className="rounded-[24px] border border-black/[0.08] bg-white p-6 shadow-[0_12px_36px_rgba(16,32,68,0.06)] space-y-3">
          <div className="flex items-center gap-2">
            <Ticket className="w-4 h-4 text-[#2B74E4]" />
            <h2 className="font-display text-base font-semibold text-[#141A12]">
              Redeem Voucher Code
            </h2>
          </div>

          <form onSubmit={handleRedeemVoucher} className="flex flex-col sm:flex-row gap-3">
            <input
              type="text"
              value={voucherCode}
              onChange={(e) => setVoucherCode(e.target.value.toUpperCase())}
              placeholder="Enter voucher code (e.g. CLIP-XXXXXX)"
              className="flex-1 min-h-[46px] rounded-xl border border-black/14 bg-[#F7F9FC] px-3.5 text-sm font-mono text-[#141A12] uppercase placeholder:normal-case placeholder:font-sans focus:outline-none focus:border-[#2B74E4]"
            />
            <button
              type="submit"
              disabled={redeeming || !voucherCode.trim()}
              className="btn-clipthat-black text-sm shrink-0"
            >
              {redeeming ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Redeem Code'}
            </button>
          </form>

          {voucherNotice && (
            <p
              className={`text-xs font-medium ${
                voucherNotice.ok ? 'text-emerald-700' : 'text-red-600'
              }`}
            >
              {voucherNotice.text}
            </p>
          )}
        </section>

        {/* Editable Defaults Form (Subject Tracking toggle removed — permanently enabled) */}
        <form
          onSubmit={handleSave}
          className="rounded-[24px] border border-black/[0.08] bg-white p-6 shadow-[0_12px_36px_rgba(16,32,68,0.06)] space-y-6"
        >
          <div className="flex items-center justify-between gap-2 border-b border-black/[0.07] pb-4">
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4 text-[#2B74E4]" />
              <h2 className="font-display text-base font-semibold text-[#141A12]">
                Profile &amp; Default Generation Preferences
              </h2>
            </div>
            <span className="text-[11px] text-[#141A12]/55">
              Subject tracking &amp; burned captions stay active automatically
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div className="space-y-2">
              <label htmlFor="settings-name" className="block text-xs font-medium text-[#141A12]/75">
                Display Name
              </label>
              <input
                id="settings-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="h-11 w-full rounded-xl border border-black/14 bg-[#F7F9FC] px-3.5 text-sm text-[#141A12] focus:outline-none focus:border-[#2B74E4]"
              />
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-medium text-[#141A12]/75">
                Default Shorts Count
              </label>
              <div className="grid grid-cols-5 gap-2">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setDefaultShorts(n)}
                    className={`h-11 rounded-xl border text-sm font-semibold tabular-nums transition-colors cursor-pointer ${
                      defaultShorts === n
                        ? 'border-[#141A12] bg-[#141A12] text-white'
                        : 'border-black/12 bg-[#F7F9FC] text-[#141A12]/75 hover:border-black/30'
                    }`}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div className="space-y-2">
              <label
                htmlFor="settings-font"
                className="block text-xs font-medium text-[#141A12]/75"
              >
                Default Subtitle Font
              </label>
              <select
                id="settings-font"
                value={subtitleSettings.fontFamily}
                onChange={(e) =>
                  setSubtitleSettings((prev) => ({ ...prev, fontFamily: e.target.value }))
                }
                className="h-11 w-full rounded-xl border border-black/14 bg-[#F7F9FC] px-3.5 text-sm text-[#141A12] focus:outline-none focus:border-[#2B74E4]"
              >
                {VERIFIED_SUBTITLE_FONTS.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.label} ({f.assName})
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-medium text-[#141A12]/75">
                Default Text Color
              </label>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {SUBTITLE_COLOR_PRESETS.map((c) => {
                  const selected =
                    subtitleSettings.textColor.toUpperCase() === c.hex.toUpperCase();
                  return (
                    <button
                      key={c.hex}
                      type="button"
                      onClick={() =>
                        setSubtitleSettings((prev) => ({ ...prev, textColor: c.hex }))
                      }
                      aria-label={c.name}
                      title={c.name}
                      className={`w-8 h-8 rounded-full border-2 transition-transform cursor-pointer ${
                        selected
                          ? 'border-[#141A12] scale-110'
                          : 'border-black/15 hover:scale-105'
                      }`}
                      style={{ backgroundColor: c.hex }}
                    />
                  );
                })}
              </div>
            </div>
          </div>

          <div className="space-y-2 max-w-sm">
            <label className="block text-xs font-medium text-[#141A12]/75">
              Subtitle Placement
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(['top', 'middle', 'bottom'] as const).map((pos) => (
                <button
                  key={pos}
                  type="button"
                  onClick={() =>
                    setSubtitleSettings((prev) => ({ ...prev, position: pos }))
                  }
                  className={`h-11 rounded-xl border text-xs font-medium capitalize transition-colors cursor-pointer ${
                    subtitleSettings.position === pos
                      ? 'border-[#141A12] bg-[#141A12] text-white'
                      : 'border-black/12 bg-[#F7F9FC] text-[#141A12]/75 hover:border-black/30'
                  }`}
                >
                  {pos}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-black/[0.07]">
            {savedNotice ? (
              <span className="text-xs text-emerald-700 font-medium inline-flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5" />
                {savedNotice}
              </span>
            ) : (
              <span className="text-xs text-[#141A12]/55">
                New generations start with these saved defaults.
              </span>
            )}

            <button
              type="submit"
              disabled={saving}
              className="btn-clipthat-black text-sm"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              <span>Save Changes</span>
            </button>
          </div>
        </form>

        {/* Token Ledger */}
        <section className="rounded-[24px] border border-black/[0.08] bg-white p-6 shadow-[0_12px_36px_rgba(16,32,68,0.06)] space-y-4">
          <h2 className="font-display text-base font-semibold text-[#141A12]">
            Token Ledger History
          </h2>

          {ledger.length === 0 ? (
            <p className="text-sm text-[#141A12]/60">
              No token transactions recorded yet.
            </p>
          ) : (
            <div className="divide-y divide-black/[0.06]">
              {ledger.map((entry) => {
                const isPositive = entry.deltaMillitokens >= 0;
                return (
                  <div
                    key={entry.id}
                    className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-sm"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-[#141A12] font-medium truncate">{entry.note}</p>
                      <p className="text-xs text-[#141A12]/55 tabular-nums">
                        {formatLedgerDate(entry.createdAt)}
                      </p>
                    </div>
                    <div className="flex items-center gap-4 shrink-0 tabular-nums">
                      <span
                        className={`font-mono font-semibold ${
                          isPositive ? 'text-emerald-700' : 'text-[#141A12]'
                        }`}
                      >
                        {isPositive ? '+' : '-'}
                        {formatTokenCount(Math.abs(entry.deltaMillitokens))}
                      </span>
                      <span className="text-xs text-[#141A12]/55 font-mono">
                        Bal: {formatTokenCount(entry.balanceAfterMillitokens)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </main>
    </WorkspaceShell>
  );
}
