export function getSupabasePublicConfig(): {
  url: string;
  anonKey: string;
  configured: boolean;
} {
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const anonKey = (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '').trim();
  return {
    url,
    anonKey,
    configured: Boolean(url && anonKey),
  };
}

export function isSupabaseServerConfigured(): boolean {
  const pub = getSupabasePublicConfig();
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  return Boolean(pub.configured && serviceKey);
}
