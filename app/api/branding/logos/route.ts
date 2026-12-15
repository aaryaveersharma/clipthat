import { NextResponse } from 'next/server';
import { getSupabaseAdminClient } from '@/src/lib/supabase/admin';
import { isLogoPlacement, type BrandLogoConfig, type LogoPlacement } from '@/src/shared/brand-logo';

export const dynamic = 'force-dynamic';

interface LogoConfigRow {
  placement: LogoPlacement;
  image_url: string | null;
  offset_x: number;
  offset_y: number;
  scale: number;
  version: number;
}

export async function GET() {
  try {
    const { data, error } = await getSupabaseAdminClient()
      .from('brand_logo_configs')
      .select('placement,image_url,offset_x,offset_y,scale,version');
    if (error) throw new Error(error.message);

    const configs: Partial<Record<LogoPlacement, BrandLogoConfig>> = {};
    for (const row of (data || []) as LogoConfigRow[]) {
      if (!isLogoPlacement(row.placement)) continue;
      configs[row.placement] = {
        imageUrl: row.image_url,
        offsetX: Number(row.offset_x),
        offsetY: Number(row.offset_y),
        scale: Number(row.scale),
        version: Number(row.version),
      };
    }
    return NextResponse.json({ configs }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('[Brand Logo Config] Unable to load configuration:', error);
    return NextResponse.json({ detail: 'Logo configuration is unavailable.' }, { status: 503 });
  }
}
