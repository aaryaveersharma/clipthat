import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { getSupabasePublicConfig } from '@/src/lib/supabase/config';
import {
  normalizeSupabaseCookieOptions,
  type PendingSupabaseCookie,
} from '@/src/lib/supabase/server';

export async function middleware(request: NextRequest) {
  const { url, anonKey, configured } = getSupabasePublicConfig();
  if (!configured) {
    return NextResponse.next();
  }

  let response = NextResponse.next({ request });
  const collectedCookies: PendingSupabaseCookie[] = [];

  const supabase = createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        for (const { name, value } of cookiesToSet) {
          request.cookies.set(name, value);
        }
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) {
          const normalized = normalizeSupabaseCookieOptions(options, value, true);
          collectedCookies.push({ name, value, options: normalized });
          response.cookies.set(name, value, normalized);
        }
      },
    },
  });

  let user = null;
  try {
    const { data, error } = await supabase.auth.getUser();
    if (!error && data?.user) {
      user = data.user;
    }
  } catch {
    // Keep public rendering resilient if auth check encounters a transient network error
    return response;
  }

  // Direct access to `/` for authenticated users immediately opens `/dashboard` server-side
  if (request.nextUrl.pathname === '/' && user) {
    const dashboardUrl = new URL('/dashboard', request.url);
    const urlParam = request.nextUrl.searchParams.get('url');
    const sourceParam = request.nextUrl.searchParams.get('source');
    if (urlParam) dashboardUrl.searchParams.set('url', urlParam);
    if (sourceParam) dashboardUrl.searchParams.set('source', sourceParam);

    const redirectResponse = NextResponse.redirect(dashboardUrl);
    for (const cookie of collectedCookies) {
      redirectResponse.cookies.set(cookie.name, cookie.value, cookie.options);
    }
    return redirectResponse;
  }

  return response;
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|api/|assets/|.*\\.(?:svg|png|jpg|jpeg|gif|webp|mp4|webm|ico|css|js|map)$).*)',
  ],
};
