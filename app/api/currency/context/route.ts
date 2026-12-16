import { NextResponse } from 'next/server';
import { resolveCurrencyContext } from '@/src/lib/currency';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const ctx = await resolveCurrencyContext(request.headers);
  return NextResponse.json(
    {
      ok: true,
      ...ctx,
    },
    {
      headers: {
        'Cache-Control': 'private, no-store',
      },
    }
  );
}
