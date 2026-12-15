import { NextResponse } from 'next/server';
import { downloadBlobStream } from '@/src/lib/azure-storage';

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const blobPath = (url.searchParams.get('path') || '').trim();

    if (!blobPath || !blobPath.startsWith('site-assets/logos/') || blobPath.includes('..')) {
      return NextResponse.json({ error: 'Invalid logo asset path.' }, { status: 400 });
    }

    const { readableStream, contentLength, contentType } = await downloadBlobStream(blobPath);
    if (!readableStream) {
      return NextResponse.json({ error: 'Logo asset not found.' }, { status: 404 });
    }

    // Prevent script execution if SVG is uploaded
    const safeType =
      contentType === 'image/svg+xml' ? 'image/svg+xml' : contentType || 'image/png';

    // @ts-expect-error Node.js Readable stream into Response
    return new Response(readableStream, {
      status: 200,
      headers: {
        'Content-Type': safeType,
        ...(contentLength ? { 'Content-Length': String(contentLength) } : {}),
        'Content-Security-Policy': "sandbox; default-src 'none';",
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'public, max-age=31536000, immutable',
      },
    });
  } catch {
    return NextResponse.json({ error: 'Unable to load logo asset.' }, { status: 404 });
  }
}
