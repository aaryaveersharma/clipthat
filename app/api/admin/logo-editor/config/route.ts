import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { verifyAdminSessionFromCookies } from '@/src/lib/admin-session';
import { getSupabaseAdminClient } from '@/src/lib/supabase/admin';
import { assertSameOriginMutation } from '@/src/lib/supabase-store';
import { isLogoPlacement, type BrandLogoConfig, type LogoPlacement } from '@/src/shared/brand-logo';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const BUCKET = 'clipthat-logo-assets';
const ALLOWED_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);

function isAllowedImage(bytes: Uint8Array, contentType: string): boolean {
  if (contentType === 'image/png') {
    return bytes.length >= 8 && bytes.slice(0, 8).join(',') === '137,80,78,71,13,10,26,10';
  }
  if (contentType === 'image/jpeg') {
    return bytes.length >= 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  }
  if (contentType === 'image/webp') {
    return (
      bytes.length >= 12 &&
      String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' &&
      String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP'
    );
  }
  return false;
}

export async function POST(request: Request) {
  if (!assertSameOriginMutation(request)) {
    return NextResponse.json({ detail: 'Invalid request origin.' }, { status: 403 });
  }
  const adminSession = await verifyAdminSessionFromCookies();
  if (!adminSession) {
    return NextResponse.json({ detail: 'Administrator access required.' }, { status: 401 });
  }
  const cookieStore = await cookies();
  if (cookieStore.get('clipthat_logo_editor')?.value !== adminSession.verifiedAt) {
    return NextResponse.json({ detail: 'Open the website from the Admin Panel first.' }, { status: 403 });
  }

  try {
    const form = await request.formData();
    const rawPlacement = String(form.get('placement') || '');
    if (!isLogoPlacement(rawPlacement)) {
      return NextResponse.json({ detail: 'Invalid logo placement.' }, { status: 400 });
    }
    const placement: LogoPlacement = rawPlacement;
    const expectedVersion = Number(form.get('expectedVersion'));
    const offsetX = Number(form.get('offsetX'));
    const offsetY = Number(form.get('offsetY'));
    const scale = Number(form.get('scale'));
    if (
      !Number.isInteger(expectedVersion) ||
      expectedVersion < 1 ||
      !Number.isFinite(offsetX) ||
      !Number.isFinite(offsetY) ||
      Math.abs(offsetX) > 28 ||
      Math.abs(offsetY) > 28 ||
      !Number.isFinite(scale) ||
      scale < 0.65 ||
      scale > 1.5
    ) {
      return NextResponse.json({ detail: 'Logo adjustment values are outside safe limits.' }, { status: 400 });
    }

    let imageUrl: string | undefined;
    const file = form.get('file');
    if (file instanceof File) {
      if (file.size < 1 || file.size > MAX_FILE_BYTES || !ALLOWED_TYPES.has(file.type)) {
        return NextResponse.json(
          { detail: 'Choose a PNG, JPEG, or WebP logo up to 5 MB.' },
          { status: 400 }
        );
      }
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (!isAllowedImage(bytes, file.type)) {
        return NextResponse.json({ detail: 'The uploaded file is not a valid supported image.' }, { status: 400 });
      }
      const extension = file.type === 'image/jpeg' ? 'jpg' : file.type.slice('image/'.length);
      const path = `${placement}/${crypto.randomUUID()}.${extension}`;
      const admin = getSupabaseAdminClient();
      const { error: uploadError } = await admin.storage.from(BUCKET).upload(path, bytes, {
        contentType: file.type,
        cacheControl: '31536000',
        upsert: false,
      });
      if (uploadError) throw new Error(uploadError.message);
      const { data } = admin.storage.from(BUCKET).getPublicUrl(path);
      imageUrl = data.publicUrl;
    }

    const updates = {
      offset_x: offsetX,
      offset_y: offsetY,
      scale,
      ...(imageUrl ? { image_url: imageUrl } : {}),
      version: expectedVersion + 1,
      updated_at: new Date().toISOString(),
    };
    const { data, error } = await getSupabaseAdminClient()
      .from('brand_logo_configs')
      .update(updates)
      .eq('placement', placement)
      .eq('version', expectedVersion)
      .select('placement,image_url,offset_x,offset_y,scale,version')
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) {
      return NextResponse.json(
        { detail: 'This logo was changed in another session. Reload the latest version and try again.' },
        { status: 409 }
      );
    }

    const config: BrandLogoConfig = {
      imageUrl: data.image_url,
      offsetX: Number(data.offset_x),
      offsetY: Number(data.offset_y),
      scale: Number(data.scale),
      version: Number(data.version),
    };
    return NextResponse.json({ config }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('[Brand Logo Config] Unable to save configuration:', error);
    return NextResponse.json(
      { detail: error instanceof Error ? error.message : 'Logo changes could not be saved.' },
      { status: 500 }
    );
  }
}
