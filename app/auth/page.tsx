'use client';

import React, { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { AuthFormCard } from '@/src/components/AuthFormCard';
import { readPendingUrl, savePendingUrl, useAuth } from '@/src/components/AuthProvider';

function AuthPageContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { user, loading } = useAuth();

  const rawNext = searchParams.get('next') || '/dashboard';
  const safeNext = rawNext.startsWith('/') && !rawNext.startsWith('//') ? rawNext : '/dashboard';
  const queryUrl = searchParams.get('url') || '';
  const errorMsg = searchParams.get('error') || '';

  const [preservedUrl, setPreservedUrl] = useState(queryUrl);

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
    if (!loading && user) {
      if (preservedUrl && safeNext.startsWith('/dashboard')) {
        const joinChar = safeNext.includes('?') ? '&' : '?';
        router.replace(`${safeNext}${joinChar}url=${encodeURIComponent(preservedUrl)}`);
      } else {
        router.replace(safeNext);
      }
    }
  }, [loading, user, safeNext, preservedUrl, router]);

  return (
    <div className="min-h-screen bg-black text-white flex flex-col justify-between px-4 sm:px-6 py-8">
      <div className="mx-auto w-full max-w-[1120px]">
        <Link
          href="/"
          className="inline-flex items-center gap-2 text-sm text-neutral-400 hover:text-white transition-colors min-h-[40px]"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          <span>Back to ClipThat</span>
        </Link>
      </div>

      <main className="mx-auto w-full flex flex-col items-center justify-center py-8">
        <AuthFormCard
          nextPath={safeNext}
          preservedUrl={preservedUrl}
          initialError={errorMsg}
        />
      </main>

      <footer className="mx-auto w-full max-w-[1120px] text-center text-xs text-neutral-600">
        ClipThat · Automated Vertical Shorts &amp; Caption Studio
      </footer>
    </div>
  );
}

export default function AuthPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-black text-white flex items-center justify-center text-sm text-neutral-400">
          Loading authentication...
        </div>
      }
    >
      <AuthPageContent />
    </Suspense>
  );
}
