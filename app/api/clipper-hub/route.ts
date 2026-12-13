import { NextResponse } from 'next/server';
import {
  CLIPPER_HUB_INITIAL_CREDITS,
  CLIPPER_HUB_MAX_CREDITS,
} from '@/src/shared/clipthat-config';
import {
  assertSameOriginMutation,
  getAuthenticatedUser,
  getClipperHubRecord,
  registerClipperHubPage,
  submitClipperHubPost,
  toPublicProfile,
} from '@/src/lib/clipthat-store';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const user = getAuthenticatedUser(request);
  if (!user) {
    return NextResponse.json({ detail: 'Authentication required.' }, { status: 401 });
  }
  return NextResponse.json({
    hub: getClipperHubRecord(user.id),
    user: toPublicProfile(user),
    rules: {
      initialCredits: CLIPPER_HUB_INITIAL_CREDITS,
      maxCredits: CLIPPER_HUB_MAX_CREDITS,
      automatedSocialVerification: false,
    },
  });
}

export async function POST(request: Request) {
  if (!assertSameOriginMutation(request)) {
    return NextResponse.json({ detail: 'Invalid request origin.' }, { status: 403 });
  }
  const user = getAuthenticatedUser(request);
  if (!user) {
    return NextResponse.json({ detail: 'Authentication required.' }, { status: 401 });
  }

  try {
    const body = (await request.json()) as {
      action?: 'register' | 'submit_post';
      pageName?: string;
      platform?: string;
      handleOrUrl?: string;
      postUrl?: string;
      note?: string;
      hasPromoEndingDeclared?: boolean;
    };

    if (body.action === 'submit_post') {
      const submission = submitClipperHubPost({
        userId: user.id,
        postUrl: String(body.postUrl || ''),
        platform: String(body.platform || ''),
        note: String(body.note || ''),
        hasPromoEndingDeclared: Boolean(body.hasPromoEndingDeclared),
      });
      return NextResponse.json({
        submission,
        hub: getClipperHubRecord(user.id),
        user: toPublicProfile(user),
      });
    }

    const hub = registerClipperHubPage({
      userId: user.id,
      pageName: String(body.pageName || ''),
      platform: String(body.platform || 'YouTube Shorts'),
      handleOrUrl: String(body.handleOrUrl || ''),
    });
    return NextResponse.json({
      hub,
      user: toPublicProfile(user),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to process Clipper Hub request.';
    return NextResponse.json({ detail: msg }, { status: 400 });
  }
}
