import { NextResponse } from 'next/server';
import { validateYoutubeUrl } from '@/src/lib/clipforge-aws';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const rawUrl = (searchParams.get('url') || '').trim();
  if (!rawUrl) {
    return NextResponse.json({ valid: false, detail: 'Missing YouTube URL.' }, { status: 400 });
  }

  let canonicalUrl: string;
  try {
    canonicalUrl = validateYoutubeUrl(rawUrl);
  } catch (err) {
    return NextResponse.json(
      { valid: false, detail: err instanceof Error ? err.message : 'Invalid YouTube URL.' },
      { status: 400 }
    );
  }

  const videoId = new URL(canonicalUrl).searchParams.get('v') || '';
  const fallbackThumb = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

  try {
    const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalUrl)}&format=json`;
    const res = await fetch(oembedUrl, {
      signal: AbortSignal.timeout(4500),
      headers: { Accept: 'application/json' },
    });

    if (res.ok) {
      const data = (await res.json()) as {
        title?: string;
        author_name?: string;
        thumbnail_url?: string;
      };
      return NextResponse.json({
        valid: true,
        videoId,
        canonicalUrl,
        title: data.title || 'YouTube Video Ready',
        authorName: data.author_name || 'YouTube Creator',
        thumbnailUrl: data.thumbnail_url || fallbackThumb,
      });
    }
  } catch {
    // Fall back gracefully to verified videoId thumbnail
  }

  return NextResponse.json({
    valid: true,
    videoId,
    canonicalUrl,
    title: 'YouTube Video Ready',
    authorName: 'YouTube',
    thumbnailUrl: fallbackThumb,
  });
}
