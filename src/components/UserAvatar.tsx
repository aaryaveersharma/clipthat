'use client';

import React, { useState } from 'react';
import type { PublicUserProfile } from '@/src/shared/types';

interface UserAvatarProps {
  user: PublicUserProfile | null;
  size?: 'sm' | 'md' | 'lg';
  tone?: 'dark' | 'light';
}

export function UserAvatar({ user, size = 'md', tone = 'dark' }: UserAvatarProps) {
  const [imgFailed, setImgFailed] = useState(false);

  const dims =
    size === 'sm'
      ? 'h-8 w-8 text-xs'
      : size === 'lg'
      ? 'h-12 w-12 text-base'
      : 'h-9 w-9 text-sm';

  const initial = (user?.email?.trim()?.[0] || user?.name?.trim()?.[0] || 'C').toUpperCase();
  const hasGoogleImage =
    user?.provider === 'google' && Boolean(user.avatarUrl) && !imgFailed;

  if (hasGoogleImage && user?.avatarUrl) {
    return (
      <div
        className={`${dims} relative rounded-full overflow-hidden border ${
          tone === 'dark' ? 'border-white/20 bg-neutral-900' : 'border-black/15 bg-neutral-200'
        } shrink-0`}
      >
        <img
          src={user.avatarUrl}
          alt={user.name || user.email}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="h-full w-full object-cover"
        />
      </div>
    );
  }

  return (
    <div
      aria-label={user?.email ? `Account avatar for ${user.email}` : 'User account'}
      className={`${dims} rounded-full flex items-center justify-center font-display font-semibold select-none shrink-0 ${
        tone === 'dark'
          ? 'bg-gradient-to-br from-neutral-800 to-neutral-950 text-white border border-white/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]'
          : 'bg-[#141A12] text-white border border-black/15'
      }`}
    >
      {initial}
    </div>
  );
}
