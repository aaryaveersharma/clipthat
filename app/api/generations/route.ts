import { NextResponse } from 'next/server';
import {
  getAuthenticatedUser,
  listUserGenerations,
  listUserLedger,
  toPublicProfile,
} from '@/src/lib/clipthat-store';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const user = getAuthenticatedUser(request);
  if (!user) {
    return NextResponse.json({ detail: 'Authentication required.' }, { status: 401 });
  }
  return NextResponse.json({
    generations: listUserGenerations(user.id),
    ledger: listUserLedger(user.id),
    user: toPublicProfile(user),
  });
}
