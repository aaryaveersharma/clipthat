import { createServerClient, type CookieOptions } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import type { NextResponse } from 'next/server';
import { getSupabasePublicConfig } from '@/src/lib/supabase/config';

export const PERSISTENT_AUTH_COOKIE_MAX_AGE_SEC = 400 * 24 * 60 * 60;

export interface PendingSupabaseCookie {
  name: string;
  value: string;
  options: CookieOptions;
}

export function normalizeSupabaseCookieOptions(
  cookieOpts: CookieOptions,
  value: string,
  persistent: boolean
): CookieOptions {
  const nextOpts: CookieOptions = {
    path: '/',
    sameSite: 'lax',
    ...cookieOpts,
  };

  const isClearing = cookieOpts.maxAge === 0 || value === '';
  if (isClearing) {
    nextOpts.maxAge = 0;
    return nextOpts;
  }

  if (persistent) {
    if (!nextOpts.maxAge || nextOpts.maxAge <= 0) {
      nextOpts.maxAge = PERSISTENT_AUTH_COOKIE_MAX_AGE_SEC;
    }
  } else {
    delete nextOpts.maxAge;
    delete nextOpts.expires;
  }

  return nextOpts;
}

export function applySupabaseCookiesToResponse(
  response: NextResponse,
  collected: PendingSupabaseCookie[]
): void {
  for (const cookie of collected) {
    response.cookies.set(cookie.name, cookie.value, cookie.options);
  }
}

export async function createSupabaseServerClient(options?: {
  persistent?: boolean;
  cookieCollector?: PendingSupabaseCookie[];
}): Promise<SupabaseClient | null> {
  const { url, anonKey, configured } = getSupabasePublicConfig();
  if (!configured) return null;

  const cookieStore = await cookies();
  const persistent = options?.persistent !== false;
  const collector = options?.cookieCollector;

  return createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        for (const { name, value, options: cookieOpts } of cookiesToSet) {
          const nextOpts = normalizeSupabaseCookieOptions(cookieOpts, value, persistent);
          if (collector) {
            collector.push({ name, value, options: nextOpts });
          } else {
            try {
              cookieStore.set(name, value, nextOpts);
            } catch {
              // Server Components cannot mutate cookies directly; Middleware & Route Handlers handle persistence.
            }
          }
        }
      },
    },
  });
}
