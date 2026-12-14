import { NextResponse } from 'next/server';
import { getSupabaseAdminClient } from '@/src/lib/supabase/admin';
import { assertSameOriginMutation, normalizeEmail } from '@/src/lib/supabase-store';
import { verifyRecoveryToken } from '@/src/lib/otp-store';

export async function POST(request: Request) {
  if (!assertSameOriginMutation(request)) {
    return NextResponse.json({ error: 'Origin validation failed.' }, { status: 403 });
  }

  try {
    const body = await request.json();
    const rawEmail = typeof body.email === 'string' ? body.email.trim() : '';
    const recoveryToken = typeof body.recoveryToken === 'string' ? body.recoveryToken.trim() : '';
    const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';

    if (!rawEmail || !recoveryToken || !newPassword) {
      return NextResponse.json({ error: 'Missing required reset information.' }, { status: 400 });
    }

    if (newPassword.length < 6) {
      return NextResponse.json(
        { error: 'Password must be at least 6 characters long.' },
        { status: 400 }
      );
    }

    const email = normalizeEmail(rawEmail);
    const isValid = verifyRecoveryToken(email, recoveryToken);
    if (!isValid) {
      return NextResponse.json(
        { error: 'Invalid or expired password reset session. Please request a new verification code.' },
        { status: 401 }
      );
    }

    const admin = getSupabaseAdminClient();
    // Locate the user in profiles or Supabase auth
    const { data: profile } = await admin
      .from('profiles')
      .select('id, email')
      .eq('email', email)
      .maybeSingle();

    let targetUserId = profile?.id;
    if (!targetUserId) {
      const { data: userList } = await admin.auth.admin.listUsers();
      const match = userList?.users?.find((u) => normalizeEmail(u.email || '') === email);
      if (match) targetUserId = match.id;
    }

    if (!targetUserId) {
      return NextResponse.json(
        { error: 'This account is not associated with ClipThat.' },
        { status: 404 }
      );
    }

    const { error: updateErr } = await admin.auth.admin.updateUserById(targetUserId, {
      password: newPassword,
      email_confirm: true,
    });

    if (updateErr) {
      return NextResponse.json(
        { error: updateErr.message || 'Failed to update account password.' },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      message: 'Password updated successfully! You can now log in with your new password.',
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error('[OTP Reset Password Error]:', err);
    return NextResponse.json({ error: msg || 'Internal server error.' }, { status: 500 });
  }
}
