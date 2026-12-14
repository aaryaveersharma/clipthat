'use client';

import React from 'react';

export function CurvedSplitDivider() {
  return (
    <div
      aria-hidden="true"
      className="relative w-full overflow-hidden leading-none select-none -mt-1"
    >
      <svg
        viewBox="0 0 1440 74"
        preserveAspectRatio="none"
        className="block w-full h-11 sm:h-16"
      >
        <path
          d="M0,18 Q720,76 1440,18 L1440,74 L0,74 Z"
          fill="#FFFFFF"
        />
        <path
          d="M0,18 Q720,76 1440,18"
          fill="none"
          stroke="#111214"
          strokeWidth="2.5"
        />
      </svg>
    </div>
  );
}
