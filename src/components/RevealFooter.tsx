'use client';

import React from 'react';
import Link from 'next/link';
import { BrandLogo } from '@/src/components/BrandLogo';

export function RevealFooter() {
  return (
    <footer
      className="sticky bottom-0 z-0 overflow-hidden text-white"
      style={{
        background:
          'radial-gradient(75% 85% at 15% 15%, rgba(28, 110, 240, 0.9) 0%, transparent 65%), radial-gradient(75% 85% at 92% 88%, rgba(196, 216, 255, 0.55) 0%, transparent 68%), linear-gradient(135deg, #2B74E4 0%, #4E8BF4 50%, #92B3FB 100%)',
      }}
    >
      <div
        aria-hidden="true"
        className="grain-texture pointer-events-none absolute inset-0 opacity-30"
      />

      <div className="relative z-10 mx-auto max-w-[1120px] px-5 sm:px-8 pt-16 pb-10 sm:pt-20 sm:pb-12">
        <div className="pb-10 border-b border-white/25 flex flex-col md:flex-row md:items-end justify-between gap-8">
          <div className="max-w-md">
            <BrandLogo
              placement="footer"
              src="/assets/clipthat-logo.png"
              alt="ClipThat"
              className="h-9 sm:h-10 w-auto object-contain block"
            />
            <p className="mt-4 text-sm sm:text-base text-white/88 leading-relaxed">
              Turn long-form videos into crisp, captioned vertical clips ready for every short-form feed.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs sm:text-sm text-white/90">
            <Link href="/pricing" className="hover:text-white underline-offset-4 hover:underline">
              Pricing
            </Link>
            <Link href="/gaming" className="hover:text-white underline-offset-4 hover:underline">
              Gaming Clips
            </Link>
            <Link href="/podcast" className="hover:text-white underline-offset-4 hover:underline">
              Podcasts
            </Link>
            <Link href="/dashboard" className="hover:text-white underline-offset-4 hover:underline">
              Dashboard
            </Link>
            <Link href="/clipper-hub" className="hover:text-white underline-offset-4 hover:underline">
              Clipper Hub
            </Link>
            <Link href="/buy-tokens" className="hover:text-white underline-offset-4 hover:underline">
              Buy Tokens
            </Link>
            <Link href="/referral" className="hover:text-white underline-offset-4 hover:underline">
              Refer &amp; Earn
            </Link>
            <Link href="/support" className="hover:text-white underline-offset-4 hover:underline">
              Support &amp; FAQs
            </Link>
          </div>
        </div>

        <div className="pt-7 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs sm:text-sm text-white/88">
          <p>© {new Date().getFullYear()} ClipThat. All rights reserved.</p>
          <p>
            Built by{' '}
            <a
              href="https://aaryaveersharma.in"
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-white underline underline-offset-4 decoration-white/60 hover:decoration-white transition-colors"
            >
              Aaryaveer Sharma
            </a>
          </p>
        </div>
      </div>
    </footer>
  );
}
