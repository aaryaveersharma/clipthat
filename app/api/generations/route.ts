import { NextResponse } from 'next/server';
import {
  getAuthenticatedUserProfile,
  listUserGenerations,
  listUserLedger,
} from '@/src/lib/supabase-store';
import { isSupabaseServerConfigured } from '@/src/lib/supabase/config';

export const dynamic = 'force-dynamic';

export async function GET() {
  if (!isSupabaseServerConfigured()) {
    return NextResponse.json(
      { detail: 'Supabase database is not configured on this server.' },
      { status: 503 }
    );
  }

  const user = await getAuthenticatedUserProfile();
  if (!user) {
    return NextResponse.json({ detail: 'Authentication required.' }, { status: 401 });
  }

  const [generations, ledger] = await Promise.all([
    listUserGenerations(user.id),
    listUserLedger(user.id),
  ]);

  return NextResponse.json({
    generations,
    ledger,
    user,
  });
}
