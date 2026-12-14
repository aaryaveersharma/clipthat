'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Eye, EyeOff, KeyRound, Loader2, Lock, Mail, RotateCw, ShieldCheck, User } from 'lucide-react';
import {
  readPendingReferralCode,
  savePendingReferralCode,
  savePendingUrl,
  useAuth,
} from '@/src/components/AuthProvider';
import { SixDigitOtpInput } from '@/src/components/SixDigitOtpInput';
import { BrandLogo } from '@/src/components/BrandLogo';

export type AuthFormMode = 'login' | 'signup';

interface AuthFormCardProps {
  nextPath: string;
  preservedUrl?: string;
  initialMode?: AuthFormMode;
  referralCode?: string;
  initialError?: string;
  onSuccess?: () => void;
}

function GoogleMulticolorMark() {
  return (
    <svg className="w-[18px] h-[18px] shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.3 0 6.08-1.09 8.1-2.96l-3.88-3.05c-1.09.73-2.48 1.16-4.22 1.16-3.24 0-5.99-2.19-6.97-5.13H1.04v3.14C3.05 21.14 7.21 24 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.03 14.02A7.18 7.18 0 0 1 4.65 12c0-.7.13-1.38.38-2.02V6.84H1.04A11.98 11.98 0 0 0 0 12c0 1.93.46 3.76 1.04 5.16l3.99-3.14Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.79 0 3.4.62 4.67 1.82l3.5-3.5C18.07 1.19 15.3 0 12 0 7.21 0 3.05 2.86 1.04 6.84l3.99 3.14C6.01 6.94 8.76 4.75 12 4.75Z"
      />
    </svg>
  );
}

