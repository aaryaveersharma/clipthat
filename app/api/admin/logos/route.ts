import { NextResponse } from 'next/server';
import { verifyAdminSessionFromCookies } from '@/src/lib/admin-session';
import { assertSameOriginMutation } from '@/src/lib/supabase-store';
import {
  deleteStoredLogoConfig,
  listStoredLogoConfigs,
  saveStoredLogoConfig,
} from '@/src/lib/logo-config';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const configs = await listStoredLogoConfigs();
    return NextResponse.json(
      { configs },
      {
        headers: {
          'Cache-Control': 'no-store',
        },
      }
    );
  } catch {
    return NextResponse.json({ configs: [] });
  }
}

export async function POST(request: Request) {
  if (!assertSameOriginMutation(request)) {
    return NextResponse.json({ error: 'Origin validation failed.' }, { status: 403 });
  }

  const adminSession = await verifyAdminSessionFromCookies();
  if (!adminSession) {
    return NextResponse.json({ error: 'Administrator session required.' }, { status: 401 });
  }

  try {
    const body = (await request.json()) as Record<string, unknown>;
    const placement = typeof body.placement === 'string' ? body.placement.trim().slice(0, 80) : '';
    const imageUrl = typeof body.imageUrl === 'string' ? body.imageUrl.trim() : '';

    if (!placement || !/^[a-z0-9_-]+$/i.test(placement)) {
      return NextResponse.json({ error: 'Valid logo placement identifier is required.' }, { status: 400 });
    }
    if (!imageUrl) {
      return NextResponse.json({ error: 'Logo imageUrl is required.' }, { status: 400 });
    }

    const saved = await saveStoredLogoConfig({
      placement,
      image_url: imageUrl,
      width_px: Number(body.widthPx) || 160,
      height_px: Number(body.heightPx) || 48,
      position_x: Number(body.positionX) || 0,
      position_y: Number(body.positionY) || 0,
      scale: Number(body.scale) || 1.0,
    });

    return NextResponse.json({ success: true, config: saved });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: msg || 'Failed to save logo configuration.' }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  if (!assertSameOriginMutation(request)) {
    return NextResponse.json({ error: 'Origin validation failed.' }, { status: 403 });
  }

  const adminSession = await verifyAdminSessionFromCookies();
  if (!adminSession) {
    return NextResponse.json({ error: 'Administrator session required.' }, { status: 401 });
  }

  try {
    const url = new URL(request.url);
    const placement = (url.searchParams.get('placement') || '').trim();
    if (!placement) {
      return NextResponse.json({ error: 'Placement is required.' }, { status: 400 });
    }
    await deleteStoredLogoConfig(placement);
    return NextResponse.json({ success: true, placement });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: msg || 'Failed to reset logo configuration.' }, { status: 500 });
  }
}
