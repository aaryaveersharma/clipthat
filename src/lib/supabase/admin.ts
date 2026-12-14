import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { getSupabasePublicConfig } from '@/src/lib/supabase/config';

let adminSingleton: SupabaseClient | null = null;

export class SupabaseNotConfiguredError extends Error {
  constructor(
    message = 'Supabase is not configured on this server. Set NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, and SUPABASE_SERVICE_ROLE_KEY.'
  ) {
    super(message);
    this.name = 'SupabaseNotConfiguredError';
  }
}

export function getSupabaseAdminClient(): SupabaseClient {
  if (typeof window !== 'undefined') {
    throw new Error('getSupabaseAdminClient must never be called in the browser.');
  }
  const { url } = getSupabasePublicConfig();
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!url || !serviceKey) {
    throw new SupabaseNotConfiguredError();
  }
  if (!adminSingleton) {
    adminSingleton = createClient(url, serviceKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });
  }
  return adminSingleton;
}
