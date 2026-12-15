'use client';

import React, { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { AuthFormCard } from '@/src/components/AuthFormCard';
import {
  readPendingUrl,
  savePendingReferralCode,
  savePendingUrl,
  useAuth,
} from '@/src/components/AuthProvider';

function AuthPageContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { user, loading } = useAuth();

  const rawNext = searchParams.get('next') || '/dashboard';
  const safeNext =
    rawNext.startsWith('/') &&
    !rawNext.startsWith('//') &&
    rawNext !== '/' &&
    !rawNext.startsWith('/settings') &&
    !rawNext.startsWith('/auth') &&
    !rawNext.startsWith('/signup')
      ? rawNext
      : '/dashboard';
  const queryUrl = searchParams.get('url') || '';
  const errorMsg = searchParams.get('error') || '';
  const refCode = searchParams.get('ref') || '';
  const rawMode = searchParams.get('mode');
  const modeParam = rawMode === 'signup' ? 'signup' : 'login';

  const [preservedUrl, setPreservedUrl] = useState(queryUrl);

  useEffect(() => {
    if (refCode) {
      savePendingReferralCode(refCode);
    }
  }, [refCode]);

  useEffect(() => {
    if (queryUrl) {
      savePendingUrl(queryUrl);
      setPreservedUrl(queryUrl);
    } else if (safeNext.startsWith('/dashboard')) {
      const stored = readPendingUrl();
      if (stored) setPreservedUrl(stored);
    }
  }, [queryUrl, safeNext]);

  useEffect(() => {
    if (!loading && user && !safeNext.startsWith('/admin')) {
      if (preservedUrl && safeNext.startsWith('/dashboard')) {
        const joinChar = safeNext.includes('?') ? '&' : '?';
        router.replace(`${safeNext}${joinChar}url=${encodeURIComponent(preservedUrl)}`);
      } else {
        router.replace(safeNext);
      }
    }
  }, [loading, user, safeNext, preservedUrl, router]);

  return (
    <div className="sandy-auth-canvas fixed inset-0 h-[100dvh] w-full overflow-hidden overscroll-none bg-white text-[#141A12] flex flex-col px-5 sm:px-6 pt-10 sm:pt-12 pb-6">
      <div
        aria-hidden="true"
        className="grain-texture pointer-events-none fixed inset-x-0 top-0 h-[360px] opacity-25 z-0"
      />

      <div className="relative z-10 shrink-0 mx-auto w-full max-w-[400px] sm:max-w-[1120px] flex items-center pt-1">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 py-1 text-xs sm:text-sm font-medium text-white hover:text-white/85 transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Back to ClipThat</span>
        </Link>
      </div>

      <main className="relative z-10 flex-1 min-h-0 w-full flex flex-col items-center justify-center pt-4 sm:pt-5">
        <AuthFormCard
          nextPath={safeNext}
          preservedUrl={preservedUrl}
          initialMode={modeParam}
          referralCode={refCode}
          initialError={errorMsg}
        />
      </main>
    </div>
  );
}

export default function AuthPage() {
  return (
    <Suspense
      fallback={
        <div className="sandy-auth-canvas fixed inset-0 h-[100dvh] w-full overflow-hidden overscroll-none bg-white flex items-center justify-center text-sm text-[#141A12]">
          Loading authentication...
        </div>
      }
    >
      <AuthPageContent />
    </Suspense>
  );
}