export function AuthFormCard({
  nextPath,
  preservedUrl = '',
  initialMode = 'login',
  referralCode = '',
  initialError = '',
  onSuccess,
}: AuthFormCardProps) {
  const router = useRouter();
  const { refreshUser, supabaseConfigured } = useAuth();

  const [mode, setMode] = useState<AuthFormMode>(initialMode);
  const [adminPinScreen, setAdminPinScreen] = useState(false);
  const [signupOtpScreen, setSignupOtpScreen] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [otp, setOtp] = useState('');
  const [adminPin, setAdminPin] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showPin, setShowPin] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(initialError);
  const [notice, setNotice] = useState('');
  const [otpCooldown, setOtpCooldown] = useState(0);

  useEffect(() => {
    setMode(initialMode);
    setAdminPinScreen(false);
    setSignupOtpScreen(false);
  }, [initialMode]);

  useEffect(() => {
    if (referralCode.trim()) {
      savePendingReferralCode(referralCode);
    }
  }, [referralCode]);

  useEffect(() => {
    if (otpCooldown <= 0) return;
    const timer = setInterval(() => {
      setOtpCooldown((c) => (c > 0 ? c - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [otpCooldown]);

  const switchMode = (nextMode: AuthFormMode) => {
    setMode(nextMode);
    setAdminPinScreen(false);
    setSignupOtpScreen(false);
    setAdminPin('');
    setOtp('');
    setPassword('');
    setShowPassword(false);
    setShowPin(false);
    setError('');
    setNotice('');
  };

  const buildDestination = (): string => {
    const cleanNext = '/dashboard';
    if (preservedUrl) {
      savePendingUrl(preservedUrl);
      const joinChar = cleanNext.includes('?') ? '&' : '?';
      return `${cleanNext}${joinChar}url=${encodeURIComponent(preservedUrl)}`;
    }
    return cleanNext;
  };

  const handleStandardSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError('');
    setNotice('');

    if (mode === 'signup' && name.trim().length < 2) {
      setError('Please enter your name (at least 2 characters).');
      return;
    }
    if (!email.trim().includes('@')) {
      setError('Please enter a valid email address.');
      return;
    }
    if (mode === 'signup' && password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    if (!password) {
      setError('Please enter your password.');
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'signup') {
        // Send OTP verification via Azure Communication Services
        const otpRes = await fetch('/api/auth/otp/send', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: name.trim(),
            email: email.trim().toLowerCase(),
            password,
            purpose: 'signup',
          }),
        });
        const otpData = await otpRes.json();
        if (!otpRes.ok) {
          setError(otpData.error || 'Failed to send verification email.');
          return;
        }

        setSignupOtpScreen(true);
        setOtpCooldown(otpData.cooldownSeconds || 45);
        setNotice('A 6-digit verification code has been sent to your email.');
        return;
      }

      // Login mode
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: email.trim(),
          password,
          rememberMe,
        }),
      });
      const data = (await res.json()) as {
        detail?: string;
        requiresEmailVerification?: boolean;
        adminStepRequired?: boolean;
      };

      if (!res.ok) {
        setError(data.detail || 'Authentication failed. Please check your details.');
        return;
      }

      if (data.adminStepRequired) {
        setPassword('');
        setShowPassword(false);
        setAdminPin('');
        setAdminPinScreen(true);
        return;
      }

      const authenticatedUser = await refreshUser();
      if (!authenticatedUser) {
        setError('Sign-in could not be confirmed. Please try again.');
        return;
      }
      const dest = buildDestination();
      if (onSuccess) onSuccess();
      router.push(dest);
    } catch {
      setError('Unable to reach ClipThat authentication server.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifySignupOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError('');
    setNotice('');

    const cleanOtp = otp.trim();
    if (cleanOtp.length !== 6) {
      setError('Please enter the full 6-digit verification code.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/otp/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: email.trim().toLowerCase(),
          otp: cleanOtp,
          purpose: 'signup',
          password,
          name: name.trim(),
        }),
      });
      const data = await res.json();

      if (!res.ok || !data.verified) {
        setError(data.error || 'Verification failed. Please check your code.');
        return;
      }

      // Log in now that user is verified and created in Supabase
      const loginRes = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: email.trim().toLowerCase(),
          password,
          rememberMe: true,
        }),
      });

      if (!loginRes.ok) {
        setNotice('Account verified! Please sign in with your credentials.');
        setSignupOtpScreen(false);
        setMode('login');
        return;
      }

      const authenticatedUser = await refreshUser();
      if (!authenticatedUser) {
        setError('Your account was verified, but sign-in could not be confirmed. Please sign in again.');
        setSignupOtpScreen(false);
        setMode('login');
        return;
      }
      const dest = buildDestination();
      if (onSuccess) onSuccess();
      router.push(dest);
    } catch {
      setError('Unable to complete email verification.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendSignupOtp = async () => {
    if (submitting || otpCooldown > 0) return;
    setError('');
    setNotice('');
    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/otp/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          email: email.trim().toLowerCase(),
          password,
          purpose: 'signup',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Failed to resend code.');
        return;
      }
      setOtpCooldown(data.cooldownSeconds || 45);
      setNotice('A fresh verification code was sent to your email.');
    } catch {
      setError('Failed to resend code.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAdminStepTwoSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError('');
    setNotice('');

    const cleanPin = adminPin.replace(/\D/g, '').slice(0, 4);
    if (cleanPin.length !== 4) {
      setError('Please enter your 4-digit security PIN.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/admin/step2', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: cleanPin }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        code?: string;
        detail?: string;
        redirectTo?: string;
      };

      if (!res.ok || !data.ok) {
        if (data.code === 'STEP1_REQUIRED' || data.code === 'LOCKED_OUT') {
          setAdminPinScreen(false);
          setAdminPin('');
        }
        setError(data.detail || 'Incorrect security PIN. Please try again.');
        return;
      }

      await refreshUser();
      if (onSuccess) onSuccess();
      router.push(data.redirectTo || '/admin');
      router.refresh();
    } catch {
      setError('Unable to reach administrator PIN verification server.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleContinue = () => {
    const dest = buildDestination();
    const activeRef = (referralCode || readPendingReferralCode()).trim().toUpperCase();
    const params = new URLSearchParams({ next: dest });
    if (activeRef) params.set('ref', activeRef);
    window.location.href = `/api/auth/google?${params.toString()}`;
  };

  return (
    <div data-auth-form className="w-full max-w-[400px] h-full max-h-[650px] flex flex-col justify-between text-[#141A12]">
      {/* FIXED TOP SECTION — Logo, Heading, Description */}
      <div className="shrink-0 pt-1">
        <div className="flex items-center justify-between gap-3">
          <BrandLogo
            placement="auth"
            src="/assets/clipthat-logo.png"
            alt="ClipThat"
            className="h-8 sm:h-9 w-auto object-contain block"
          />
          {(adminPinScreen || signupOtpScreen) && (
            <button
              type="button"
              onClick={() => {
                if (adminPinScreen) {
                  setAdminPinScreen(false);
                  setAdminPin('');
                }
                if (signupOtpScreen) {
                  setSignupOtpScreen(false);
                  setOtp('');
                }
                setError('');
                setNotice('');
              }}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#141A12]/70 hover:text-[#141A12] transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Back</span>
            </button>
          )}
        </div>

        <h1 className="mt-3.5 sm:mt-4 font-display text-[26px] sm:text-[30px] font-semibold tracking-[-0.028em] text-[#141A12] leading-tight">
          {adminPinScreen
            ? 'Admin Verification'
            : signupOtpScreen
              ? 'Verify Your Email'
              : mode === 'signup'
                ? 'Create Account'
                : 'Welcome Back'}
        </h1>
        <p className="mt-1 text-[13px] sm:text-sm text-[#141A12]/72 leading-snug min-h-[2.35rem]">
          {adminPinScreen
            ? 'Enter your security PIN to continue.'
            : signupOtpScreen
              ? 'Enter the six-digit verification code sent to your email address.'
              : mode === 'signup'
                ? 'Start turning long-form videos into vertical shorts.'
                : 'Sign in to configure shorts, custom captions and downloads.'}
        </p>

        {!adminPinScreen && !signupOtpScreen ? (
          <div
            role="tablist"
            aria-label="Authentication mode"
            className="mt-2.5 grid grid-cols-2 gap-1 rounded-xl bg-black/[0.06] p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'login'}
              onClick={() => switchMode('login')}
              className={`min-h-[36px] rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                mode === 'login'
                  ? 'bg-white text-[#141A12] shadow-xs'
                  : 'text-[#141A12]/65 hover:text-[#141A12]'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'signup'}
              onClick={() => switchMode('signup')}
              className={`min-h-[36px] rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                mode === 'signup'
                  ? 'bg-white text-[#141A12] shadow-xs'
                  : 'text-[#141A12]/65 hover:text-[#141A12]'
              }`}
            >
              Sign Up
            </button>
          </div>
        ) : (
          <div className="mt-2.5 min-h-[44px] rounded-xl bg-black/[0.05] px-3.5 flex items-center gap-2.5 text-xs text-[#141A12]/75">
            <ShieldCheck className="w-4 h-4 text-[#0D62EB] shrink-0" aria-hidden="true" />
            <span className="truncate">{email.trim().toLowerCase()}</span>
          </div>
        )}
      </div>

      {/* MIDDLE SECTION */}
      <div className="flex-1 min-h-0 flex flex-col justify-center py-2">
        {!supabaseConfigured && !adminPinScreen && !signupOtpScreen && (
          <div className="mb-2.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900 leading-snug">
            Supabase authentication variables are not configured in this environment yet.
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="mb-2.5 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 leading-snug"
          >
            {error}
          </div>
        )}

        {notice && (
          <div
            role="status"
            className="mb-2.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 leading-snug"
          >
            {notice}
          </div>
        )}

        {adminPinScreen ? (
          <form id="clipthat-auth-pin-form" onSubmit={handleAdminStepTwoSubmit} className="space-y-3">
            <div>
              <label htmlFor="admin-security-pin" className="block text-xs font-medium text-[#141A12]/75 mb-1.5">
                4-Digit Security PIN
              </label>
              <div className="relative flex items-center">
                <KeyRound className="w-4 h-4 text-[#141A12]/45 absolute left-3.5 pointer-events-none" />
                <input
                  id="admin-security-pin"
                  type={showPin ? 'text' : 'password'}
                  inputMode="numeric"
                  pattern="[0-9]{4}"
                  maxLength={4}
                  required
                  autoFocus
                  autoComplete="one-time-code"
                  value={adminPin}
                  onChange={(e) => setAdminPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  placeholder="••••"
                  className="w-full min-h-[48px] rounded-xl bg-white border border-black/14 focus:border-[#0D62EB] pl-10 pr-10 py-2 text-center font-mono text-lg tracking-[0.55em] text-[#141A12] placeholder:text-[#141A12]/35 placeholder:tracking-[0.45em] focus:outline-none transition-colors shadow-xs"
                />
                <button
                  type="button"
                  onClick={() => setShowPin((v) => !v)}
                  aria-label={showPin ? 'Hide security PIN' : 'Show security PIN'}
                  className="absolute right-3 text-[#141A12]/45 hover:text-[#141A12] p-1 cursor-pointer"
                >
                  {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
          </form>
        ) : signupOtpScreen ? (
          <form id="clipthat-signup-otp-form" onSubmit={handleVerifySignupOtp} className="space-y-4">
            <div className="py-2">
              <SixDigitOtpInput
                value={otp}
                onChange={setOtp}
                disabled={submitting}
                hasError={!!error}
                autoFocus
              />
            </div>

            <div className="flex items-center justify-between text-xs text-[#141A12]/70 pt-0.5">
              <button
                type="button"
                onClick={() => {
                  setSignupOtpScreen(false);
                  setOtp('');
                  setError('');
                }}
                className="hover:underline text-[#141A12]/70 hover:text-[#141A12] cursor-pointer"
              >
                Edit registration details
              </button>

              <button
                type="button"
                onClick={handleResendSignupOtp}
                disabled={otpCooldown > 0 || submitting}
                className={`inline-flex items-center gap-1 font-medium ${
                  otpCooldown > 0
                    ? 'text-[#141A12]/40 cursor-not-allowed'
                    : 'text-[#0D62EB] hover:underline cursor-pointer'
                }`}
              >
                <RotateCw className={`w-3 h-3 ${submitting ? 'animate-spin' : ''}`} />
                <span>{otpCooldown > 0 ? `Resend code in ${otpCooldown}s` : 'Resend Code'}</span>
              </button>
            </div>
          </form>
        ) : (
          <form id="clipthat-auth-form" onSubmit={handleStandardSubmit} className="space-y-2.5 sm:space-y-3">
            {mode === 'signup' && (
              <div>
                <label htmlFor="auth-name" className="sr-only">
                  Your Name
                </label>
                <div className="relative flex items-center">
                  <User className="w-4 h-4 text-[#141A12]/45 absolute left-3.5 pointer-events-none" />
                  <input
                    id="auth-name"
                    type="text"
                    required
                    autoComplete="name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Your Name"
                    className="w-full min-h-[42px] sm:min-h-[44px] rounded-xl bg-white border border-black/14 focus:border-[#0D62EB] pl-10 pr-3.5 py-2 text-sm text-[#141A12] placeholder:text-[#141A12]/42 focus:outline-none transition-colors shadow-xs"
                  />
                </div>
              </div>
            )}

            <div>
              <label htmlFor="auth-email" className="sr-only">
                Email
              </label>
              <div className="relative flex items-center">
                <Mail className="w-4 h-4 text-[#141A12]/45 absolute left-3.5 pointer-events-none" />
                <input
                  id="auth-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Email"
                  className="w-full min-h-[42px] sm:min-h-[44px] rounded-xl bg-white border border-black/14 focus:border-[#0D62EB] pl-10 pr-3.5 py-2 text-sm text-[#141A12] placeholder:text-[#141A12]/42 focus:outline-none transition-colors shadow-xs"
                />
              </div>
            </div>

            <div>
              <label htmlFor="auth-password" className="sr-only">
                Password
              </label>
              <div className="relative flex items-center">
                <Lock className="w-4 h-4 text-[#141A12]/45 absolute left-3.5 pointer-events-none" />
                <input
                  id="auth-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === 'signup' ? 'Password (min. 6 characters)' : 'Password'}
                  className="w-full min-h-[42px] sm:min-h-[44px] rounded-xl bg-white border border-black/14 focus:border-[#0D62EB] pl-10 pr-10 py-2 text-sm text-[#141A12] placeholder:text-[#141A12]/42 focus:outline-none transition-colors shadow-xs"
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
          </form>
        )}
      </div>

      {/* FIXED BOTTOM SECTION */}
      <div className="shrink-0 space-y-2.5 sm:space-y-3 pb-0.5">
        {adminPinScreen ? (
          <>
            <button
              type="submit"
              form="clipthat-auth-pin-form"
              disabled={submitting || adminPin.length !== 4}
              className="btn-clipthat-blue w-full text-sm sm:text-[15px] disabled:opacity-60"
            >
              {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <span>Continue</span>}
            </button>
            <div className="h-[110px]" aria-hidden="true" />
          </>
        ) : signupOtpScreen ? (
          <>
            <button
              type="submit"
              form="clipthat-signup-otp-form"
              disabled={submitting || otp.trim().length !== 6}
              className="btn-clipthat-blue w-full text-sm sm:text-[15px] disabled:opacity-60"
            >
              {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <span>Verify & Create Account</span>}
            </button>
            <div className="h-[110px]" aria-hidden="true" />
          </>
        ) : (
          <>
            <div
              className={`min-h-[22px] flex items-center justify-between gap-2 text-xs ${
                mode === 'login' ? '' : 'invisible pointer-events-none'
              }`}
              aria-hidden={mode !== 'login'}
            >
              <label className="inline-flex items-center gap-2 text-[#0D62EB] font-medium cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  tabIndex={mode === 'login' ? 0 : -1}
                  className="h-4 w-4 rounded accent-[#0D62EB] cursor-pointer"
                />
                <span>Remember Me</span>
              </label>

              <Link
                href="/auth/reset-password"
                tabIndex={mode === 'login' ? 0 : -1}
                className="font-medium text-[#0D62EB] hover:underline underline-offset-2"
              >
                Forgot Password?
              </Link>
            </div>

            <button
              type="submit"
              form="clipthat-auth-form"
              disabled={submitting}
              className="btn-clipthat-blue w-full text-sm sm:text-[15px]"
            >
              {submitting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <span>{mode === 'login' ? 'Sign In' : 'Create Account'}</span>
              )}
            </button>

            <div className="flex items-center gap-3 text-[11px] font-medium text-[#141A12]/45 py-0.5">
              <div className="h-px flex-1 bg-black/12" />
              <span>OR</span>
              <div className="h-px flex-1 bg-black/12" />
            </div>

            <button
              type="button"
              onClick={handleGoogleContinue}
              className="w-full min-h-[46px] rounded-[16px] border border-black/14 bg-white hover:bg-[#F7F9FC] px-4 py-2 text-sm font-medium text-[#141A12] flex items-center justify-center gap-2.5 shadow-xs transition-colors cursor-pointer"
            >
              <GoogleMulticolorMark />
              <span>Sign in with Google</span>
            </button>

            <p className="pt-0.5 text-center text-xs text-[#141A12]/70">
              {mode === 'login' ? "Don't have an account? " : 'Already have an account? '}
              <button
                type="button"
                onClick={() => switchMode(mode === 'login' ? 'signup' : 'login')}
                className="font-semibold text-[#0D62EB] hover:underline cursor-pointer"
              >
                {mode === 'login' ? 'Sign up' : 'Sign in'}
              </button>
            </p>
          </>
        )}
      </div>
    </div>
  );
}
