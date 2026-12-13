'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRight, Loader2 } from 'lucide-react';
import { savePendingUrl, useAuth } from '@/src/components/AuthProvider';

interface AuthFormCardProps {
  nextPath: string;
  preservedUrl?: string;
  initialError?: string;
  onSuccess?: () => void;
  headingOverride?: string;
  subheadingOverride?: string;
}

export function AuthFormCard({
  nextPath,
  preservedUrl = '',
  initialError = '',
  onSuccess,
  headingOverride,
  subheadingOverride,
}: AuthFormCardProps) {
  const router = useRouter();
  const { refreshUser, googleOAuthConfigured } = useAuth();

  const [mode, setMode] = useState<'login' | 'signup'>('signup');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(initialError);

  const buildDestination = (): string => {
    const cleanNext = nextPath.startsWith('/') ? nextPath : '/dashboard';
    if (preservedUrl && cleanNext.startsWith('/dashboard')) {
      savePendingUrl(preservedUrl);
      const joinChar = cleanNext.includes('?') ? '&' : '?';
      return `${cleanNext}${joinChar}url=${encodeURIComponent(preservedUrl)}`;
    }
    return cleanNext;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError('');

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
      const endpoint = mode === 'signup' ? '/api/auth/register' : '/api/auth/login';
      const payload =
        mode === 'signup'
          ? { name: name.trim(), email: email.trim(), password }
          : { email: email.trim(), password };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { detail?: string };
      if (!res.ok) {
        setError(data.detail || 'Authentication failed. Please check your details.');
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

  const handleGoogleContinue = () => {
    const dest = buildDestination();
    window.location.href = `/api/auth/google?next=${encodeURIComponent(dest)}`;
  };

  return (
    <div className="w-full max-w-[420px] rounded-2xl border border-white/12 bg-[#09090B] p-6 sm:p-8 text-white shadow-[0_24px_80px_rgba(0,0,0,0.85)]">
      <div className="mb-6">
        <p className="font-display text-lg font-semibold tracking-tight text-white">ClipThat</p>
        <h1 className="mt-3 font-display text-2xl sm:text-[28px] font-medium tracking-[-0.025em] text-white text-balance">
          {headingOverride ||
            (mode === 'signup' ? 'Create your account' : 'Welcome back')}
        </h1>
        <p className="mt-1.5 text-sm text-neutral-400 leading-relaxed">
          {subheadingOverride ||
            (nextPath.includes('clipper-hub')
              ? 'Sign in to claim your Clipper Hub ID and earn promotional credits.'
              : 'Continue to configure vertical Shorts, custom captions, and downloads.')}
        </p>
      </div>

      {preservedUrl && nextPath.startsWith('/dashboard') && (
        <div className="mb-5 rounded-xl border border-white/10 bg-white/[0.04] px-3.5 py-2.5 text-xs text-neutral-300">
          <p className="text-neutral-500">Preserved link ready after sign-in</p>
          <p className="mt-0.5 font-mono text-white truncate">{preservedUrl}</p>
        </div>
      )}

      {/* Clear Login & Sign Up Tab Switcher */}
      <div
        role="tablist"
        aria-label="Authentication mode"
        className="grid grid-cols-2 gap-1 rounded-xl bg-white/[0.05] border border-white/10 p-1 mb-5"
      >
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'signup'}
          onClick={() => {
            setMode('signup');
            setError('');
          }}
          className={`py-2 rounded-lg text-xs font-medium transition-colors min-h-[40px] cursor-pointer ${
            mode === 'signup' ? 'bg-white text-black' : 'text-neutral-400 hover:text-white'
          }`}
        >
          Sign Up
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'login'}
          onClick={() => {
            setMode('login');
            setError('');
          }}
          className={`py-2 rounded-lg text-xs font-medium transition-colors min-h-[40px] cursor-pointer ${
            mode === 'login' ? 'bg-white text-black' : 'text-neutral-400 hover:text-white'
          }`}
        >
          Log In
        </button>
      </div>

      {/* Continue with Google */}
      <button
        type="button"
        onClick={handleGoogleContinue}
        className="w-full min-h-[44px] rounded-xl border border-white/15 bg-white/[0.04] hover:bg-white/[0.09] px-4 py-2.5 text-sm font-medium text-white flex items-center justify-center gap-2.5 transition-colors cursor-pointer"
      >
        <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
          <path
            fill="#EA4335"
            d="M12 10.2v3.9h5.4c-.2 1.3-1.5 3.9-5.4 3.9-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.8 3.5 14.6 2.5 12 2.5 6.8 2.5 2.5 6.8 2.5 12s4.3 9.5 9.5 9.5c5.5 0 9.1-3.9 9.1-9.3 0-.6-.1-1.1-.2-1.6H12z"
          />
        </svg>
        <span>Continue with Google</span>
      </button>

      {!googleOAuthConfigured && (
        <p className="mt-2 text-[11px] text-neutral-500 text-center">
          Google OAuth requires server client keys; email sign-up works immediately.
        </p>
      )}

      <div className="my-5 flex items-center gap-3 text-xs text-neutral-600">
        <div className="h-px flex-1 bg-white/10" />
        <span>or continue with email</span>
        <div className="h-px flex-1 bg-white/10" />
      </div>

      {error && (
        <div
          role="alert"
          className="mb-4 rounded-xl border border-red-500/35 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-200 leading-relaxed"
        >
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-3.5">
        {mode === 'signup' && (
          <div>
            <label htmlFor="auth-name" className="block text-xs font-medium text-neutral-300 mb-1.5">
              Name
            </label>
            <input
              id="auth-name"
              type="text"
              required
              autoComplete="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Aaryaveer Sharma"
              className="w-full min-h-[44px] rounded-xl border border-white/14 bg-black px-3.5 py-2 text-sm text-white placeholder:text-neutral-600 focus:outline-none focus:border-white/45 transition-colors"
            />
          </div>
        )}

        <div>
          <label htmlFor="auth-email" className="block text-xs font-medium text-neutral-300 mb-1.5">
            Email
          </label>
          <input
            id="auth-email"
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            className="w-full min-h-[44px] rounded-xl border border-white/14 bg-black px-3.5 py-2 text-sm text-white placeholder:text-neutral-600 focus:outline-none focus:border-white/45 transition-colors"
          />
        </div>

        <div>
          <label htmlFor="auth-password" className="block text-xs font-medium text-neutral-300 mb-1.5">
            Password
          </label>
          <input
            id="auth-password"
            type="password"
            required
            autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Minimum 6 characters"
            className="w-full min-h-[44px] rounded-xl border border-white/14 bg-black px-3.5 py-2 text-sm text-white placeholder:text-neutral-600 focus:outline-none focus:border-white/45 transition-colors"
          />
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="mt-2 w-full min-h-[44px] rounded-xl bg-white text-black hover:bg-neutral-200 disabled:bg-white/25 disabled:text-white/50 text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
        >
          {submitting ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <>
              <span>{mode === 'signup' ? 'Create Account' : 'Log In'}</span>
              <ArrowRight className="w-4 h-4" />
            </>
          )}
        </button>
      </form>
    </div>
  );
}
