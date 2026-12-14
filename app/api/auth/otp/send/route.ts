import { NextResponse } from 'next/server';
import { getSupabaseAdminClient } from '@/src/lib/supabase/admin';
import { assertSameOriginMutation, normalizeEmail } from '@/src/lib/supabase-store';
import { createAndSendOtp, type OtpPurpose } from '@/src/lib/otp-store';

export async function POST(request: Request) {
  if (!assertSameOriginMutation(request)) {
    return NextResponse.json({ error: 'Origin validation failed.' }, { status: 403 });
  }

  try {
    const body = await request.json();
    const rawEmail = typeof body.email === 'string' ? body.email.trim() : '';
    const purpose = body.purpose as OtpPurpose;
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';

    if (!rawEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
      return NextResponse.json({ error: 'Please enter a valid email address.' }, { status: 400 });
    }

    if (purpose !== 'signup' && purpose !== 'recovery') {
      return NextResponse.json({ error: 'Invalid verification purpose.' }, { status: 400 });
    }

    const email = normalizeEmail(rawEmail);
    const admin = getSupabaseAdminClient();

    // Check if account already exists
    const { data: existingProfile } = await admin
      .from('profiles')
      .select('id, email, name')
      .eq('email', email)
      .maybeSingle();

    if (purpose === 'signup') {
      if (existingProfile) {
        return NextResponse.json(
          { error: 'An account with this email already exists. Please log in.' },
          { status: 409 }
        );
      }
      if (!password || password.length < 6) {
        return NextResponse.json(
          { error: 'Password must be at least 6 characters long.' },
          { status: 400 }
        );
      }
    } else if (purpose === 'recovery') {
      if (!existingProfile) {
        // Exact wording required by Part 10: "This account is not associated with ClipThat."
        return NextResponse.json(
          { error: 'This account is not associated with ClipThat.' },
          { status: 404 }
        );
      }
    }

    const sendResult = await createAndSendOtp({
      email,
      purpose,
      userName: name || existingProfile?.name || 'Creator',
      metadata: purpose === 'signup' ? { name: name || 'Creator', password } : undefined,
    });

    if (!sendResult.success) {
      return NextResponse.json(
        { error: sendResult.error || 'Failed to send verification code.' },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      email,
      purpose,
      cooldownSeconds: sendResult.cooldownSeconds || 45,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error('[OTP Send Route Error]:', err);
    return NextResponse.json({ error: msg || 'Internal server error.' }, { status: 500 });
  }
}
