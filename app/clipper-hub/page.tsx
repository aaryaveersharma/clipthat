'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Loader2,
  ShieldCheck,
} from 'lucide-react';
import { useAuth } from '@/src/components/AuthProvider';
import { ConnectedNumberedSteps } from '@/src/components/ConnectedNumberedSteps';
import { WorkspaceShell } from '@/src/components/WorkspaceShell';

export default function ClipperHubPage() {
  const { user, loading, refreshUser, supabaseConfigured } = useAuth();

  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [pageName, setPageName] = useState('');
  const [platform, setPlatform] = useState('YouTube Shorts');
  const [handleOrUrl, setHandleOrUrl] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [waitlistSuccess, setWaitlistSuccess] = useState<{
    email: string;
    pageName: string;
    platform: string;
    handleOrUrl: string;
    registeredAt?: string | null;
  } | null>(null);

  useEffect(() => {
    if (user) {
      setEmail((prev) => prev || user.email);
      setName((prev) => prev || user.name);
      if (user.clipperHub.waitlisted) {
        setWaitlistSuccess({
          email: user.email,
          pageName: user.clipperHub.pageName || 'Registered Page',
          platform: user.clipperHub.platform || 'YouTube Shorts',
          handleOrUrl: user.clipperHub.handleOrUrl || '',
          registeredAt: user.clipperHub.registeredAt,
        });
      }
    }
  }, [user]);

  const handleJoinWaitlist = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError(null);
    setSubmitting(true);

    try {
      const res = await fetch('/api/clipper-hub', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: email.trim(),
          name: name.trim(),
          pageName: pageName.trim(),
          platform,
          handleOrUrl: handleOrUrl.trim(),
        }),
      });
      const data = (await res.json()) as {
        detail?: string;
        entry?: {
          email: string;
          pageName: string;
          platform: string;
          handleOrUrl: string;
          createdAt: string;
        };
      };

      if (!res.ok || !data.entry) {
        setError(data.detail || 'Unable to register for the Clipper Hub waitlist.');
        return;
      }

      setWaitlistSuccess({
        email: data.entry.email,
        pageName: data.entry.pageName,
        platform: data.entry.platform,
        handleOrUrl: data.entry.handleOrUrl,
        registeredAt: data.entry.createdAt,
      });
      await refreshUser();
    } catch {
      setError('Unable to reach Clipper Hub registration server.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <WorkspaceShell>
      {/* Blue Sandy Hero Banner transitioning into crisp white */}
      <section className="mx-auto w-full max-w-[1040px] px-4 sm:px-6 pt-10 pb-12 text-white">
        <p className="text-xs font-mono text-white/85 uppercase tracking-wider">
          Clipper Hub · Waitlist Only
        </p>
        <h1 className="mt-3 font-display text-3xl sm:text-5xl font-medium tracking-[-0.028em] max-w-3xl text-balance drop-shadow-[0_2px_14px_rgba(12,24,60,0.22)]">
          Short-form clipping pages waitlist is now open.
        </h1>
        <p className="mt-4 max-w-2xl text-sm sm:text-base text-white/90 leading-relaxed">
          Dedicated community cohort for independent clipping channels across YouTube Shorts, Instagram Reels, and TikTok. Register once to join the upcoming intake queue.
        </p>
      </section>

      {/* Main White Body */}
      <main className="flex-1 mx-auto w-full max-w-[1040px] px-4 sm:px-6 pb-20 space-y-10">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left: Waitlist Registration Card or Confirmation */}
          <section className="lg:col-span-7 rounded-[4px] border border-black/[0.08] bg-white p-6 sm:p-8 shadow-[0_16px_48px_rgba(16,32,68,0.08)]">
            {loading ? (
              <div className="py-10 flex items-center justify-center gap-2 text-sm text-[#141A12]/60">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Checking waitlist status...</span>
              </div>
            ) : waitlistSuccess ? (
              <div className="space-y-5">
                <div className="inline-flex items-center gap-2 rounded-full bg-emerald-50 border border-emerald-200 px-3.5 py-1.5 text-xs font-medium text-emerald-800">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Waitlist Confirmed</span>
                </div>

                <div>
                  <h2 className="font-display text-2xl font-semibold text-[#141A12]">
                    You&apos;re on the Clipper Hub waitlist
                  </h2>
                  <p className="mt-2 text-sm text-[#141A12]/72 leading-relaxed">
                    Your page details are saved in our waitlist directory. Waitlist registration does not issue starter tokens automatically; invited creators will be notified when cohort access opens.
                  </p>
                </div>

                <dl className="rounded-2xl border border-black/[0.08] bg-[#F7F9FC] p-4 space-y-2.5 text-xs sm:text-sm">
                  <div className="flex items-center justify-between gap-4">
                    <dt className="text-[#141A12]/60">Email</dt>
                    <dd className="font-medium text-[#141A12]">{waitlistSuccess.email}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-4">
                    <dt className="text-[#141A12]/60">Clipping Page</dt>
                    <dd className="font-medium text-[#141A12]">{waitlistSuccess.pageName}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-4">
                    <dt className="text-[#141A12]/60">Platform</dt>
                    <dd className="font-medium text-[#141A12]">{waitlistSuccess.platform}</dd>
                  </div>
                  {waitlistSuccess.handleOrUrl && (
                    <div className="flex items-center justify-between gap-4">
                      <dt className="text-[#141A12]/60">Handle / URL</dt>
                      <dd className="font-mono text-xs text-[#141A12] truncate">
                        {waitlistSuccess.handleOrUrl}
                      </dd>
                    </div>
                  )}
                </dl>

                <div className="pt-2 flex flex-wrap items-center gap-3">
                  <Link href="/dashboard" className="btn-clipthat-black text-sm">
                    Open Dashboard
                  </Link>
                  <Link href="/referral" className="btn-clipthat-secondary text-sm">
                    Refer a Friend Instead
                  </Link>
                </div>
              </div>
            ) : (
              <form onSubmit={handleJoinWaitlist} className="space-y-4">
                <div>
                  <h2 className="font-display text-2xl font-semibold text-[#141A12]">
                    Join Clipper Hub Waitlist
                  </h2>
                  <p className="mt-1.5 text-sm text-[#141A12]/70 leading-relaxed">
                    Reserve a spot for your clipping channel. Duplicate registrations for the same email address are blocked automatically.
                  </p>
                </div>

                {!supabaseConfigured && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
                    Supabase database connection is not configured yet in this environment. Submitting will return an explicit server status.
                  </div>
                )}

                {error && (
                  <div
                    role="alert"
                    className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700 flex items-center gap-2"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{error}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                  <div>
                    <label
                      htmlFor="ch-email"
                      className="block text-xs font-medium text-[#141A12]/80 mb-1.5"
                    >
                      Email Address
                    </label>
                    <input
                      id="ch-email"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@example.com"
                      className="w-full min-h-[44px] rounded-xl border border-black/15 bg-[#F8FAFC] focus:bg-white px-3.5 py-2 text-sm text-[#141A12] focus:outline-none focus:border-[#2B74E4]"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="ch-name"
                      className="block text-xs font-medium text-[#141A12]/80 mb-1.5"
                    >
                      Your Name
                    </label>
                    <input
                      id="ch-name"
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Optional"
                      className="w-full min-h-[44px] rounded-xl border border-black/15 bg-[#F8FAFC] focus:bg-white px-3.5 py-2 text-sm text-[#141A12] focus:outline-none focus:border-[#2B74E4]"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="ch-page-name"
                    className="block text-xs font-medium text-[#141A12]/80 mb-1.5"
                  >
                    Clipping Page Name
                  </label>
                  <input
                    id="ch-page-name"
                    type="text"
                    required
                    value={pageName}
                    onChange={(e) => setPageName(e.target.value)}
                    placeholder="e.g. Daily Podcast Cuts"
                    className="w-full min-h-[44px] rounded-xl border border-black/15 bg-[#F8FAFC] focus:bg-white px-3.5 py-2 text-sm text-[#141A12] focus:outline-none focus:border-[#2B74E4]"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="ch-platform"
                      className="block text-xs font-medium text-[#141A12]/80 mb-1.5"
                    >
                      Primary Platform
                    </label>
                    <select
                      id="ch-platform"
                      value={platform}
                      onChange={(e) => setPlatform(e.target.value)}
                      className="w-full min-h-[44px] rounded-xl border border-black/15 bg-white px-3.5 py-2 text-sm text-[#141A12] focus:outline-none focus:border-[#2B74E4]"
                    >
                      <option value="YouTube Shorts">YouTube Shorts</option>
                      <option value="Instagram Reels">Instagram Reels</option>
                      <option value="TikTok">TikTok</option>
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="ch-handle"
                      className="block text-xs font-medium text-[#141A12]/80 mb-1.5"
                    >
                      Channel Handle or Public URL
                    </label>
                    <input
                      id="ch-handle"
                      type="text"
                      required
                      value={handleOrUrl}
                      onChange={(e) => setHandleOrUrl(e.target.value)}
                      placeholder="@dailypodcastcuts"
                      className="w-full min-h-[44px] rounded-xl border border-black/15 bg-[#F8FAFC] focus:bg-white px-3.5 py-2 text-sm text-[#141A12] focus:outline-none focus:border-[#2B74E4]"
                    />
                  </div>
                </div>

                <div className="pt-2">
                  <button
                    type="submit"
                    disabled={submitting}
                    className="btn-clipthat-black w-full sm:w-auto text-sm sm:text-base"
                  >
                    {submitting ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <>
                        <Clock className="w-4 h-4" aria-hidden="true" />
                        <span>Join Waitlist</span>
                      </>
                    )}
                  </button>
                </div>
              </form>
            )}
          </section>

          {/* Right: Connected Numbered Steps explaining Waitlist Intake */}
          <aside className="lg:col-span-5 rounded-[4px] border border-black/[0.08] bg-white p-6 sm:p-7 shadow-[0_14px_40px_rgba(16,32,68,0.06)] space-y-6">
            <div className="flex items-center gap-2 text-xs font-medium text-[#2B74E4]">
              <ShieldCheck className="w-4 h-4" />
              <span>How Clipper Hub Waitlist Works</span>
            </div>

            <ConnectedNumberedSteps
              solidBlackSteps
              solidBlackLine
              steps={[
                {
                  number: 1,
                  title: 'Submit your clipping channel',
                  description:
                    'Add your email, channel name, platform, and handle or public profile link.',
                  active: true,
                },
                {
                  number: 2,
                  title: 'Recorded for upcoming review',
                  description:
                    'Registrations appear directly in our admin Waitlisted People review queue.',
                },
                {
                  number: 3,
                  title: 'Separate from Referrals',
                  description:
                    'Clipper Hub waitlist access does not grant free tokens automatically. Use the Referral page for friend invites.',
                },
              ]}
            />
          </aside>
        </div>
      </main>
    </WorkspaceShell>
  );
}
