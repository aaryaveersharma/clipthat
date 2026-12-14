import crypto from 'node:crypto';
import { cookies } from 'next/headers';
import type { NextResponse } from 'next/server';

export const ADMIN_STEP1_COOKIE = 'clipthat_admin_step1';
export const ADMIN_SESSION_COOKIE = 'clipthat_admin_session';

const STEP1_TTL_SECONDS = 5 * 60;
const SESSION_TTL_SECONDS = 4 * 60 * 60;
const MAX_ATTEMPTS = 5;
const ATTEMPT_WINDOW_MS = 10 * 60 * 1000;
const LOCKOUT_DURATION_MS = 5 * 60 * 1000;

interface RateLimitBucket {
  failures: number[];
  lockedUntilMs: number;
}

const g = globalThis as unknown as {
  __clipthatAdminEphemeralSecret?: string;
  __clipthatAdminRateLimits?: Map<string, RateLimitBucket>;
};

function getRateLimitMap(): Map<string, RateLimitBucket> {
  if (!g.__clipthatAdminRateLimits) {
    g.__clipthatAdminRateLimits = new Map<string, RateLimitBucket>();
  }
  return g.__clipthatAdminRateLimits;
}

function getBaseCookieSecret(): string {
  const configured =
    (process.env.SESSION_SECRET || '').trim() ||
    (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (configured) return configured;

  if (!g.__clipthatAdminEphemeralSecret) {
    g.__clipthatAdminEphemeralSecret = crypto.randomBytes(32).toString('hex');
  }
  return g.__clipthatAdminEphemeralSecret;
}

function getConfiguredAdminCredentials(): { password: string; pin: string } {
  return {
    password: (process.env.CLIPTHAT_ADMIN_PASSWORD || '').trim(),
    pin: (process.env.CLIPTHAT_ADMIN_PIN || '').trim(),
  };
}

export function isAdminAuthConfigured(): boolean {
  const { password, pin } = getConfiguredAdminCredentials();
  return password.length > 0 && pin.length > 0;
}

function getStep1SigningKey(): Buffer | null {
  const { password } = getConfiguredAdminCredentials();
  if (!password) return null;
  return crypto
    .createHash('sha256')
    .update(`${getBaseCookieSecret()}:admin_step1:${password}`, 'utf8')
    .digest();
}

function getSessionSigningKey(): Buffer | null {
  const { password, pin } = getConfiguredAdminCredentials();
  if (!password || !pin) return null;
  return crypto
    .createHash('sha256')
    .update(`${getBaseCookieSecret()}:admin_session:${password}:${pin}`, 'utf8')
    .digest();
}

function timingSafeStringMatch(provided: string, expected: string): boolean {
  if (!provided || !expected) return false;
  const a = crypto.createHash('sha256').update(provided, 'utf8').digest();
  const b = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(a, b);
}

export function verifyAdminStep1Password(passwordInput: string): boolean {
  const { password } = getConfiguredAdminCredentials();
  if (!password) return false;
  return timingSafeStringMatch(passwordInput, password);
}

export function verifyAdminStep2Pin(pinInput: string): boolean {
  const { pin } = getConfiguredAdminCredentials();
  if (!pin) return false;
  return timingSafeStringMatch(pinInput.trim(), pin);
}

function signPayload(payloadObj: Record<string, unknown>, signingKey: Buffer): string {
  const payload = Buffer.from(JSON.stringify(payloadObj), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', signingKey).update(payload, 'utf8').digest('base64url');
  return `${payload}.${sig}`;
}

function verifySignedToken<T extends Record<string, unknown>>(
  rawToken: string | undefined,
  signingKey: Buffer | null
): T | null {
  if (!rawToken || !signingKey) return null;
  const dotIdx = rawToken.indexOf('.');
  if (dotIdx <= 0) return null;

  const payload = rawToken.slice(0, dotIdx);
  const sig = rawToken.slice(dotIdx + 1);
  if (!payload || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', signingKey)
    .update(payload, 'utf8')
    .digest('base64url');

  const sigBuf = Buffer.from(sig, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as T & {
      exp?: number;
    };
    if (!parsed || typeof parsed.exp !== 'number' || parsed.exp <= Date.now()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function getClientIpIdentifier(request: Request): string {
  const xff = (request.headers.get('x-forwarded-for') || '').split(',')[0]?.trim();
  const realIp = (request.headers.get('x-real-ip') || '').trim();
  return xff || realIp || 'local-client';
}

export function checkAdminRateLimit(
  request: Request,
  phase: 'step1' | 'step2'
): { allowed: true } | { allowed: false; retryAfterSec: number } {
  const map = getRateLimitMap();
  const key = `${phase}:${getClientIpIdentifier(request)}`;
  const now = Date.now();
  const bucket = map.get(key);
  if (!bucket) return { allowed: true };

  if (bucket.lockedUntilMs > now) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((bucket.lockedUntilMs - now) / 1000)),
    };
  }

  bucket.failures = bucket.failures.filter((ts) => now - ts <= ATTEMPT_WINDOW_MS);
  if (bucket.failures.length === 0) {
    map.delete(key);
  }
  return { allowed: true };
}

export function recordAdminFailure(
  request: Request,
  phase: 'step1' | 'step2'
): { locked: boolean; retryAfterSec: number; remainingAttempts: number } {
  const map = getRateLimitMap();
  const key = `${phase}:${getClientIpIdentifier(request)}`;
  const now = Date.now();
  const bucket = map.get(key) || { failures: [], lockedUntilMs: 0 };

  bucket.failures = bucket.failures.filter((ts) => now - ts <= ATTEMPT_WINDOW_MS);
  bucket.failures.push(now);

  if (bucket.failures.length >= MAX_ATTEMPTS) {
    bucket.lockedUntilMs = now + LOCKOUT_DURATION_MS;
    bucket.failures = [];
    map.set(key, bucket);
    return {
      locked: true,
      retryAfterSec: Math.ceil(LOCKOUT_DURATION_MS / 1000),
      remainingAttempts: 0,
    };
  }

  map.set(key, bucket);
  return {
    locked: false,
    retryAfterSec: 0,
    remainingAttempts: Math.max(0, MAX_ATTEMPTS - bucket.failures.length),
  };
}

export function clearAdminRateLimit(request: Request, phase: 'step1' | 'step2'): void {
  const key = `${phase}:${getClientIpIdentifier(request)}`;
  getRateLimitMap().delete(key);
}

function buildCookieOptions(request: Request, maxAge: number) {
  const forwardedProto = (request.headers.get('x-forwarded-proto') || '').toLowerCase();
  const isHttps =
    forwardedProto.includes('https') || request.url.toLowerCase().startsWith('https://');
  return {
    httpOnly: true,
    secure: isHttps,
    sameSite: (isHttps ? 'none' : 'lax') as 'none' | 'lax',
    path: '/',
    maxAge,
  };
}

export function setAdminStep1Cookie(
  response: NextResponse,
  request: Request,
  email: string
): void {
  const key = getStep1SigningKey();
  if (!key) return;
  const now = Date.now();
  const token = signPayload(
    {
      type: 'admin_step1',
      email: email.trim().toLowerCase(),
      iat: now,
      exp: now + STEP1_TTL_SECONDS * 1000,
    },
    key
  );
  response.cookies.set(ADMIN_STEP1_COOKIE, token, buildCookieOptions(request, STEP1_TTL_SECONDS));
}

export async function readAdminStep1FromCookies(): Promise<{ email: string } | null> {
  const cookieStore = await cookies();
  const raw = cookieStore.get(ADMIN_STEP1_COOKIE)?.value;
  const parsed = verifySignedToken<{ type?: string; email?: string }>(raw, getStep1SigningKey());
  if (!parsed || parsed.type !== 'admin_step1' || !parsed.email?.trim()) {
    return null;
  }
  return { email: parsed.email.trim().toLowerCase() };
}

export function setAdminSessionCookie(
  response: NextResponse,
  request: Request,
  email: string
): void {
  const key = getSessionSigningKey();
  if (!key) return;
  const now = Date.now();
  const verifiedAt = new Date(now).toISOString();
  const token = signPayload(
    {
      type: 'admin_session',
      email: email.trim().toLowerCase(),
      verifiedAt,
      iat: now,
      exp: now + SESSION_TTL_SECONDS * 1000,
    },
    key
  );
  response.cookies.set(ADMIN_STEP1_COOKIE, '', buildCookieOptions(request, 0));
  response.cookies.set(ADMIN_SESSION_COOKIE, token, buildCookieOptions(request, SESSION_TTL_SECONDS));
}

export function clearAdminStep1Cookie(response: NextResponse, request: Request): void {
  response.cookies.set(ADMIN_STEP1_COOKIE, '', buildCookieOptions(request, 0));
}

export function clearAdminSessionCookies(response: NextResponse, request: Request): void {
  response.cookies.set(ADMIN_STEP1_COOKIE, '', buildCookieOptions(request, 0));
  response.cookies.set(ADMIN_SESSION_COOKIE, '', buildCookieOptions(request, 0));
}

export interface VerifiedAdminSession {
  email: string;
  verifiedAt: string;
}

export async function verifyAdminSessionFromCookies(): Promise<VerifiedAdminSession | null> {
  if (!isAdminAuthConfigured()) return null;
  const cookieStore = await cookies();
  const raw = cookieStore.get(ADMIN_SESSION_COOKIE)?.value;
  const parsed = verifySignedToken<{
    type?: string;
    email?: string;
    verifiedAt?: string;
  }>(raw, getSessionSigningKey());

  if (!parsed || parsed.type !== 'admin_session' || !parsed.email?.trim()) {
    return null;
  }
  return {
    email: parsed.email.trim().toLowerCase(),
    verifiedAt: parsed.verifiedAt || new Date().toISOString(),
  };
}
