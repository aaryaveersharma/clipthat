import crypto from 'node:crypto';
import { getSupabaseAdminClient } from '@/src/lib/supabase/admin';
import { sendOtpEmail } from '@/src/lib/azure-email';
import { normalizeEmail } from '@/src/lib/supabase-store';

export type OtpPurpose = 'signup' | 'recovery';

interface MemoryOtpRecord {
  id: string;
  email: string;
  otpHash: string;
  purpose: OtpPurpose;
  attempts: number;
  maxAttempts: number;
  expiresAt: number;
  verified: boolean;
  metadata?: Record<string, unknown>;
  recoveryToken?: string;
}

// In-memory fallback cache to ensure zero-downtime operation even if DB table is initializing
const memoryOtpCache = new Map<string, MemoryOtpRecord>();

function getCacheKey(email: string, purpose: OtpPurpose): string {
  return `${normalizeEmail(email)}:${purpose}`;
}

function hashOtp(email: string, otp: string, purpose: OtpPurpose): string {
  const secret = process.env.SESSION_SECRET || 'clipthat-otp-secret-key';
  return crypto
    .createHmac('sha256', secret)
    .update(`${normalizeEmail(email)}:${otp}:${purpose}`)
    .digest('hex');
}

export function generateSixDigitOtp(): string {
  return crypto.randomInt(100000, 1000000).toString();
}

/**
 * Generate a cryptographically secure signed recovery token for password reset
 */
export function generateRecoveryToken(email: string): string {
  const secret = process.env.SESSION_SECRET || 'clipthat-recovery-secret-key';
  const timestamp = Date.now();
  const raw = `${normalizeEmail(email)}:${timestamp}:${crypto.randomBytes(16).toString('hex')}`;
  const sig = crypto.createHmac('sha256', secret).update(raw).digest('hex');
  return Buffer.from(`${raw}:${sig}`).toString('base64url');
}

export function verifyRecoveryToken(email: string, token: string): boolean {
  try {
    const decoded = Buffer.from(token, 'base64url').toString('utf8');
    const parts = decoded.split(':');
    if (parts.length < 4) return false;
    const [tokenEmail, timestampStr, nonce, sig] = parts;
    if (normalizeEmail(tokenEmail) !== normalizeEmail(email)) return false;

    const timestamp = parseInt(timestampStr, 10);
    if (isNaN(timestamp) || Date.now() - timestamp > 15 * 60 * 1000) {
      // Expired (15 min)
      return false;
    }

    const secret = process.env.SESSION_SECRET || 'clipthat-recovery-secret-key';
    const expectedRaw = `${normalizeEmail(tokenEmail)}:${timestampStr}:${nonce}`;
    const expectedSig = crypto.createHmac('sha256', secret).update(expectedRaw).digest('hex');
    return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expectedSig));
  } catch {
    return false;
  }
}

/**
 * Request sending an OTP to the given email
 */
export async function createAndSendOtp(params: {
  email: string;
  purpose: OtpPurpose;
  userName?: string;
  metadata?: Record<string, unknown>;
}): Promise<{
  success: boolean;
  error?: string;
  cooldownSeconds?: number;
}> {
  const email = normalizeEmail(params.email);
  const cacheKey = getCacheKey(email, params.purpose);
  const now = Date.now();

  // Check rate limit / cooldown
  const existing = memoryOtpCache.get(cacheKey);
  if (existing && now < existing.expiresAt) {
    const elapsedSeconds = Math.floor((now - (existing.expiresAt - 10 * 60 * 1000)) / 1000);
    if (elapsedSeconds < 45) {
      const waitRemaining = 45 - elapsedSeconds;
      return {
        success: false,
        error: `Please wait ${waitRemaining}s before requesting a new verification code.`,
        cooldownSeconds: waitRemaining,
      };
    }
  }

  const otp = generateSixDigitOtp();
  const otpHash = hashOtp(email, otp, params.purpose);
  const expiresAt = now + 10 * 60 * 1000; // 10 minutes

  const record: MemoryOtpRecord = {
    id: crypto.randomUUID(),
    email,
    otpHash,
    purpose: params.purpose,
    attempts: 0,
    maxAttempts: 5,
    expiresAt,
    verified: false,
    metadata: params.metadata,
  };

  memoryOtpCache.set(cacheKey, record);

  // Best-effort persist in Supabase `email_otps` table if available
  try {
    const admin = getSupabaseAdminClient();
    await admin.from('email_otps').insert({
      id: record.id,
      email,
      otp_hash: otpHash,
      purpose: params.purpose,
      metadata: params.metadata || {},
      attempts: 0,
      max_attempts: 5,
      expires_at: new Date(expiresAt).toISOString(),
      verified: false,
    });
  } catch (err) {
    // Non-fatal, memory cache keeps OTP working
    console.warn('[OtpStore] DB persist optional notice:', err);
  }

  // Deliver OTP via Azure Communication Services
  const emailResult = await sendOtpEmail({
    toEmail: email,
    otpCode: otp,
    purpose: params.purpose,
    userName: params.userName || 'Creator',
    expiresInMinutes: 10,
  });

  if (!emailResult.success) {
    console.error('[OtpStore] Azure email delivery error:', emailResult.error);
    // Return friendly error
    return {
      success: false,
      error: `Could not send verification email: ${emailResult.error || 'delivery error'}`,
    };
  }

  return { success: true, cooldownSeconds: 45 };
}

