import { NextResponse } from 'next/server';
import { verifyAdminSessionFromCookies } from '@/src/lib/admin-session';
import { assertSameOriginMutation } from '@/src/lib/supabase-store';
import { isAzureStorageConfigured, uploadBufferToAzure } from '@/src/lib/azure-storage';

export const dynamic = 'force-dynamic';

const MAX_LOGO_BYTES = 5 * 1024 * 1024;
const ALLOWED_MIME: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
};

export async function POST(request: Request) {
  if (!assertSameOriginMutation(request)) {
    return NextResponse.json({ error: 'Origin validation failed.' }, { status: 403 });
  }

  const adminSession = await verifyAdminSessionFromCookies();
  if (!adminSession) {
    return NextResponse.json({ error: 'Administrator session required.' }, { status: 401 });
  }

  try {
    const formData = await request.formData();
    const placementRaw = String(formData.get('placement') || '').trim();
    const placement = placementRaw.replace(/[^a-zA-Z0-9_-]/g, '');
    const file = formData.get('file');

    if (!placement || !(file instanceof File)) {
      return NextResponse.json({ error: 'Placement and image file are required.' }, { status: 400 });
    }

    if (file.size <= 0 || file.size > MAX_LOGO_BYTES) {
      return NextResponse.json({ error: 'Logo image must be under 5 MB.' }, { status: 400 });
    }

    const ext = ALLOWED_MIME[file.type] || (file.name.toLowerCase().endsWith('.svg') ? 'svg' : 'png');
    const contentType = file.type && ALLOWED_MIME[file.type] ? file.type : 'image/png';
    const buffer = Buffer.from(await file.arrayBuffer());

    if (isAzureStorageConfigured()) {
      const blobPath = `site-assets/logos/${placement}-${Date.now()}.${ext}`;
      await uploadBufferToAzure(blobPath, buffer, contentType);
      const assetUrl = `/api/admin/logos/asset?path=${encodeURIComponent(blobPath)}`;
      return NextResponse.json({ success: true, imageUrl: assetUrl });
    }

    // Fallback data URL if Azure Storage isn't configured in an environment
    if (buffer.byteLength > 512 * 1024) {
      return NextResponse.json(
        { error: 'Azure Storage is unavailable; logo image fallback requires < 512 KB.' },
        { status: 400 }
      );
    }
    const dataUrl = `data:${contentType};base64,${buffer.toString('base64')}`;
    return NextResponse.json({ success: true, imageUrl: dataUrl });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: msg || 'Logo upload failed.' }, { status: 500 });
  }
}
