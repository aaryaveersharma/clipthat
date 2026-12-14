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
  const safeNext = rawNext.startsWith('/') && !rawNext.startsWith('//') ? rawNext : '/dashboard';
  const queryUrl = searchParams.get('url') || '';
  const errorMsg = searchParams.get('error') || '';
  const refCode = searchParams.get('ref') || '';
  const rawMode = searchParams.get('mode');
  const modeParam =
    rawMode === 'signup' ? 'signup' : rawMode === 'admin' ? 'admin' : 'login';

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
    if (!loading && user && modeParam !== 'admin' && !safeNext.startsWith('/admin')) {
      if (preservedUrl && safeNext.startsWith('/dashboard')) {
        const joinChar = safeNext.includes('?') ? '&' : '?';
        router.replace(`${safeNext}${joinChar}url=${encodeURIComponent(preservedUrl)}`);
      } else {
        router.replace(safeNext);
      }
    }
  }, [loading, user, modeParam, safeNext, preservedUrl, router]);

  return (
    <div className="sandy-blue-white-canvas relative min-h-screen text-[#141A12] flex flex-col justify-between px-4 sm:px-6 py-7 overflow-x-clip">
      <div
        aria-hidden="true"
        className="grain-texture pointer-events-none fixed inset-x-0 top-0 h-[560px] opacity-28 z-0"
      />

      <div className="relative z-10 mx-auto w-full max-w-[1120px] flex items-center justify-between">
        <Link
          href="/"
          className="inline-flex items-center gap-2 rounded-full bg-white/85 hover:bg-white px-4 py-2 text-xs font-medium text-[#141A12] shadow-sm transition-colors min-h-[40px]"
        >
          <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Back to ClipThat</span>
        </Link>
      </div>

      <main className="relative z-10 mx-auto w-full flex flex-col items-center justify-center py-6 sm:py-10">
        <AuthFormCard
          nextPath={safeNext}
          preservedUrl={preservedUrl}
          initialMode={modeParam}
          referralCode={refCode}
          initialError={errorMsg}
        />
      </main>

      <footer className="relative z-10 mx-auto w-full max-w-[1120px] text-center text-xs text-[#141A12]/55">
        ClipThat · Automated Vertical Shorts &amp; Caption Studio
      </footer>
    </div>
  );
}

export default function AuthPage() {
  return (
    <Suspense
      fallback={
        <div className="sandy-blue-white-canvas min-h-screen flex items-center justify-center text-sm text-[#141A12]">
          Loading authentication...
        </div>
      }
    >
      <AuthPageContent />
    </Suspense>
  );
}