/**
 * Verify a 6-digit OTP
 */
export async function verifySubmittedOtp(params: {
  email: string;
  otp: string;
  purpose: OtpPurpose;
}): Promise<{
  success: boolean;
  error?: string;
  recoveryToken?: string;
  metadata?: Record<string, unknown>;
}> {
  const email = normalizeEmail(params.email);
  const cleanOtp = params.otp.trim();
  const cacheKey = getCacheKey(email, params.purpose);
  const now = Date.now();

  const record = memoryOtpCache.get(cacheKey);

  if (!record) {
    // Try to load from Supabase if not in memory
    try {
      const admin = getSupabaseAdminClient();
      const { data: dbRow } = await admin
        .from('email_otps')
        .select('*')
        .eq('email', email)
        .eq('purpose', params.purpose)
        .eq('verified', false)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (dbRow) {
        const dbExpires = new Date(dbRow.expires_at).getTime();
        if (now > dbExpires) {
          return { success: false, error: 'Verification code has expired. Please request a new code.' };
        }
        if (dbRow.attempts >= dbRow.max_attempts) {
          return { success: false, error: 'Too many incorrect attempts. Please request a new code.' };
        }

        const candidateHash = hashOtp(email, cleanOtp, params.purpose);
        if (candidateHash !== dbRow.otp_hash) {
          await admin
            .from('email_otps')
            .update({ attempts: (dbRow.attempts || 0) + 1 })
            .eq('id', dbRow.id);
          return { success: false, error: 'Incorrect verification code. Please check your email and try again.' };
        }

        // Verified in DB!
        await admin.from('email_otps').update({ verified: true }).eq('id', dbRow.id);
        const recoveryToken = params.purpose === 'recovery' ? generateRecoveryToken(email) : undefined;
        return { success: true, recoveryToken, metadata: dbRow.metadata };
      }
    } catch {
      // Fall through to memory check
    }

    return {
      success: false,
      error: 'No active verification code found for this email. Please request a new code.',
    };
  }

  if (now > record.expiresAt) {
    memoryOtpCache.delete(cacheKey);
    return {
      success: false,
      error: 'Verification code has expired. Please request a new code.',
    };
  }

  if (record.attempts >= record.maxAttempts) {
    memoryOtpCache.delete(cacheKey);
    return {
      success: false,
      error: 'Too many incorrect attempts. Please request a new code.',
    };
  }

  const candidateHash = hashOtp(email, cleanOtp, params.purpose);
  if (candidateHash !== record.otpHash) {
    record.attempts += 1;
    const remaining = record.maxAttempts - record.attempts;
    return {
      success: false,
      error: `Incorrect verification code. ${remaining > 0 ? `${remaining} attempt(s) remaining.` : 'Please request a new code.'}`,
    };
  }

  // Success!
  record.verified = true;
  const recoveryToken = params.purpose === 'recovery' ? generateRecoveryToken(email) : undefined;
  record.recoveryToken = recoveryToken;

  // Update DB best-effort
  try {
    const admin = getSupabaseAdminClient();
    await admin.from('email_otps').update({ verified: true }).eq('id', record.id);
  } catch {
    // Non-fatal
  }

  return {
    success: true,
    recoveryToken,
    metadata: record.metadata,
  };
}
