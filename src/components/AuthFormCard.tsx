'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowLeft, Eye, EyeOff, KeyRound, Loader2, Lock, Mail, ShieldCheck, User } from 'lucide-react';
import {
  readPendingReferralCode,
  savePendingReferralCode,
  savePendingUrl,
  useAuth,
} from '@/src/components/AuthProvider';

export type AuthFormMode = 'login' | 'signup' | 'admin';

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
  const [adminStep, setAdminStep] = useState<'credentials' | 'pin'>('credentials');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [adminPin, setAdminPin] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showPin, setShowPin] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(initialError);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    setMode(initialMode);
    setAdminStep('credentials');
  }, [initialMode]);

  useEffect(() => {
    if (referralCode.trim()) {
      savePendingReferralCode(referralCode);
    }
  }, [referralCode]);

  const switchMode = (nextMode: AuthFormMode) => {
    setMode(nextMode);
    setAdminStep('credentials');
    setAdminPin('');
    setPassword('');
    setShowPassword(false);
    setShowPin(false);
    setError('');
    setNotice('');
  };

  const buildDestination = (): string => {
    const cleanNext = nextPath.startsWith('/') && !nextPath.startsWith('//') ? nextPath : '/dashboard';
    if (preservedUrl && cleanNext.startsWith('/dashboard')) {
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
    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }

    setSubmitting(true);
    try {
      const activeRef = (referralCode || readPendingReferralCode()).trim().toUpperCase();
      const endpoint = mode === 'signup' ? '/api/auth/register' : '/api/auth/login';
      const payload =
        mode === 'signup'
          ? {
              name: name.trim(),
              email: email.trim(),
              password,
              ...(activeRef ? { referralCode: activeRef } : {}),
            }
          : {
              email: email.trim(),
              password,
              rememberMe,
            };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {
        detail?: string;
        requiresEmailVerification?: boolean;
      };

      if (!res.ok) {
        setError(data.detail || 'Authentication failed. Please check your details.');
        return;
      }

      if (data.requiresEmailVerification) {
        setNotice(
          data.detail ||
            'Account created. Please check your inbox and confirm your email address before signing in.'
        );
        return;
      }

      await refreshUser();
      const dest = buildDestination();
      if (onSuccess) onSuccess();
      router.push(dest);
    } catch {
      setError('Unable to reach ClipThat authentication server.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAdminStepOneSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError('');
    setNotice('');

    if (!email.trim().includes('@')) {
      setError('Please enter a valid administrator email identifier.');
      return;
    }
    if (!password) {
      setError('Please enter the administrator password.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/admin/step1', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: email.trim(),
          password,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        step?: string;
        detail?: string;
      };

      if (!res.ok || !data.ok) {
        setError(data.detail || 'Incorrect administrator credentials.');
        return;
      }

      setPassword('');
      setShowPassword(false);
      setAdminPin('');
      setAdminStep('pin');
    } catch {
      setError('Unable to reach administrator verification server.');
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
          setAdminStep('credentials');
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

  const isAdminPinScreen = mode === 'admin' && adminStep === 'pin';

  return (
    <div className="w-full max-w-[420px] rounded-[28px] border border-black/[0.08] bg-white p-6 sm:p-8 text-[#141A12] shadow-[0_24px_70px_rgba(16,36,78,0.14)]">
      {/* Official ClipThat PNG Logo + Heading */}
      <div className="mb-6">
        <div className="flex items-center justify-between gap-3">
          <img
            src="/assets/clipthat-logo.png"
            alt="ClipThat"
            width={1274}
            height={296}
            className="h-6 w-auto object-contain block"
          />
          {isAdminPinScreen && (
            <button
              type="button"
              onClick={() => {
                setAdminStep('credentials');
                setAdminPin('');
                setError('');
              }}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#141A12]/65 hover:text-[#141A12] transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Back</span>
            </button>
          )}
        </div>

        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={`${mode}:${adminStep}`}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
          >
            <h1 className="mt-5 font-display text-[28px] sm:text-[31px] font-semibold tracking-[-0.028em] text-[#141A12] leading-tight">
              {isAdminPinScreen
                ? 'Admin Verification'
                : mode === 'admin'
                  ? 'Admin Login'
                  : mode === 'signup'
                    ? 'Create Account'
                    : 'Welcome Back'}
            </h1>
            <p className="mt-1.5 text-sm text-[#141A12]/68 leading-relaxed">
              {isAdminPinScreen
                ? 'Enter your security PIN to continue.'
                : mode === 'admin'
                  ? 'Enter your administrator email identifier and password to verify access.'
                  : mode === 'signup'
                    ? 'Start turning long-form YouTube videos into vertical Shorts.'
                    : 'Sign in to configure Shorts, custom captions, and downloads.'}
            </p>
          </motion.div>
        </AnimatePresence>
      </div>

      {/* Mode Switcher Tabs (Hidden during Step 2 separate verification screen) */}
      {!isAdminPinScreen && (
        <div
          role="tablist"
          aria-label="Authentication mode"
          className="grid grid-cols-3 gap-1 rounded-xl bg-[#F3F6FA] p-1 mb-5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'login'}
            onClick={() => switchMode('login')}
            className={`min-h-[38px] rounded-lg text-xs font-semibold transition-all cursor-pointer ${
              mode === 'login'
                ? 'bg-white text-[#141A12] shadow-sm'
                : 'text-[#141A12]/60 hover:text-[#141A12]'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'signup'}
            onClick={() => switchMode('signup')}
            className={`min-h-[38px] rounded-lg text-xs font-semibold transition-all cursor-pointer ${
              mode === 'signup'
                ? 'bg-white text-[#141A12] shadow-sm'
                : 'text-[#141A12]/60 hover:text-[#141A12]'
            }`}
          >
            Sign Up
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'admin'}
            onClick={() => switchMode('admin')}
            className={`min-h-[38px] rounded-lg text-xs font-semibold transition-all cursor-pointer ${
              mode === 'admin'
                ? 'bg-white text-[#141A12] shadow-sm'
                : 'text-[#141A12]/60 hover:text-[#141A12]'
            }`}
          >
            Admin Login
          </button>
        </div>
      )}

      {!supabaseConfigured && mode !== 'admin' && (
        <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 leading-relaxed">
          Supabase authentication variables are not configured in this environment yet. Requests will return an explicit server status.
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="mb-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 leading-relaxed"
        >
          {error}
        </div>
      )}

      {notice && (
        <div
          role="status"
          className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-800 leading-relaxed"
        >
          {notice}
        </div>
      )}

      {isAdminPinScreen ? (
        <form onSubmit={handleAdminStepTwoSubmit} className="space-y-4">
          <div className="rounded-xl bg-[#F3F6FA] px-3.5 py-2.5 flex items-center gap-2.5 text-xs text-[#141A12]/72">
            <ShieldCheck className="w-4 h-4 text-[#0D62EB] shrink-0" aria-hidden="true" />
            <span className="truncate">{email.trim().toLowerCase()}</span>
          </div>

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
                className="w-full min-h-[50px] rounded-xl bg-[#F3F6FA] border border-transparent focus:border-[#0D62EB] focus:bg-white pl-10 pr-10 py-2 text-center font-mono text-lg tracking-[0.55em] text-[#141A12] placeholder:text-[#141A12]/35 placeholder:tracking-[0.45em] focus:outline-none transition-colors"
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

          <button
            type="submit"
            disabled={submitting || adminPin.length !== 4}
            className="btn-clipthat-blue w-full mt-2 text-sm sm:text-[15px] disabled:opacity-60"
          >
            {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <span>Continue</span>}
          </button>
        </form>
      ) : mode === 'admin' ? (
        <form onSubmit={handleAdminStepOneSubmit} className="space-y-3.5">
          <div>
            <label htmlFor="admin-email" className="sr-only">
              Administrator Email
            </label>
            <div className="relative flex items-center">
              <Mail className="w-4 h-4 text-[#141A12]/45 absolute left-3.5 pointer-events-none" />
              <input
                id="admin-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@clipthat.in"
                className="w-full min-h-[46px] rounded-xl bg-[#F3F6FA] border border-transparent focus:border-[#0D62EB] focus:bg-white pl-10 pr-3.5 py-2 text-sm text-[#141A12] placeholder:text-[#141A12]/42 focus:outline-none transition-colors"
              />
            </div>
          </div>

          <div>
            <label htmlFor="admin-password" className="sr-only">
              Administrator Password
            </label>
            <div className="relative flex items-center">
              <Lock className="w-4 h-4 text-[#141A12]/45 absolute left-3.5 pointer-events-none" />
              <input
                id="admin-password"
                type={showPassword ? 'text' : 'password'}
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Administrator password"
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

          <button
            type="submit"
            disabled={submitting}
            className="btn-clipthat-blue w-full mt-2 text-sm sm:text-[15px]"
          >
            {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <span>Continue</span>}
          </button>

          <p className="pt-1 text-center text-xs text-[#141A12]/60">
            Regular user?{' '}
            <button
              type="button"
              onClick={() => switchMode('login')}
              className="font-semibold text-[#0D62EB] hover:underline cursor-pointer"
            >
              Sign In
            </button>
          </p>
        </form>
      ) : (
        <>
          <form onSubmit={handleStandardSubmit} className="space-y-3.5">
            {mode === 'signup' && (
              <div>
                <label htmlFor="auth-name" className="sr-only">
                  Full Name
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
                    placeholder="Your full name"
                    className="w-full min-h-[46px] rounded-xl bg-[#F3F6FA] border border-transparent focus:border-[#0D62EB] focus:bg-white pl-10 pr-3.5 py-2 text-sm text-[#141A12] placeholder:text-[#141A12]/42 focus:outline-none transition-colors"
                  />
                </div>
              </div>
            )}

            <div>
              <label htmlFor="auth-email" className="sr-only">
                Email Address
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
                  placeholder="you@example.com"
                  className="w-full min-h-[46px] rounded-xl bg-[#F3F6FA] border border-transparent focus:border-[#0D62EB] focus:bg-white pl-10 pr-3.5 py-2 text-sm text-[#141A12] placeholder:text-[#141A12]/42 focus:outline-none transition-colors"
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
                  placeholder={mode === 'signup' ? 'Create password (min. 6 chars)' : 'Password'}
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

            {mode === 'login' && (
              <div className="flex items-center justify-between gap-2 pt-0.5 text-xs">
                <label className="inline-flex items-center gap-2 text-[#0D62EB] font-medium cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="h-4 w-4 rounded accent-[#0D62EB] cursor-pointer"
                  />
                  <span>Remember Me</span>
                </label>

                <Link
                  href="/auth/reset-password"
                  className="font-medium text-[#0D62EB] hover:underline underline-offset-2"
                >
                  Forgot Password?
                </Link>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="btn-clipthat-blue w-full mt-2 text-sm sm:text-[15px]"
            >
              {submitting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <span>{mode === 'login' ? 'Sign In' : 'Create Account'}</span>
              )}
            </button>
          </form>

          <div className="my-4 flex items-center gap-3 text-xs text-[#141A12]/45">
            <div className="h-px flex-1 bg-black/10" />
            <span>or</span>
            <div className="h-px flex-1 bg-black/10" />
          </div>

          <button
            type="button"
            onClick={handleGoogleContinue}
            className="w-full min-h-[48px] rounded-[16px] border border-black/12 bg-white hover:bg-[#F7F9FC] px-4 py-2.5 text-sm font-medium text-[#141A12] flex items-center justify-center gap-2.5 shadow-xs transition-colors cursor-pointer"
          >
            <GoogleMulticolorMark />
            <span>{mode === 'login' ? 'Sign In with Google' : 'Sign Up with Google'}</span>
          </button>

          <p className="mt-5 text-center text-xs text-[#141A12]/65">
            {mode === 'login' ? "Don't have an account? " : 'Already have an account? '}
            <button
              type="button"
              onClick={() => switchMode(mode === 'login' ? 'signup' : 'login')}
              className="font-semibold text-[#0D62EB] hover:underline cursor-pointer"
            >
              {mode === 'login' ? 'Sign Up' : 'Sign In'}
            </button>
          </p>
        </>
      )}
    </div>
  );
}
