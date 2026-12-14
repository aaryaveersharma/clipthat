import { createServerClient } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import { getSupabasePublicConfig } from '@/src/lib/supabase/config';

export async function createSupabaseServerClient(options?: {
  persistent?: boolean;
}): Promise<SupabaseClient | null> {
  const { url, anonKey, configured } = getSupabasePublicConfig();
  if (!configured) return null;

  const cookieStore = await cookies();
  const persistent = options?.persistent !== false;

  return createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options: cookieOpts } of cookiesToSet) {
            const nextOpts = { ...cookieOpts };
            if (!persistent) {
              delete nextOpts.maxAge;
              delete nextOpts.expires;
            }
            cookieStore.set(name, value, nextOpts);
          }
        } catch {
          // Server Components cannot mutate cookies directly; Route Handlers handle persistence.
        }
      },
    },
  });
}
