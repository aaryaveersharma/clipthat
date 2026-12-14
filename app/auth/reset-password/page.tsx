'use client';

import React, { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeft, CheckCircle2, Loader2, Lock, Mail } from 'lucide-react';
import { useAuth } from '@/src/components/AuthProvider';

function ResetPasswordContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { supabaseConfigured, refreshUser } = useAuth();

  const isRecovery = searchParams.get('mode') === 'recovery';

  const [email, setEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const handleRequestEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError('');
    setSuccessMsg('');
    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'request_email', email: email.trim() }),
      });
      const data = (await res.json()) as { detail?: string; message?: string };
      if (!res.ok) {
        setError(data.detail || 'Unable to send password reset email.');
        return;
      }
      setSuccessMsg(
        data.message ||
          'If an account exists for that email address, a password reset link has been sent.'
      );
    } catch {
      setError('Unable to connect to ClipThat authentication server.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError('');
    setSuccessMsg('');
    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'update_password', newPassword }),
      });
      const data = (await res.json()) as { detail?: string; message?: string };
      if (!res.ok) {
        setError(data.detail || 'Unable to update password.');
        return;
      }
      await refreshUser();
      setSuccessMsg(data.message || 'Password updated successfully.');
      setTimeout(() => router.push('/dashboard'), 1200);
    } catch {
      setError('Unable to update password right now.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="sandy-blue-white-canvas relative min-h-screen text-[#141A12] flex flex-col justify-between px-4 sm:px-6 py-7 overflow-x-clip">
      <div
        aria-hidden="true"
        className="grain-texture pointer-events-none fixed inset-x-0 top-0 h-[560px] opacity-28 z-0"
      />

      <div className="relative z-10 mx-auto w-full max-w-[1120px]">
        <Link
          href="/auth"
          className="inline-flex items-center gap-2 rounded-full bg-white/85 hover:bg-white px-4 py-2 text-xs font-medium text-[#141A12] shadow-sm transition-colors min-h-[40px]"
        >
          <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Back to Sign In</span>
        </Link>
      </div>

      <main className="relative z-10 mx-auto w-full flex flex-col items-center justify-center py-8">
        <div className="w-full max-w-[420px] rounded-[28px] border border-black/[0.08] bg-white p-6 sm:p-8 shadow-[0_24px_70px_rgba(16,36,78,0.14)]">
          <div className="flex items-center justify-between gap-3 mb-6">
            <img
              src="/assets/clipthat-logo.png"
              alt="ClipThat"
              width={2172}
              height={724}
              className="h-7 w-auto object-contain block"
            />
            <Link
              href="/auth"
              aria-label="Back to sign in"
              className="h-9 w-9 rounded-full bg-[#F3F6FA] hover:bg-neutral-200 flex items-center justify-center text-[#141A12] transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
          </div>

          <h1 className="font-display text-[26px] sm:text-[29px] font-semibold tracking-[-0.025em] text-[#141A12]">
            {isRecovery ? 'Set New Password' : 'Enter Your Email'}
          </h1>
          <p className="mt-1.5 text-sm text-[#141A12]/68 leading-relaxed">
            {isRecovery
              ? 'Choose a new password for your ClipThat account.'
              : "We'll send a password recovery link to your registered email address."}
          </p>

          {!supabaseConfigured && (
            <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 leading-relaxed">
              Supabase password reset is not configured on this server yet. No reset email can be sent until Supabase environment variables are active.
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 leading-relaxed"
            >
              {error}
            </div>
          )}

          {successMsg && (
            <div
              role="status"
              className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-3 text-xs text-emerald-800 flex items-start gap-2 leading-relaxed"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{successMsg}</span>
            </div>
          )}

          {isRecovery ? (
            <form onSubmit={handleUpdatePassword} className="mt-6 space-y-4">
              <div className="relative flex items-center">
                <Lock className="w-4 h-4 text-[#141A12]/45 absolute left-3.5 pointer-events-none" />
                <input
                  type="password"
                  required
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="New password (min. 6 characters)"
                  className="w-full min-h-[46px] rounded-xl bg-[#F3F6FA] border border-transparent focus:border-[#0D62EB] focus:bg-white pl-10 pr-3.5 py-2 text-sm text-[#141A12] placeholder:text-[#141A12]/42 focus:outline-none transition-colors"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="btn-clipthat-blue w-full text-sm sm:text-[15px]"
              >
                {submitting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <span>Update Password</span>
                )}
              </button>
            </form>
          ) : (
            <form onSubmit={handleRequestEmail} className="mt-6 space-y-4">
              <div className="relative flex items-center">
                <Mail className="w-4 h-4 text-[#141A12]/45 absolute left-3.5 pointer-events-none" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="example@email.com"
                  className="w-full min-h-[46px] rounded-xl bg-[#F3F6FA] border border-transparent focus:border-[#0D62EB] focus:bg-white pl-10 pr-3.5 py-2 text-sm text-[#141A12] placeholder:text-[#141A12]/42 focus:outline-none transition-colors"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="btn-clipthat-blue w-full text-sm sm:text-[15px]"
              >
                {submitting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <span>Continue</span>
                )}
              </button>
            </form>
          )}
        </div>
      </main>

      <footer className="relative z-10 mx-auto w-full max-w-[1120px] text-center text-xs text-[#141A12]/55">
        ClipThat · Account Recovery
      </footer>
    </div>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense
      fallback={
        <div className="sandy-blue-white-canvas min-h-screen flex items-center justify-center text-sm text-[#141A12]">
          Loading password reset...
        </div>
      }
    >
      <ResetPasswordContent />
    </Suspense>
  );
}
