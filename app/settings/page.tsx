'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Check,
  Coins,
  Loader2,
  LogOut,
  Save,
  SlidersHorizontal,
} from 'lucide-react';
import {
  DEFAULT_SUBTITLE_SETTINGS,
  formatTokenCount,
  SUBTITLE_COLOR_PRESETS,
  VERIFIED_SUBTITLE_FONTS,
} from '@/src/shared/clipthat-config';
import { useAuth } from '@/src/components/AuthProvider';
import { UserAvatar } from '@/src/components/UserAvatar';
import { WorkspaceHeader } from '@/src/components/WorkspaceHeader';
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
  const { user, ledger, loading, logout, updatePreferences } = useAuth();

  const [name, setName] = useState('');
  const [defaultShorts, setDefaultShorts] = useState(5);
  const [subtitleSettings, setSubtitleSettings] = useState<SubtitleCustomization>(
    DEFAULT_SUBTITLE_SETTINGS
  );
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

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
      setSavedNotice('Settings saved to your account.');
    }
  };

  const handleSignOut = async () => {
    await logout();
    router.replace('/');
  };

  if (loading || !user) {
    return (
      <div className="min-h-screen bg-black text-white flex items-center justify-center">
        <Loader2 className="w-5 h-5 animate-spin text-neutral-400" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-black text-white">
      <WorkspaceHeader tone="dark" />

      <main className="mx-auto max-w-[920px] px-4 sm:px-6 py-10 sm:py-14 space-y-8">
        <div className="border-b border-white/[0.08] pb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-white">
              Account Settings
            </h1>
            <p className="mt-1.5 text-sm text-neutral-400">
              Manage your profile, token ledger, and default Shorts generation preferences.
            </p>
          </div>
          <button
            type="button"
            onClick={handleSignOut}
            className="h-11 rounded-xl border border-white/15 bg-white/[0.03] hover:bg-white/[0.09] text-neutral-200 px-4 inline-flex items-center justify-center gap-2 text-sm font-medium transition-colors cursor-pointer shrink-0"
          >
            <LogOut className="w-4 h-4" />
            Sign Out
          </button>
        </div>

        {/* Profile & Balances */}
        <section className="grid grid-cols-1 md:grid-cols-12 gap-5">
          <div className="md:col-span-7 rounded-2xl border border-white/[0.08] bg-[#0B0B0C] p-6 flex items-center gap-4">
            <UserAvatar user={user} size="lg" tone="dark" />
            <div className="min-w-0 space-y-1">
              <div className="font-display text-lg font-semibold text-white truncate">
                {user.name}
              </div>
              <div className="text-sm text-neutral-400 truncate">{user.email}</div>
              <div className="text-xs text-neutral-500">
                Signed in with{' '}
                <span className="text-neutral-300">
                  {user.provider === 'google' ? 'Google OAuth' : 'Email & Password'}
                </span>
              </div>
            </div>
          </div>

          <div className="md:col-span-5 rounded-2xl border border-white/[0.08] bg-[#0B0B0C] p-6 flex flex-col justify-between gap-4">
            <div className="space-y-1">
              <div className="text-xs text-neutral-400 flex items-center gap-1.5">
                <Coins className="w-3.5 h-3.5" />
                Total Token Balance
              </div>
              <div className="font-display text-3xl font-semibold tabular-nums text-white">
                {formatTokenCount(user.totalMillitokens)}
              </div>
              <div className="text-xs text-neutral-400 tabular-nums">
                Purchased: {formatTokenCount(user.purchasedMillitokens)} · Promo:{' '}
                {formatTokenCount(user.promoMillitokens)}
              </div>
            </div>

            <Link
              href="/buy-tokens"
              className="h-10 rounded-xl bg-white text-black px-4 inline-flex items-center justify-center text-xs font-semibold hover:bg-neutral-200 transition-colors"
            >
              Buy Tokens (₹249 = 10 tokens)
            </Link>
          </div>
        </section>

        {/* Editable Defaults Form */}
        <form
          onSubmit={handleSave}
          className="rounded-2xl border border-white/[0.08] bg-[#0B0B0C] p-6 space-y-6"
        >
          <div className="flex items-center gap-2 border-b border-white/[0.07] pb-4">
            <SlidersHorizontal className="w-4 h-4 text-neutral-400" />
            <h2 className="font-display text-base font-semibold text-white">
              Profile & Default Shorts Preferences
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div className="space-y-2">
              <label htmlFor="settings-name" className="block text-xs font-medium text-neutral-300">
                Display Name
              </label>
              <input
                id="settings-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="h-11 w-full rounded-xl border border-white/12 bg-black px-3.5 text-sm text-white focus:outline-none focus:border-white/35"
              />
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-medium text-neutral-300">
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
                        ? 'border-white bg-white text-black'
                        : 'border-white/12 bg-black text-neutral-300 hover:border-white/30'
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
                className="block text-xs font-medium text-neutral-300"
              >
                Default Subtitle Font
              </label>
              <select
                id="settings-font"
                value={subtitleSettings.fontFamily}
                onChange={(e) =>
                  setSubtitleSettings((prev) => ({ ...prev, fontFamily: e.target.value }))
                }
                className="h-11 w-full rounded-xl border border-white/12 bg-black px-3.5 text-sm text-white focus:outline-none focus:border-white/35"
              >
                {VERIFIED_SUBTITLE_FONTS.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.label} ({f.assName})
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-medium text-neutral-300">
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
                      className={`w-8 h-8 rounded-full border transition-transform cursor-pointer ${
                        selected
                          ? 'border-white scale-110'
                          : 'border-white/25 hover:scale-105'
                      }`}
                      style={{ backgroundColor: c.hex }}
                    />
                  );
                })}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div className="space-y-2">
              <label className="block text-xs font-medium text-neutral-300">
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
                        ? 'border-white bg-white text-black'
                        : 'border-white/12 bg-black text-neutral-300 hover:border-white/30'
                    }`}
                  >
                    {pos}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-medium text-neutral-300">
                Automatic Subject Tracking
              </label>
              <button
                type="button"
                onClick={() =>
                  setSubtitleSettings((prev) => ({
                    ...prev,
                    subjectTracking: !prev.subjectTracking,
                  }))
                }
                className={`h-11 w-full rounded-xl border px-4 flex items-center justify-between text-xs font-medium transition-colors cursor-pointer ${
                  subtitleSettings.subjectTracking
                    ? 'border-emerald-400/50 bg-emerald-500/10 text-emerald-200'
                    : 'border-white/12 bg-black text-neutral-300'
                }`}
              >
                <span>Keep active speaker centered in 9:16</span>
                <span className="font-semibold">
                  {subtitleSettings.subjectTracking ? 'On' : 'Off'}
                </span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-white/[0.07]">
            {savedNotice ? (
              <span className="text-xs text-emerald-400 inline-flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5" />
                {savedNotice}
              </span>
            ) : (
              <span className="text-xs text-neutral-500">
                New generations start with these defaults.
              </span>
            )}

            <button
              type="submit"
              disabled={saving}
              className="h-11 rounded-xl bg-white text-black px-5 inline-flex items-center gap-2 text-sm font-semibold hover:bg-neutral-200 transition-colors cursor-pointer disabled:opacity-50"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              Save Changes
            </button>
          </div>
        </form>

        {/* Token Ledger */}
        <section className="rounded-2xl border border-white/[0.08] bg-[#0B0B0C] p-6 space-y-4">
          <h2 className="font-display text-base font-semibold text-white">
            Token Ledger History
          </h2>

          {ledger.length === 0 ? (
            <p className="text-sm text-neutral-400">
              No token transactions recorded yet.
            </p>
          ) : (
            <div className="divide-y divide-white/[0.07]">
              {ledger.map((entry) => {
                const isPositive = entry.deltaMillitokens >= 0;
                return (
                  <div
                    key={entry.id}
                    className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-sm"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-neutral-200 font-medium truncate">{entry.note}</p>
                      <p className="text-xs text-neutral-500 tabular-nums">
                        {formatLedgerDate(entry.createdAt)}
                      </p>
                    </div>
                    <div className="flex items-center gap-4 shrink-0 tabular-nums">
                      <span
                        className={`font-mono font-semibold ${
                          isPositive ? 'text-emerald-400' : 'text-neutral-300'
                        }`}
                      >
                        {isPositive ? '+' : '-'}
                        {formatTokenCount(Math.abs(entry.deltaMillitokens))}
                      </span>
                      <span className="text-xs text-neutral-500 font-mono">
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
    </div>
  );
}
