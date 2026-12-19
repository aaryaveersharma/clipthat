import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { LandingPageClient } from '@/src/components/LandingPageClient';
import { createSupabaseServerClient } from '@/src/lib/supabase/server';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'ClipThat — Turn Long Videos into Viral Shorts Automatically',
  description:
    'Paste any YouTube URL or upload a video to create 60-second captioned vertical Shorts, Reels, and TikToks with AI hook detection and 9:16 subject tracking.',
  alternates: {
    canonical: '/',
  },
};

interface HomePageProps {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}

export default async function ClipThatHomePage({ searchParams }: HomePageProps) {
  try {
    const supabase = await createSupabaseServerClient({ persistent: true });
    if (supabase) {
      const { data, error } = await supabase.auth.getUser();
      if (!error && data?.user) {
        const params = searchParams ? await searchParams : {};
        const nextUrl = new URLSearchParams();
        const urlParam = typeof params.url === 'string' ? params.url : '';
        const sourceParam = typeof params.source === 'string' ? params.source : '';
        if (urlParam) nextUrl.set('url', urlParam);
        if (sourceParam) nextUrl.set('source', sourceParam);
        const query = nextUrl.toString();
        redirect(query ? `/dashboard?${query}` : '/dashboard');
      }
    }
  } catch (err) {
    // Re-throw Next.js redirect sentinel errors; gracefully fall through on transient auth lookup errors
    if (
      err &&
      typeof err === 'object' &&
      'digest' in err &&
      typeof (err as { digest?: unknown }).digest === 'string' &&
      (err as { digest: string }).digest.startsWith('NEXT_REDIRECT')
    ) {
      throw err;
    }
  }

  return <LandingPageClient />;
}
