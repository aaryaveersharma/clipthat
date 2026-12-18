import { NextResponse } from 'next/server';
import { authorizeAdminRoute } from '@/src/lib/admin-auth-http';
import {
  getDefaultCaptionSelectionPage,
  setDefaultCaptionSelectionPage,
} from '@/src/lib/supabase-store';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const auth = await authorizeAdminRoute(request, false);
  if ('errorResponse' in auth) return auth.errorResponse;

  const defaultCaptionPage = await getDefaultCaptionSelectionPage();
  return NextResponse.json({ defaultCaptionPage });
}

export async function PATCH(request: Request) {
  const auth = await authorizeAdminRoute(request, true);
  if ('errorResponse' in auth) return auth.errorResponse;

  try {
    const body = (await request.json()) as { defaultCaptionPage?: number };
    if (body.defaultCaptionPage !== 1 && body.defaultCaptionPage !== 2) {
      return NextResponse.json(
        { detail: 'Default caption page must be 1 or 2.' },
        { status: 400 }
      );
    }

    const updated = await setDefaultCaptionSelectionPage({
      adminId: null,
      adminEmail: auth.adminSession.email,
      page: body.defaultCaptionPage,
    });

    return NextResponse.json({ ok: true, defaultCaptionPage: updated });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to save admin setting.';
    return NextResponse.json({ detail: msg }, { status: 400 });
  }
}
