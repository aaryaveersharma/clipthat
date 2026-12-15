'use client';

import React, { Suspense, useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, CheckCircle2, Eye, EyeOff, Loader2, Lock, Mail, RotateCw } from 'lucide-react';
import { SixDigitOtpInput } from '@/src/components/SixDigitOtpInput';
import { EditableLogo } from '@/src/components/EditableLogo';

type ResetStep = 'email' | 'otp' | 'new-password' | 'done';

function ResetPasswordContent() {
  const router = useRouter();

  const [step, setStep] = useState<ResetStep>('email');
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [recoveryToken, setRecoveryToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setInterval(() => {
      setCooldown((c) => (c > 0 ? c - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  // Step 1: Submit Email to request OTP
  const handleRequestOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError('');
    setSuccessMsg('');

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setError('Please enter a valid email address.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/otp/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail, purpose: 'recovery' }),
      });
      const data = await res.json();

      if (!res.ok) {
        // Must show exact error for unknown accounts: "This account is not associated with ClipThat."
        setError(data.error || 'Failed to send recovery code.');
        return;
      }

      setCooldown(data.cooldownSeconds || 45);
      setStep('otp');
      setSuccessMsg('A 6-digit verification code has been sent to your email.');
    } catch {
      setError('Unable to reach authentication server.');
    } finally {
      setSubmitting(false);
    }
  };

  // Step 2: Verify 6-digit OTP
  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError('');
    setSuccessMsg('');

    const cleanOtp = otp.trim();
    if (cleanOtp.length !== 6) {
      setError('Please enter the full 6-digit code.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/otp/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim().toLowerCase(), otp: cleanOtp, purpose: 'recovery' }),
      });
      const data = await res.json();

      if (!res.ok || !data.verified) {
        setError(data.error || 'Invalid verification code. Please try again.');
        return;
      }

      setRecoveryToken(data.recoveryToken || '');
      setStep('new-password');
      setSuccessMsg('Code verified. You can now set your new password.');
    } catch {
      setError('Unable to verify verification code.');
    } finally {
      setSubmitting(false);
    }
  };

  // Step 2: Resend OTP
  const handleResendOtp = async () => {
    if (submitting || cooldown > 0) return;
    setError('');
    setSuccessMsg('');
    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/otp/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim().toLowerCase(), purpose: 'recovery' }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Failed to resend code.');
        return;
      }
      setCooldown(data.cooldownSeconds || 45);
      setSuccessMsg('A fresh verification code was sent to your email.');
    } catch {
      setError('Failed to resend verification code.');
    } finally {
      setSubmitting(false);
    }
  };

  // Step 3: Set New Password
  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError('');
    setSuccessMsg('');

    if (newPassword.length < 6) {
      setError('Password must be at least 6 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match. Please verify both fields.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/otp/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: email.trim().toLowerCase(),
          recoveryToken,
          newPassword,
        }),
      });
      const data = await res.json();

      if (!res.ok) {
        setError(data.error || 'Unable to update password.');
        return;
      }

      setStep('done');
      setSuccessMsg(data.message || 'Password updated successfully! Redirecting to sign in...');
      setTimeout(() => router.push('/auth'), 2000);
    } catch {
      setError('Failed to save new password.');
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
            <EditableLogo
              placement="reset-password-logo"
              defaultSrc="/assets/clipthat-logo.png"
              alt="ClipThat"
              width={2172}
              height={724}
              className="h-8 sm:h-9 w-auto object-contain block"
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
            {step === 'email' && 'Forgot Password'}
            {step === 'otp' && 'Verify Your Email'}
            {step === 'new-password' && 'Set New Password'}
            {step === 'done' && 'Password Updated'}
          </h1>

          <p className="mt-1.5 text-sm text-[#141A12]/68 leading-relaxed">
            {step === 'email' && "Enter your ClipThat email address to receive a 6-digit recovery code."}
            {step === 'otp' && `Enter the six-digit verification code sent to ${email}.`}
            {step === 'new-password' && 'Enter your new password below.'}
            {step === 'done' && 'Your password has been reset. You can now log in.'}
          </p>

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

          {/* STEP 1: EMAIL */}
          {step === 'email' && (
            <form onSubmit={handleRequestOtp} className="mt-6 space-y-4">
              <div className="relative flex items-center">
                <Mail className="w-4 h-4 text-[#141A12]/45 absolute left-3.5 pointer-events-none" />
                <input
                  type="email"
                  required
                  autoFocus
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="example@email.com"
                  className="w-full min-h-[46px] rounded-xl bg-[#F3F6FA] border border-transparent focus:border-[#0D62EB] focus:bg-white pl-10 pr-3.5 py-2 text-sm text-[#141A12] placeholder:text-[#141A12]/42 focus:outline-none transition-colors"
                />
              </div>

              <button
                type="submit"
                disabled={submitting || !email.trim()}
                className="btn-clipthat-blue w-full text-sm sm:text-[15px]"
              >
                {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <span>Send Recovery Code</span>}
              </button>
            </form>
          )}

          {/* STEP 2: 6-DIGIT OTP */}
          {step === 'otp' && (
            <form onSubmit={handleVerifyOtp} className="mt-6 space-y-5">
              <div className="py-2">
                <SixDigitOtpInput
                  value={otp}
                  onChange={setOtp}
                  disabled={submitting}
                  hasError={!!error}
                  autoFocus
                />
              </div>

              <div className="flex items-center justify-between text-xs text-[#141A12]/70 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setStep('email');
                    setOtp('');
                    setError('');
                  }}
                  className="hover:underline text-[#141A12]/70 hover:text-[#141A12] cursor-pointer"
                >
                  Change email
                </button>

                <button
                  type="button"
                  onClick={handleResendOtp}
                  disabled={cooldown > 0 || submitting}
                  className={`inline-flex items-center gap-1 font-medium ${
                    cooldown > 0
                      ? 'text-[#141A12]/40 cursor-not-allowed'
                      : 'text-[#0D62EB] hover:underline cursor-pointer'
                  }`}
                >
                  <RotateCw className={`w-3.5 h-3.5 ${submitting ? 'animate-spin' : ''}`} />
                  <span>{cooldown > 0 ? `Resend code in ${cooldown}s` : 'Resend Code'}</span>
                </button>
              </div>

              <button
                type="submit"
                disabled={submitting || otp.trim().length !== 6}
                className="btn-clipthat-blue w-full text-sm sm:text-[15px] disabled:opacity-60"
              >
                {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <span>Verify Code</span>}
              </button>
            </form>
          )}

          {/* STEP 3: NEW PASSWORD */}
          {step === 'new-password' && (
            <form onSubmit={handleUpdatePassword} className="mt-6 space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#141A12]/75 mb-1">
                  New Password
                </label>
                <div className="relative flex items-center">
                  <Lock className="w-4 h-4 text-[#141A12]/45 absolute left-3.5 pointer-events-none" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoFocus
                    minLength={6}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="At least 6 characters"
                    className="w-full min-h-[46px] rounded-xl bg-[#F3F6FA] border border-transparent focus:border-[#0D62EB] focus:bg-white pl-10 pr-10 py-2 text-sm text-[#141A12] placeholder:text-[#141A12]/42 focus:outline-none transition-colors"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-3 text-[#141A12]/45 hover:text-[#141A12] p-1 cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#141A12]/75 mb-1">
                  Confirm New Password
                </label>
                <div className="relative flex items-center">
                  <Lock className="w-4 h-4 text-[#141A12]/45 absolute left-3.5 pointer-events-none" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter new password"
                    className="w-full min-h-[46px] rounded-xl bg-[#F3F6FA] border border-transparent focus:border-[#0D62EB] focus:bg-white pl-10 pr-10 py-2 text-sm text-[#141A12] placeholder:text-[#141A12]/42 focus:outline-none transition-colors"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting || !newPassword || newPassword !== confirmPassword}
                className="btn-clipthat-blue w-full text-sm sm:text-[15px] disabled:opacity-60"
              >
                {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <span>Save New Password</span>}
              </button>
            </form>
          )}

          {/* STEP 4: DONE */}
          {step === 'done' && (
            <div className="mt-6 space-y-4 text-center">
              <Link href="/auth" className="btn-clipthat-blue w-full inline-block py-2.5 text-center text-sm font-semibold">
                Proceed to Sign In
              </Link>
            </div>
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
