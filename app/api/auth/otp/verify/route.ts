import { NextResponse } from 'next/server';
import { getSupabaseAdminClient } from '@/src/lib/supabase/admin';
import {
  assertSameOriginMutation,
  ensureProfileForAuthUser,
  normalizeEmail,
} from '@/src/lib/supabase-store';
import { verifySubmittedOtp, type OtpPurpose } from '@/src/lib/otp-store';

export async function POST(request: Request) {
  if (!assertSameOriginMutation(request)) {
    return NextResponse.json({ error: 'Origin validation failed.' }, { status: 403 });
  }

  try {
    const body = await request.json();
    const rawEmail = typeof body.email === 'string' ? body.email.trim() : '';
    const otp = typeof body.otp === 'string' ? body.otp.trim() : '';
    const purpose = body.purpose as OtpPurpose;
    const password = typeof body.password === 'string' ? body.password : '';
    const name = typeof body.name === 'string' ? body.name.trim() : '';

    if (!rawEmail || !otp || otp.length !== 6) {
      return NextResponse.json(
        { error: 'Please enter the complete 6-digit verification code.' },
        { status: 400 }
      );
    }

    if (purpose !== 'signup' && purpose !== 'recovery') {
      return NextResponse.json({ error: 'Invalid verification purpose.' }, { status: 400 });
    }

    const email = normalizeEmail(rawEmail);
    const verification = await verifySubmittedOtp({ email, otp, purpose });

    if (!verification.success) {
      return NextResponse.json({ error: verification.error || 'Verification failed.' }, { status: 400 });
    }

    if (purpose === 'signup') {
      const finalPassword = password || (verification.metadata?.password as string);
      const finalName = name || (verification.metadata?.name as string) || 'Creator';

      if (!finalPassword) {
        return NextResponse.json(
          { error: 'Password is required to complete registration.' },
          { status: 400 }
        );
      }

      const admin = getSupabaseAdminClient();

      // Check if user already exists
      const { data: existingUserList } = await admin.auth.admin.listUsers();
      const alreadyUser = existingUserList?.users?.find(
        (u) => normalizeEmail(u.email || '') === email
      );

      let authUserId: string;

      if (alreadyUser) {
        authUserId = alreadyUser.id;
        // Update user confirmed state and password
        await admin.auth.admin.updateUserById(authUserId, {
          email_confirm: true,
          password: finalPassword,
          user_metadata: { name: finalName },
        });
      } else {
        const { data: created, error: createErr } = await admin.auth.admin.createUser({
          email,
          password: finalPassword,
          email_confirm: true,
          user_metadata: { name: finalName },
        });

        if (createErr || !created.user) {
          return NextResponse.json(
            { error: createErr?.message || 'Failed to initialize user account.' },
            { status: 500 }
          );
        }
        authUserId = created.user.id;
      }

      // Ensure profile in Supabase
      const { data: authUserData } = await admin.auth.admin.getUserById(authUserId);
      if (authUserData.user) {
        await ensureProfileForAuthUser(authUserData.user);
      }

      return NextResponse.json({
        success: true,
        verified: true,
        purpose: 'signup',
        email,
        message: 'Email successfully verified! Your account is ready.',
      });
    }

    // Password recovery
    return NextResponse.json({
      success: true,
      verified: true,
      purpose: 'recovery',
      email,
      recoveryToken: verification.recoveryToken,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error('[OTP Verify Route Error]:', err);
    return NextResponse.json({ error: msg || 'Internal server error.' }, { status: 500 });
  }
}
