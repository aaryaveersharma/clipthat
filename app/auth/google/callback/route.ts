import { handleGoogleOAuthCallback } from '@/src/lib/google-oauth';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  return handleGoogleOAuthCallback(request);
}
