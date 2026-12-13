'use client';

import React, { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowRight,
  ArrowUp,
  Captions,
  Check,
  ChevronDown,
  Coins,
  Film,
  Focus,
  Loader2,
  Plus,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import {
  DEFAULT_SUBTITLE_SETTINGS,
  formatTokenCount,
  shortsToMillitokens,
  SUBTITLE_COLOR_PRESETS,
  SUBTITLE_OUTLINE_PRESETS,
  VERIFIED_SUBTITLE_FONTS,
} from '@/src/shared/clipthat-config';
import {
  clearPendingUrl,
  readPendingUrl,
  savePendingUrl,
  useAuth,
} from '@/src/components/AuthProvider';
import { WorkspaceHeader } from '@/src/components/WorkspaceHeader';
import type { GenerationHistoryRecord, SubtitleCustomization } from '@/src/shared/types';

function DashboardContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, loading, refreshUser, updatePreferences } = useAuth();

  const [youtubeUrl, setYoutubeUrl] = useState('');
  const [requestedShorts, setRequestedShorts] = useState(5);
  const [subtitleSettings, setSubtitleSettings] = useState<SubtitleCustomization>(
    DEFAULT_SUBTITLE_SETTINGS
  );
  const [captionsPanelOpen, setCaptionsPanelOpen] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [insufficientModal, setInsufficientModal] = useState<{
    required: number;
    available: number;
  } | null>(null);

  const [recentGenerations, setRecentGenerations] = useState<GenerationHistoryRecord[]>([]);

  // Restore preserved URL from query parameter or session storage
  useEffect(() => {
    const queryUrl = searchParams.get('url') || '';
    if (queryUrl.trim()) {
      setYoutubeUrl(queryUrl.trim());
      savePendingUrl(queryUrl.trim());
    } else {
      const saved = readPendingUrl();
      if (saved) setYoutubeUrl(saved);
    }
  }, [searchParams]);

  // Hydrate saved user preferences once authenticated; redirect anonymous visitors to /auth
  useEffect(() => {
    if (!loading && !user) {
      const candidate = searchParams.get('url') || readPendingUrl();
      const target = candidate
        ? `/auth?next=/dashboard&url=${encodeURIComponent(candidate)}`
        : '/auth?next=/dashboard';
      router.replace(target);
      return;
    }
    if (user) {
      setRequestedShorts(user.preferences?.defaultShorts || 5);
      if (user.preferences?.subtitleSettings) {
        setSubtitleSettings(user.preferences.subtitleSettings);
      }
      fetch('/api/generations', { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((data: { generations?: GenerationHistoryRecord[] } | null) => {
          if (data?.generations) {
            setRecentGenerations(data.generations.slice(0, 3));
          }
        })
        .catch(() => {});
    }
  }, [loading, user, router, searchParams]);

  const handleUrlChange = (val: string) => {
    setYoutubeUrl(val);
    if (val.trim()) {
      savePendingUrl(val);
    } else {
      clearPendingUrl();
    }
  };

  const handlePlusPaste = async () => {
    setErrorMsg(null);
    if (navigator.clipboard?.readText) {
      try {
        const text = (await navigator.clipboard.readText()).trim();
        if (text) {
          handleUrlChange(text);
          return;
        }
      } catch {
        // Ignore clipboard denial
      }
    }
    document.getElementById('dashboard-youtube-input')?.focus();
  };

  const updateSub = (patch: Partial<SubtitleCustomization>) => {
    setSubtitleSettings((prev) => {
      const next = { ...prev, ...patch };
      void updatePreferences({ subtitleSettings: next });
      return next;
    });
  };

  const handleShortsSelect = (count: number) => {
    setRequestedShorts(count);
    void updatePreferences({ defaultShorts: count });
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting || !user) return;
    setErrorMsg(null);

    const trimmed = youtubeUrl.trim();
    if (!trimmed) {
      setErrorMsg('Paste a valid YouTube link first.');
      return;
    }

    const requiredMilli = shortsToMillitokens(requestedShorts);
    if (user.totalMillitokens < requiredMilli) {
      setInsufficientModal({
        required: Number((requiredMilli / 1000).toFixed(2)),
        available: Number((user.totalMillitokens / 1000).toFixed(2)),
      });
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch('/api/jobs/youtube', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: trimmed,
          requested_shorts: requestedShorts,
          subtitle_settings: subtitleSettings,
        }),
      });
      const data = (await res.json()) as {
        job_id?: string;
        code?: string;
        required_tokens?: number;
        available_tokens?: number;
        detail?: string;
      };

      if (res.status === 402 || data.code === 'INSUFFICIENT_TOKENS') {
        setInsufficientModal({
          required: data.required_tokens ?? Number((requiredMilli / 1000).toFixed(2)),
          available: data.available_tokens ?? Number((user.totalMillitokens / 1000).toFixed(2)),
        });
        return;
      }

      if (!res.ok || !data.job_id) {
        setErrorMsg(data.detail || 'Unable to start generation. Check your YouTube URL and try again.');
        return;
      }

      clearPendingUrl();
      await refreshUser();
      router.push(`/generate/${data.job_id}`);
    } catch {
      setErrorMsg('Network error reaching ClipThat pipeline server.');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (loading || !user) {
    return (
      <div className="min-h-screen bg-black text-white flex items-center justify-center text-sm text-neutral-400">
        Loading studio workspace...
      </div>
    );
  }

  const requiredMilli = shortsToMillitokens(requestedShorts);
  const hasUrl = youtubeUrl.trim().length > 0;
  const activeFontMeta =
    VERIFIED_SUBTITLE_FONTS.find((f) => f.id === subtitleSettings.fontFamily) ||
    VERIFIED_SUBTITLE_FONTS[0];

  return (
    <div className="min-h-screen bg-black text-white flex flex-col">
      <WorkspaceHeader tone="dark" />

      <main className="flex-1 mx-auto w-full max-w-[1100px] px-4 sm:px-6 pt-8 sm:pt-12 pb-20 space-y-12">
        {/* Welcome & Main Composer Section */}
        <section aria-labelledby="dashboard-heading" className="mx-auto max-w-[780px]">
          <div className="mb-6">
            <p className="text-xs text-neutral-500">
              Welcome back, {user.name.split(' ')[0]} · Balance:{' '}
              <span className="font-mono text-white tabular-nums">
                {formatTokenCount(user.totalMillitokens)} tokens
              </span>
            </p>
            <h1
              id="dashboard-heading"
              className="mt-2 font-display text-2xl sm:text-4xl font-medium tracking-[-0.025em] text-white text-balance"
            >
              Turn your next YouTube video into framed Shorts
            </h1>
          </div>

          {/* Primary URL Composer — Upload MP4 Removed, Small + Icon & Arrow Submit Preserved */}
          <form
            onSubmit={handleGenerate}
            className="rounded-2xl border border-white/14 bg-[#09090B] focus-within:border-white/35 transition-colors shadow-[0_20px_60px_rgba(0,0,0,0.65)]"
          >
            <div className="px-4 sm:px-5 pt-4 pb-3 flex items-center gap-3">
              <button
                type="button"
                onClick={handlePlusPaste}
                title="Paste link from clipboard"
                aria-label="Paste link from clipboard"
                className="h-9 w-9 rounded-full border border-white/12 bg-white/[0.04] hover:bg-white/[0.12] flex items-center justify-center text-neutral-300 hover:text-white transition-colors shrink-0 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
              </button>

              <input
                id="dashboard-youtube-input"
                type="url"
                value={youtubeUrl}
                onChange={(e) => handleUrlChange(e.target.value)}
                placeholder="Paste a YouTube link (e.g. https://www.youtube.com/watch?v=...)"
                aria-label="YouTube video link"
                className="flex-1 min-w-0 bg-transparent text-base text-white placeholder:text-neutral-600 focus:outline-none py-1.5"
              />

              <button
                type="submit"
                disabled={isSubmitting || !hasUrl}
                aria-label="Generate Shorts"
                className="h-10 w-10 rounded-full bg-white text-black hover:bg-neutral-200 disabled:bg-white/12 disabled:text-neutral-600 transition-colors flex items-center justify-center shrink-0 cursor-pointer disabled:cursor-not-allowed"
              >
                {isSubmitting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <ArrowUp className="w-4 h-4 stroke-[2.2]" />
                )}
              </button>
            </div>

            {errorMsg && (
              <div className="mx-4 mb-3 rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-200 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 text-red-400" />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* Progressive Disclosure: Generation Settings appear ONLY after URL is entered */}
            <AnimatePresence>
              {hasUrl && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                  className="overflow-hidden border-t border-white/[0.08]"
                >
                  <div className="p-4 sm:p-5 space-y-5">
                    {/* Top Row: Select Shorts + Live Token Cost + Select Captions Button */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div>
                        <p className="text-xs font-medium text-neutral-300">Select Shorts</p>
                        <div
                          className="mt-2 inline-flex items-center gap-1 rounded-xl border border-white/10 bg-black p-1"
                          role="group"
                          aria-label="Select Shorts"
                        >
                          {[1, 2, 3, 4, 5].map((count) => {
                            const active = requestedShorts === count;
                            return (
                              <button
                                key={count}
                                type="button"
                                onClick={() => handleShortsSelect(count)}
                                className={`min-h-[36px] min-w-[42px] px-3 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                                  active
                                    ? 'bg-white text-black'
                                    : 'text-neutral-400 hover:text-white'
                                }`}
                              >
                                {count}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-3">
                        <div className="text-left sm:text-right">
                          <p className="text-[11px] text-neutral-500">Token requirement</p>
                          <p className="font-mono text-sm font-semibold tabular-nums text-white">
                            {formatTokenCount(requiredMilli)} token
                            {requiredMilli === 1000 ? '' : 's'}
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={() => setCaptionsPanelOpen((o) => !o)}
                          aria-expanded={captionsPanelOpen}
                          className={`min-h-[42px] px-4 rounded-xl border text-xs font-medium inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
                            captionsPanelOpen
                              ? 'border-white bg-white text-black'
                              : 'border-white/15 bg-white/[0.04] text-white hover:bg-white/[0.1]'
                          }`}
                        >
                          <Captions className="w-4 h-4 shrink-0" aria-hidden="true" />
                          <span>Select Captions</span>
                          <ChevronDown
                            className={`w-3.5 h-3.5 transition-transform ${
                              captionsPanelOpen ? 'rotate-180' : ''
                            }`}
                          />
                        </button>
                      </div>
                    </div>

                    {/* Expandable Subtitle & Subject Tracking Customization Panel */}
                    <AnimatePresence>
                      {captionsPanelOpen && (
                        <motion.div
                          initial={{ opacity: 0, y: -6 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -6 }}
                          transition={{ duration: 0.16 }}
                          className="rounded-xl border border-white/10 bg-black p-4 sm:p-5 space-y-6"
                        >
                          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                            {/* Left: Real-Time 9:16 Export Preview */}
                            <div className="lg:col-span-4">
                              <p className="text-xs font-medium text-neutral-400 mb-2.5">
                                Live 9:16 Export Preview
                              </p>
                              <div className="relative aspect-[9/16] max-w-[210px] mx-auto lg:mx-0 rounded-2xl overflow-hidden border border-white/14 bg-gradient-to-b from-neutral-800 via-neutral-900 to-black flex flex-col justify-between p-4">
                                <div className="flex items-center justify-between text-[10px] font-mono text-neutral-400">
                                  <span>1080×1920</span>
                                  <span>
                                    {subtitleSettings.subjectTracking ? 'Tracked' : 'Center'}
                                  </span>
                                </div>

                                <div
                                  className={`flex flex-col ${
                                    subtitleSettings.position === 'top'
                                      ? 'justify-start pt-4'
                                      : subtitleSettings.position === 'middle'
                                      ? 'justify-center'
                                      : 'justify-end pb-5'
                                  } flex-1`}
                                >
                                  <div className="text-center px-1">
                                    <span
                                      className="inline-block rounded-md px-2 py-1 leading-tight"
                                      style={{
                                        fontFamily: activeFontMeta.previewCssFamily,
                                        fontWeight: activeFontMeta.sampleWeight,
                                        color: subtitleSettings.textColor,
                                        fontSize:
                                          subtitleSettings.size === 'compact'
                                            ? '13px'
                                            : subtitleSettings.size === 'large'
                                            ? '17px'
                                            : '15px',
                                        backgroundColor: subtitleSettings.bgBox
                                          ? 'rgba(0,0,0,0.82)'
                                          : 'transparent',
                                        textShadow: subtitleSettings.bgBox
                                          ? 'none'
                                          : `0 2px 6px ${subtitleSettings.outlineColor}, 1px 1px 0 ${subtitleSettings.outlineColor}, -1px -1px 0 ${subtitleSettings.outlineColor}`,
                                      }}
                                    >
                                      Every caption matches this color &amp; font
                                    </span>
                                  </div>
                                </div>
                              </div>
                            </div>

                            {/* Right: Working Worker Controls */}
                            <div className="lg:col-span-8 space-y-5">
                              {/* 1. Subtitle Text Color */}
                              <div>
                                <div className="flex items-center justify-between gap-2 mb-2">
                                  <label className="text-xs font-medium text-neutral-200">
                                    Select Your Subtitle Color
                                  </label>
                                  <span className="font-mono text-xs text-neutral-400 tabular-nums">
                                    {subtitleSettings.textColor}
                                  </span>
                                </div>
                                <div className="flex flex-wrap items-center gap-2">
                                  {SUBTITLE_COLOR_PRESETS.map((preset) => {
                                    const selected =
                                      subtitleSettings.textColor.toUpperCase() === preset.hex;
                                    return (
                                      <button
                                        key={preset.hex}
                                        type="button"
                                        onClick={() => updateSub({ textColor: preset.hex })}
                                        title={preset.name}
                                        aria-label={`Subtitle color ${preset.name}`}
                                        className={`h-9 w-9 rounded-full border-2 flex items-center justify-center transition-transform cursor-pointer ${
                                          selected
                                            ? 'border-white scale-110'
                                            : 'border-white/20 hover:scale-105'
                                        }`}
                                        style={{ backgroundColor: preset.hex }}
                                      >
                                        {selected && (
                                          <Check
                                            className={`w-3.5 h-3.5 ${
                                              preset.hex === '#FFFFFF' || preset.hex === '#F4E6A1'
                                                ? 'text-black'
                                                : 'text-white'
                                            }`}
                                          />
                                        )}
                                      </button>
                                    );
                                  })}
                                  <label className="h-9 px-2.5 rounded-full border border-white/15 bg-white/[0.04] inline-flex items-center gap-2 text-xs text-neutral-300 cursor-pointer hover:border-white/30">
                                    <input
                                      type="color"
                                      value={subtitleSettings.textColor}
                                      onChange={(e) =>
                                        updateSub({ textColor: e.target.value.toUpperCase() })
                                      }
                                      className="h-5 w-5 bg-transparent border-0 cursor-pointer"
                                    />
                                    <span>Custom</span>
                                  </label>
                                </div>
                              </div>

                              {/* 2. Verified Subtitle Font Choices with Previews */}
                              <div>
                                <label className="block text-xs font-medium text-neutral-200 mb-2">
                                  Select Your Preferred Font
                                </label>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                  {VERIFIED_SUBTITLE_FONTS.map((font) => {
                                    const selected = subtitleSettings.fontFamily === font.id;
                                    return (
                                      <button
                                        key={font.id}
                                        type="button"
                                        onClick={() => updateSub({ fontFamily: font.id })}
                                        className={`text-left rounded-xl border px-3.5 py-2.5 transition-colors cursor-pointer ${
                                          selected
                                            ? 'border-white bg-white/[0.09]'
                                            : 'border-white/10 bg-white/[0.02] hover:border-white/25'
                                        }`}
                                      >
                                        <div className="flex items-center justify-between gap-2">
                                          <span
                                            className="text-sm font-semibold text-white"
                                            style={{ fontFamily: font.previewCssFamily }}
                                          >
                                            {font.label}
                                          </span>
                                          {selected && <Check className="w-3.5 h-3.5 text-white shrink-0" />}
                                        </div>
                                        <p className="mt-0.5 text-[11px] text-neutral-400">
                                          {font.assName} · {font.tagline}
                                        </p>
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>

                              {/* 3. Position, Size, Outline & Subject Tracking */}
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div>
                                  <p className="text-xs font-medium text-neutral-200 mb-2">
                                    Caption Position
                                  </p>
                                  <div className="grid grid-cols-3 gap-1 rounded-xl border border-white/10 bg-[#09090B] p-1">
                                    {(['bottom', 'middle', 'top'] as const).map((pos) => (
                                      <button
                                        key={pos}
                                        type="button"
                                        onClick={() => updateSub({ position: pos })}
                                        className={`min-h-[34px] rounded-lg text-xs font-medium capitalize transition-colors cursor-pointer ${
                                          subtitleSettings.position === pos
                                            ? 'bg-white text-black'
                                            : 'text-neutral-400 hover:text-white'
                                        }`}
                                      >
                                        {pos}
                                      </button>
                                    ))}
                                  </div>
                                </div>

                                <div>
                                  <p className="text-xs font-medium text-neutral-200 mb-2">
                                    Text Size
                                  </p>
                                  <div className="grid grid-cols-3 gap-1 rounded-xl border border-white/10 bg-[#09090B] p-1">
                                    {(['compact', 'standard', 'large'] as const).map((sz) => (
                                      <button
                                        key={sz}
                                        type="button"
                                        onClick={() => updateSub({ size: sz })}
                                        className={`min-h-[34px] rounded-lg text-xs font-medium capitalize transition-colors cursor-pointer ${
                                          subtitleSettings.size === sz
                                            ? 'bg-white text-black'
                                            : 'text-neutral-400 hover:text-white'
                                        }`}
                                      >
                                        {sz}
                                      </button>
                                    ))}
                                  </div>
                                </div>
                              </div>

                              <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-white/[0.08]">
                                <div className="flex items-center gap-2">
                                  <span className="text-xs text-neutral-400">Outline:</span>
                                  {SUBTITLE_OUTLINE_PRESETS.map((ol) => (
                                    <button
                                      key={ol.hex}
                                      type="button"
                                      onClick={() => updateSub({ outlineColor: ol.hex })}
                                      title={`Outline ${ol.name}`}
                                      className={`h-6 w-6 rounded-full border cursor-pointer ${
                                        subtitleSettings.outlineColor === ol.hex
                                          ? 'border-white ring-1 ring-white'
                                          : 'border-white/25'
                                      }`}
                                      style={{ backgroundColor: ol.hex }}
                                    />
                                  ))}
                                </div>

                                <div className="flex flex-wrap items-center gap-4">
                                  <label className="inline-flex items-center gap-2 text-xs text-neutral-300 cursor-pointer">
                                    <input
                                      type="checkbox"
                                      checked={subtitleSettings.bgBox}
                                      onChange={(e) => updateSub({ bgBox: e.target.checked })}
                                      className="h-4 w-4 accent-white rounded cursor-pointer"
                                    />
                                    <span>Caption Backdrop Box</span>
                                  </label>

                                  <label className="inline-flex items-center gap-2 text-xs text-neutral-200 cursor-pointer">
                                    <input
                                      type="checkbox"
                                      checked={subtitleSettings.subjectTracking}
                                      onChange={(e) =>
                                        updateSub({ subjectTracking: e.target.checked })
                                      }
                                      className="h-4 w-4 accent-white rounded cursor-pointer"
                                    />
                                    <span>Subject Tracking (9:16)</span>
                                  </label>
                                </div>
                              </div>
                            </div>
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs text-neutral-400">
                      <span>
                        0.2 tokens per Short · Outputs are kept downloadable for 5 minutes after completion
                      </span>
                      <button
                        type="submit"
                        disabled={isSubmitting}
                        className="min-h-[40px] rounded-xl bg-white text-black px-5 py-2 text-xs font-semibold hover:bg-neutral-200 transition-colors inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
                      >
                        {isSubmitting ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <>
                            <span>Start Generation</span>
                            <ArrowRight className="w-3.5 h-3.5" />
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </form>
        </section>

        {/* Creator Workspace Overview & Useful Sections */}
        <section className="grid grid-cols-1 md:grid-cols-3 gap-5">
          <div className="rounded-2xl border border-white/10 bg-[#09090B] p-6">
            <Focus className="w-5 h-5 text-white mb-4" aria-hidden="true" />
            <h2 className="font-display text-lg font-medium text-white">
              Dynamic Subject Tracking
            </h2>
            <p className="mt-2 text-sm text-neutral-400 leading-relaxed">
              Automatically follows the primary speaker across horizontal pans, interviews, and left-to-right movement inside a smooth 1080×1920 vertical frame.
            </p>
          </div>

          <div className="rounded-2xl border border-white/10 bg-[#09090B] p-6">
            <SlidersHorizontal className="w-5 h-5 text-white mb-4" aria-hidden="true" />
            <h2 className="font-display text-lg font-medium text-white">
              Custom Burned Captions
            </h2>
            <p className="mt-2 text-sm text-neutral-400 leading-relaxed">
              Choose exact hex subtitle colors, verified typography, screen position, and optional backdrop framing baked straight into every exported MP4.
            </p>
          </div>

          <div className="rounded-2xl border border-white/10 bg-[#09090B] p-6">
            <Coins className="w-5 h-5 text-white mb-4" aria-hidden="true" />
            <h2 className="font-display text-lg font-medium text-white">
              Fractional Pay-As-You-Go
            </h2>
            <p className="mt-2 text-sm text-neutral-400 leading-relaxed">
              No monthly plans or lock-in. Pay strictly 0.2 tokens per Short generated (₹249 = 10 tokens = 50 Shorts), with automatic refunds on cancellations or failures.
            </p>
          </div>
        </section>

        {/* Quick-Start Guide + Tips for Better Shorts */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 rounded-2xl border border-white/10 bg-[#09090B] p-6 sm:p-7">
            <h2 className="font-display text-xl font-medium text-white">How ClipThat Works</h2>
            <ol className="mt-5 space-y-4">
              <li className="flex gap-4">
                <span className="font-mono text-xs text-neutral-500 pt-0.5 tabular-nums">01</span>
                <div>
                  <h3 className="text-sm font-medium text-white">Paste a public YouTube link</h3>
                  <p className="mt-1 text-sm text-neutral-400">
                    Supports standard videos, podcasts, interviews, and Shorts sources up to 30 minutes long.
                  </p>
                </div>
              </li>
              <li className="flex gap-4">
                <span className="font-mono text-xs text-neutral-500 pt-0.5 tabular-nums">02</span>
                <div>
                  <h3 className="text-sm font-medium text-white">Choose 1–5 Shorts &amp; subtitle styles</h3>
                  <p className="mt-1 text-sm text-neutral-400">
                    Customize fonts, colors, placement, and enable 9:16 subject tracking in one click.
                  </p>
                </div>
              </li>
              <li className="flex gap-4">
                <span className="font-mono text-xs text-neutral-500 pt-0.5 tabular-nums">03</span>
                <div>
                  <h3 className="text-sm font-medium text-white">Preview &amp; download within 5 minutes</h3>
                  <p className="mt-1 text-sm text-neutral-400">
                    Watch clips directly on the completion screen and grab individual MP4s or the full ZIP bundle before the 5-minute temporary storage window expires.
                  </p>
                </div>
              </li>
            </ol>
          </div>

          <div className="lg:col-span-5 rounded-2xl border border-white/10 bg-[#09090B] p-6 sm:p-7 flex flex-col justify-between">
            <div>
              <h2 className="font-display text-xl font-medium text-white">
                Tips for Higher-Retention Shorts
              </h2>
              <ul className="mt-4 space-y-3 text-sm text-neutral-400 leading-relaxed">
                <li className="flex items-start gap-2.5">
                  <Sparkles className="w-4 h-4 text-neutral-300 shrink-0 mt-0.5" />
                  <span>Videos with clear spoken hooks or Q&amp;A segments produce the tightest 30–59s clips.</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Sparkles className="w-4 h-4 text-neutral-300 shrink-0 mt-0.5" />
                  <span>Keep subject tracking enabled for podcasts, debates, and walking vlogs so speakers stay centered.</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Sparkles className="w-4 h-4 text-neutral-300 shrink-0 mt-0.5" />
                  <span>Pair high-contrast yellow or white captions with a deep outline for mobile readability.</span>
                </li>
              </ul>
            </div>

            <div className="mt-6 pt-5 border-t border-white/[0.08] flex items-center justify-between gap-3">
              <Link
                href="/clipper-hub"
                className="text-xs font-medium text-neutral-300 hover:text-white transition-colors"
              >
                Earn free promo credits →
              </Link>
              <Link
                href="/buy-tokens"
                className="rounded-lg bg-white/10 hover:bg-white/20 px-3.5 py-2 text-xs font-medium text-white transition-colors whitespace-nowrap"
              >
                Buy Tokens
              </Link>
            </div>
          </div>
        </section>

        {/* Recent Activity Overview */}
        <section className="rounded-2xl border border-white/10 bg-[#09090B] p-6 sm:p-7">
          <div className="flex items-center justify-between gap-4 mb-5">
            <div>
              <h2 className="font-display text-lg font-medium text-white">Recent Generations</h2>
              <p className="text-xs text-neutral-400">
                Your generation history persists across sessions for all accounts.
              </p>
            </div>
            <Link
              href="/generations"
              className="text-xs font-medium text-neutral-300 hover:text-white transition-colors whitespace-nowrap"
            >
              View all →
            </Link>
          </div>

          {recentGenerations.length === 0 ? (
            <div className="rounded-xl border border-white/[0.07] bg-black px-5 py-8 text-center">
              <Film className="w-6 h-6 text-neutral-600 mx-auto mb-2.5" aria-hidden="true" />
              <p className="text-sm text-neutral-300">No Shorts generated yet</p>
              <p className="mt-1 text-xs text-neutral-500">
                Paste a YouTube URL above to create your first batch of captioned vertical clips.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-white/[0.07] rounded-xl border border-white/[0.08] bg-black">
              {recentGenerations.map((gen) => (
                <Link
                  key={gen.jobId}
                  href={`/generate/${gen.jobId}`}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3.5 hover:bg-white/[0.03] transition-colors"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-white truncate">{gen.youtubeUrl}</p>
                    <p className="mt-0.5 text-xs text-neutral-500 font-mono tabular-nums">
                      {gen.requestedShorts} Short{gen.requestedShorts === 1 ? '' : 's'} ·{' '}
                      {gen.subtitleSettings.fontFamily} ·{' '}
                      {new Date(gen.createdAt).toLocaleString()}
                    </p>
                  </div>
                  <span className="text-xs font-medium text-neutral-300 capitalize whitespace-nowrap">
                    {gen.status}
                  </span>
                </Link>
              ))}
            </div>
          )}
        </section>
      </main>

      {/* Insufficient Tokens Modal */}
      <AnimatePresence>
        {insufficientModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Not Enough Tokens"
          >
            <motion.div
              initial={{ scale: 0.96, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.96, opacity: 0 }}
              className="w-full max-w-md rounded-2xl border border-white/15 bg-[#09090B] p-6 text-white shadow-2xl"
            >
              <h2 className="font-display text-xl font-medium text-white">Not Enough Tokens</h2>
              <p className="mt-2 text-sm text-neutral-300 leading-relaxed">
                Buy some tokens to continue creating Shorts.
              </p>

              <div className="mt-4 rounded-xl border border-white/10 bg-black p-3.5 flex items-center justify-between text-xs">
                <div>
                  <p className="text-neutral-500">Required</p>
                  <p className="font-mono text-sm font-semibold text-white tabular-nums">
                    {insufficientModal.required} tokens
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-neutral-500">Available</p>
                  <p className="font-mono text-sm font-semibold text-neutral-300 tabular-nums">
                    {insufficientModal.available} tokens
                  </p>
                </div>
              </div>

              <div className="mt-6 flex flex-wrap items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setInsufficientModal(null)}
                  className="min-h-[42px] rounded-xl border border-white/14 px-4 py-2 text-xs font-medium text-neutral-300 hover:text-white transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <Link
                  href="/buy-tokens"
                  className="min-h-[42px] rounded-xl bg-white text-black px-5 py-2 text-xs font-semibold hover:bg-neutral-200 transition-colors inline-flex items-center gap-2"
                >
                  <span>Buy Tokens</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export default function DashboardPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-black text-white flex items-center justify-center text-sm text-neutral-400">
          Loading dashboard...
        </div>
      }
    >
      <DashboardContent />
    </Suspense>
  );
}
