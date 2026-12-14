import { createServerClient, type CookieOptions } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import type { NextResponse } from 'next/server';
import { getSupabasePublicConfig } from '@/src/lib/supabase/config';

export interface PendingSupabaseCookie {
  name: string;
  value: string;
  options: CookieOptions;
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
          const nextOpts: CookieOptions = { ...cookieOpts };
          if (!persistent) {
            delete nextOpts.maxAge;
            delete nextOpts.expires;
          }
          if (collector) {
            collector.push({ name, value, options: nextOpts });
          } else {
            try {
              cookieStore.set(name, value, nextOpts);
            } catch {
              // Server Components cannot mutate cookies directly; Route Handlers handle persistence.
            }
          }
        }
      },
    },
  });
}
