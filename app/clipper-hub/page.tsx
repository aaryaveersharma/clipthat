'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Copy,
  Gift,
  Link2,
  Loader2,
  ShieldAlert,
} from 'lucide-react';
import {
  CLIPPER_HUB_INITIAL_CREDITS,
  CLIPPER_HUB_MAX_CREDITS,
} from '@/src/shared/clipthat-config';
import { useAuth } from '@/src/components/AuthProvider';
import { WorkspaceHeader } from '@/src/components/WorkspaceHeader';
import type { ClipperHubRecord } from '@/src/shared/types';

export default function ClipperHubPage() {
  const { user, loading, refreshUser } = useAuth();
  const [hub, setHub] = useState<ClipperHubRecord | null>(null);
  const [fetchingHub, setFetchingHub] = useState(true);

  const [pageName, setPageName] = useState('');
  const [platform, setPlatform] = useState('YouTube Shorts');
  const [handleOrUrl, setHandleOrUrl] = useState('');
  const [regError, setRegError] = useState<string | null>(null);
  const [registering, setRegistering] = useState(false);

  const [postUrl, setPostUrl] = useState('');
  const [postPlatform, setPostPlatform] = useState('YouTube Shorts');
  const [postNote, setPostNote] = useState('');
  const [hasPromoEnding, setHasPromoEnding] = useState(false);
  const [submittingPost, setSubmittingPost] = useState(false);
  const [postFeedback, setPostFeedback] = useState<string | null>(null);
  const [copiedToken, setCopiedToken] = useState(false);

  useEffect(() => {
    if (!loading && !user) {
      setFetchingHub(false);
      return;
    }
    if (!user) return;

    fetch('/api/clipper-hub', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { hub?: ClipperHubRecord | null } | null) => {
        setHub(data?.hub || null);
      })
      .catch(() => {})
      .finally(() => setFetchingHub(false));
  }, [loading, user]);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (registering) return;
    setRegError(null);
    setRegistering(true);
    try {
      const res = await fetch('/api/clipper-hub', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'register',
          pageName,
          platform,
          handleOrUrl,
        }),
      });
      const data = (await res.json()) as { hub?: ClipperHubRecord; detail?: string };
      if (!res.ok || !data.hub) {
        setRegError(data.detail || 'Could not register clipping page.');
        return;
      }
      setHub(data.hub);
      await refreshUser();
    } catch {
      setRegError('Unable to register clipping page right now.');
    } finally {
      setRegistering(false);
    }
  };

  const handleSubmitPost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingPost) return;
    setPostFeedback(null);
    setSubmittingPost(true);
    try {
      const res = await fetch('/api/clipper-hub', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'submit_post',
          postUrl,
          platform: postPlatform,
          note: postNote,
          hasPromoEndingDeclared: hasPromoEnding,
        }),
      });
      const data = (await res.json()) as { hub?: ClipperHubRecord; detail?: string };
      if (!res.ok || !data.hub) {
        setPostFeedback(data.detail || 'Could not submit public post.');
        return;
      }
      setHub(data.hub);
      setPostUrl('');
      setPostNote('');
      setHasPromoEnding(false);
      setPostFeedback(
        'Public post recorded as Pending Manual Verification. Automated platform checks are not yet active.'
      );
    } catch {
      setPostFeedback('Network error submitting post.');
    } finally {
      setSubmittingPost(false);
    }
  };

  const handleCopyToken = async () => {
    if (!hub?.hubToken) return;
    try {
      await navigator.clipboard.writeText(hub.hubToken);
      setCopiedToken(true);
      setTimeout(() => setCopiedToken(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <div className="sandy-blue-white-canvas relative min-h-screen text-[#141A12] overflow-x-clip">
      <div
        aria-hidden="true"
        className="grain-texture pointer-events-none absolute inset-x-0 top-0 h-[540px] opacity-28"
      />

      <div className="relative z-10 min-h-screen flex flex-col">
        <WorkspaceHeader tone="blue" />

        {/* Blue Sandy Hero Banner transitioning into white */}
        <section className="mx-auto w-full max-w-[1040px] px-4 sm:px-6 pt-12 pb-16 text-white">
          <p className="text-xs font-mono text-white/85">Clipper Hub · Independent Clipping Program</p>
          <h1 className="mt-3 font-display text-3xl sm:text-5xl font-medium tracking-[-0.028em] max-w-3xl text-balance drop-shadow-[0_2px_14px_rgba(12,24,60,0.22)]">
            Publish vertical Shorts. Earn up to 50 promotional credits.
          </h1>
          <p className="mt-4 max-w-2xl text-sm sm:text-base text-white/90 leading-relaxed">
            Built for independent clipping pages across YouTube Shorts, Instagram Reels, and TikTok. Register your page to unlock a starter {CLIPPER_HUB_INITIAL_CREDITS} credit and submit verified ClipThat posts for additional promotional credits.
          </p>
        </section>

        {/* Crisp White Main Body */}
        <section className="flex-1 mx-auto w-full max-w-[1040px] px-4 sm:px-6 pb-20 space-y-10">
          {/* Program Rules Grid */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            <div className="rounded-2xl border border-black/[0.08] bg-white p-6 shadow-[0_12px_36px_rgba(16,32,68,0.06)]">
              <Gift className="w-5 h-5 text-[#2B74E4] mb-3" />
              <h2 className="font-display text-lg font-medium text-[#141A12]">
                {CLIPPER_HUB_INITIAL_CREDITS} Starter Credit → {CLIPPER_HUB_MAX_CREDITS} Max
              </h2>
              <p className="mt-2 text-sm text-[#141A12]/72 leading-relaxed">
                New registered clipping pages start with {CLIPPER_HUB_INITIAL_CREDITS} promotional credit. Verified public posts gradually unlock up to {CLIPPER_HUB_MAX_CREDITS} credits per page.
              </p>
            </div>

            <div className="rounded-2xl border border-black/[0.08] bg-white p-6 shadow-[0_12px_36px_rgba(16,32,68,0.06)]">
              <CheckCircle2 className="w-5 h-5 text-[#2B74E4] mb-3" />
              <h2 className="font-display text-lg font-medium text-[#141A12]">
                Promotional Ending Required
              </h2>
              <p className="mt-2 text-sm text-[#141A12]/72 leading-relaxed">
                Every published Short must retain the ClipThat promotional outro/ending cleanly and remain publicly accessible for post review.
              </p>
            </div>

            <div className="rounded-2xl border border-black/[0.08] bg-white p-6 shadow-[0_12px_36px_rgba(16,32,68,0.06)]">
              <ShieldAlert className="w-5 h-5 text-[#2B74E4] mb-3" />
              <h2 className="font-display text-lg font-medium text-[#141A12]">
                Retention &amp; Eligibility Policy
              </h2>
              <p className="mt-2 text-sm text-[#141A12]/72 leading-relaxed">
                If a verified post is deleted or switched to private after receiving promotional credits, Clipper Hub membership and remaining promo benefits may be revoked.
              </p>
            </div>
          </div>

          {!loading && !user ? (
            <div className="rounded-2xl border border-black/10 bg-white p-8 text-center shadow-[0_12px_36px_rgba(16,32,68,0.06)]">
              <h2 className="font-display text-2xl font-medium text-[#141A12]">
                Sign in to register your clipping page
              </h2>
              <p className="mt-2 text-sm text-[#141A12]/70">
                Create a ClipThat account or log in to receive your unique Clipper Hub ID.
              </p>
              <Link
                href="/auth?next=/clipper-hub"
                className="mt-5 inline-flex items-center justify-center rounded-xl bg-[#141A12] text-white px-6 py-3 text-sm font-semibold hover:bg-[#2a3326] transition-colors"
              >
                Sign in for Clipper Hub
              </Link>
            </div>
          ) : fetchingHub ? (
            <div className="rounded-2xl border border-black/10 bg-white p-8 text-center text-sm text-neutral-500">
              Loading your Clipper Hub profile...
            </div>
          ) : !hub ? (
            /* Step 1: Register Clipping Page */
            <form
              onSubmit={handleRegister}
              className="rounded-2xl border border-black/10 bg-white p-6 sm:p-8 shadow-[0_16px_48px_rgba(16,32,68,0.08)] max-w-2xl"
            >
              <h2 className="font-display text-2xl font-medium text-[#141A12]">
                Register Your Clipping Page
              </h2>
              <p className="mt-1.5 text-sm text-[#141A12]/70">
                Receive your unique Clipper Hub token and {CLIPPER_HUB_INITIAL_CREDITS} starter promotional credit immediately upon registration.
              </p>

              {regError && (
                <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{regError}</span>
                </div>
              )}

              <div className="mt-6 space-y-4">
                <div>
                  <label htmlFor="ch-page-name" className="block text-xs font-medium text-[#141A12]/80 mb-1.5">
                    Clipping Page Name
                  </label>
                  <input
                    id="ch-page-name"
                    type="text"
                    required
                    value={pageName}
                    onChange={(e) => setPageName(e.target.value)}
                    placeholder="e.g. Daily Podcast Cuts"
                    className="w-full min-h-[44px] rounded-xl border border-black/15 px-3.5 py-2 text-sm text-[#141A12] focus:outline-none focus:border-[#2B74E4]"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="ch-platform" className="block text-xs font-medium text-[#141A12]/80 mb-1.5">
                      Primary Platform
                    </label>
                    <select
                      id="ch-platform"
                      value={platform}
                      onChange={(e) => setPlatform(e.target.value)}
                      className="w-full min-h-[44px] rounded-xl border border-black/15 px-3.5 py-2 text-sm text-[#141A12] bg-white focus:outline-none focus:border-[#2B74E4]"
                    >
                      <option value="YouTube Shorts">YouTube Shorts</option>
                      <option value="Instagram Reels">Instagram Reels</option>
                      <option value="TikTok">TikTok</option>
                    </select>
                  </div>

                  <div>
                    <label htmlFor="ch-handle" className="block text-xs font-medium text-[#141A12]/80 mb-1.5">
                      Channel Handle or Public URL
                    </label>
                    <input
                      id="ch-handle"
                      type="text"
                      required
                      value={handleOrUrl}
                      onChange={(e) => setHandleOrUrl(e.target.value)}
                      placeholder="@dailypodcastcuts"
                      className="w-full min-h-[44px] rounded-xl border border-black/15 px-3.5 py-2 text-sm text-[#141A12] focus:outline-none focus:border-[#2B74E4]"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={registering}
                  className="mt-2 min-h-[44px] rounded-xl bg-[#2B74E4] text-white hover:bg-[#1e5fc4] px-6 py-2.5 text-sm font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer"
                >
                  {registering ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <span>Register Page &amp; Claim {CLIPPER_HUB_INITIAL_CREDITS} Starter Credit</span>
                  )}
                </button>
              </div>
            </form>
          ) : (
            /* Step 2: Registered Clipper Hub Member Portal */
            <div className="space-y-8">
              <div className="rounded-2xl border border-black/10 bg-white p-6 sm:p-8 shadow-[0_16px_48px_rgba(16,32,68,0.08)]">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-black/[0.07]">
                  <div>
                    <p className="text-xs text-[#141A12]/60">Registered Clipping Page</p>
                    <h2 className="mt-1 font-display text-2xl font-medium text-[#141A12]">
                      {hub.pageName}
                    </h2>
                    <p className="mt-0.5 text-sm text-[#141A12]/70">
                      {hub.platform} · {hub.handleOrUrl}
                    </p>
                  </div>

                  <div className="flex items-center gap-3">
                    <div className="rounded-xl border border-[#2B74E4]/25 bg-[#2B74E4]/[0.06] px-4 py-2.5">
                      <p className="text-[11px] text-[#141A12]/65">Unique Clipper Hub ID</p>
                      <div className="mt-0.5 flex items-center gap-2">
                        <span className="font-mono text-sm font-semibold text-[#141A12]">
                          {hub.hubToken}
                        </span>
                        <button
                          type="button"
                          onClick={handleCopyToken}
                          aria-label="Copy Clipper Hub ID"
                          className="text-[#2B74E4] hover:opacity-75 cursor-pointer"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      {copiedToken && (
                        <p className="text-[10px] text-[#2B74E4] font-medium">Copied</p>
                      )}
                    </div>

                    <div className="rounded-xl border border-black/10 bg-neutral-50 px-4 py-2.5 text-right">
                      <p className="text-[11px] text-[#141A12]/65">Promo Credits Earned</p>
                      <p className="mt-0.5 font-mono text-lg font-semibold text-[#141A12] tabular-nums">
                        {hub.totalPromoAwarded} / {CLIPPER_HUB_MAX_CREDITS}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Submit Public Post URL */}
                <form onSubmit={handleSubmitPost} className="mt-6 space-y-4">
                  <div>
                    <h3 className="font-display text-lg font-medium text-[#141A12]">
                      Submit Published Clip for Promotional Credits
                    </h3>
                    <p className="mt-1 text-xs text-[#141A12]/68">
                      Post verification against social platforms currently queues for review (automated social API verification is not connected yet).
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                    <div className="sm:col-span-8">
                      <label htmlFor="post-url" className="sr-only">
                        Public Post URL
                      </label>
                      <input
                        id="post-url"
                        type="url"
                        required
                        value={postUrl}
                        onChange={(e) => setPostUrl(e.target.value)}
                        placeholder="https://youtube.com/shorts/..."
                        className="w-full min-h-[44px] rounded-xl border border-black/15 px-3.5 py-2 text-sm text-[#141A12] focus:outline-none focus:border-[#2B74E4]"
                      />
                    </div>
                    <div className="sm:col-span-4">
                      <select
                        value={postPlatform}
                        onChange={(e) => setPostPlatform(e.target.value)}
                        className="w-full min-h-[44px] rounded-xl border border-black/15 px-3.5 py-2 text-sm text-[#141A12] bg-white focus:outline-none focus:border-[#2B74E4]"
                      >
                        <option value="YouTube Shorts">YouTube Shorts</option>
                        <option value="Instagram Reels">Instagram Reels</option>
                        <option value="TikTok">TikTok</option>
                      </select>
                    </div>
                  </div>

                  <label className="flex items-start gap-2.5 text-xs text-[#141A12]/80 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={hasPromoEnding}
                      onChange={(e) => setHasPromoEnding(e.target.checked)}
                      className="mt-0.5 h-4 w-4 accent-[#2B74E4] cursor-pointer"
                    />
                    <span>
                      I confirm this public post contains the required ClipThat promotional ending and will remain public.
                    </span>
                  </label>

                  {postFeedback && (
                    <div className="rounded-xl border border-[#2B74E4]/25 bg-[#2B74E4]/10 px-4 py-3 text-xs text-[#141A12]">
                      {postFeedback}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submittingPost}
                    className="min-h-[44px] rounded-xl bg-[#141A12] text-white hover:bg-[#2a3326] px-5 py-2.5 text-xs font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer"
                  >
                    {submittingPost ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <>
                        <Link2 className="w-3.5 h-3.5" />
                        <span>Submit Public Post URL</span>
                      </>
                    )}
                  </button>
                </form>

                {/* Submissions Table */}
                {hub.submissions.length > 0 && (
                  <div className="mt-8 pt-6 border-t border-black/[0.07]">
                    <h4 className="text-xs font-medium text-[#141A12]/70 mb-3">
                      Submitted Public Posts
                    </h4>
                    <div className="divide-y divide-black/[0.06] rounded-xl border border-black/10">
                      {hub.submissions.map((sub) => (
                        <div
                          key={sub.id}
                          className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="font-mono text-[#141A12] truncate">{sub.postUrl}</p>
                            <p className="text-[#141A12]/60 mt-0.5">
                              {sub.platform} · {new Date(sub.submittedAt).toLocaleString()}
                            </p>
                          </div>
                          <span className="inline-flex items-center gap-1.5 text-amber-700 font-medium whitespace-nowrap">
                            <Clock className="w-3.5 h-3.5" />
                            <span>Pending Verification</span>
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
