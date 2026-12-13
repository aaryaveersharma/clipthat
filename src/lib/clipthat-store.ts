import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  CLIPPER_HUB_INITIAL_CREDITS,
  CLIPPER_HUB_MAX_CREDITS,
  DEFAULT_SUBTITLE_SETTINGS,
  getPostReadyRetentionSeconds,
  MILLITOKENS_PER_TOKEN,
  sanitizeSubtitleSettings,
} from '@/src/shared/clipthat-config';
import type {
  ClipperHubRecord,
  ClipperSubmissionRecord,
  GenerationHistoryRecord,
  PublicUserProfile,
  ShortClipInfo,
  SubtitleCustomization,
  TokenLedgerEntry,
} from '@/src/shared/types';

export interface StoredUserRecord {
  id: string;
  name: string;
  email: string;
  provider: 'email' | 'google';
  passwordHash?: string;
  googleSub?: string | null;
  avatarUrl: string | null;
  purchasedMillitokens: number;
  promoMillitokens: number;
  preferences: {
    defaultShorts: number;
    subtitleSettings: SubtitleCustomization;
  };
  createdAt: string;
  updatedAt: string;
}

interface ClipThatDatabase {
  users: Record<string, StoredUserRecord>;
  ledger: TokenLedgerEntry[];
  generations: Record<string, GenerationHistoryRecord>;
  clipperHub: Record<string, ClipperHubRecord>;
}

const DATA_DIR = path.resolve(/*turbopackIgnore: true*/ process.env.CLIPTHAT_DATA_DIR || '/tmp/clipthat-data');
const DB_FILE = path.join(DATA_DIR, 'store.json');

interface GlobalAuthStore {
  db: ClipThatDatabase;
  loaded: boolean;
  sessionSecret: string;
}

const g = globalThis as unknown as { __clipthatDbStore?: GlobalAuthStore };

function getSessionSecret(): string {
  if (g.__clipthatDbStore?.sessionSecret) return g.__clipthatDbStore.sessionSecret;
  const fromEnv = (process.env.SESSION_SECRET || '').trim();
  if (fromEnv.length >= 16) return fromEnv;
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const secretPath = path.join(DATA_DIR, '.session_secret');
    if (fs.existsSync(secretPath)) {
      const saved = fs.readFileSync(secretPath, 'utf-8').trim();
      if (saved.length >= 32) return saved;
    }
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(secretPath, generated, { encoding: 'utf-8', mode: 0o600 });
    return generated;
  } catch {
    return crypto.randomBytes(32).toString('hex');
  }
}

function emptyDb(): ClipThatDatabase {
  return {
    users: {},
    ledger: [],
    generations: {},
    clipperHub: {},
  };
}

function ensureStoreLoaded(): GlobalAuthStore {
  if (!g.__clipthatDbStore) {
    g.__clipthatDbStore = {
      db: emptyDb(),
      loaded: false,
      sessionSecret: getSessionSecret(),
    };
  }
  if (!g.__clipthatDbStore.loaded) {
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      if (fs.existsSync(DB_FILE)) {
        const raw = fs.readFileSync(DB_FILE, 'utf-8');
        const parsed = JSON.parse(raw) as Partial<ClipThatDatabase>;
        g.__clipthatDbStore.db = {
          users: parsed.users || {},
          ledger: Array.isArray(parsed.ledger) ? parsed.ledger : [],
          generations: parsed.generations || {},
          clipperHub: parsed.clipperHub || {},
        };
      }
    } catch {
      g.__clipthatDbStore.db = emptyDb();
    }
    g.__clipthatDbStore.loaded = true;
  }
  return g.__clipthatDbStore;
}

function persistDb(db: ClipThatDatabase): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmpPath = path.join(DATA_DIR, `store.tmp.${process.pid}.${Date.now()}.json`);
  fs.writeFileSync(tmpPath, JSON.stringify(db, null, 2), 'utf-8');
  fs.renameSync(tmpPath, DB_FILE);
}

export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

function makeAccountKey(provider: 'email' | 'google', email: string): string {
  return `${provider}:${normalizeEmail(email)}`;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export const SESSION_COOKIE_NAME = 'clipthat_session';
const SESSION_TTL_MS = 14 * 24 * 60 * 60 * 1000;

export function createSessionToken(userId: string): string {
  const store = ensureStoreLoaded();
  const payload = {
    uid: userId,
    exp: Date.now() + SESSION_TTL_MS,
    nonce: crypto.randomBytes(8).toString('hex'),
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', store.sessionSecret)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string | undefined | null): string | null {
  if (!token || typeof token !== 'string') return null;
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return null;
  const encoded = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!encoded || !sig) return null;

  const store = ensureStoreLoaded();
  const expectedSig = crypto
    .createHmac('sha256', store.sessionSecret)
    .update(encoded)
    .digest('base64url');

  const a = Buffer.from(sig, 'utf-8');
  const b = Buffer.from(expectedSig, 'utf-8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf-8')) as {
      uid?: string;
      exp?: number;
    };
    if (!parsed.uid || typeof parsed.exp !== 'number' || parsed.exp < Date.now()) {
      return null;
    }
    if (!store.db.users[parsed.uid]) return null;
    return parsed.uid;
  } catch {
    return null;
  }
}

export function extractSessionCookie(request: Request): string | null {
  const cookieHeader = request.headers.get('cookie') || '';
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    const name = part.slice(0, eq).trim();
    if (name === SESSION_COOKIE_NAME) {
      return decodeURIComponent(part.slice(eq + 1).trim());
    }
  }
  return null;
}

export function getAuthenticatedUser(request: Request): StoredUserRecord | null {
  const token = extractSessionCookie(request);
  const uid = verifySessionToken(token);
  if (!uid) return null;
  const store = ensureStoreLoaded();
  return store.db.users[uid] || null;
}

export function assertSameOriginMutation(request: Request): boolean {
  const origin = request.headers.get('origin');
  if (!origin) return true; // Non-browser curl / same-origin server request
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const expectedHost = (
      request.headers.get('x-forwarded-host') ||
      request.headers.get('host') ||
      ''
    )
      .split(',')[0]
      .trim()
      .toLowerCase();
    if (!expectedHost || originHost === expectedHost) return true;
    const appUrl = (process.env.APP_URL || '').trim();
    if (appUrl) {
      const appHost = new URL(appUrl).host.toLowerCase();
      if (originHost === appHost || originHost === `www.${appHost}`) return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function toPublicProfile(user: StoredUserRecord): PublicUserProfile {
  const store = ensureStoreLoaded();
  const hub = store.db.clipperHub[user.id];
  const totalMillitokens = user.purchasedMillitokens + user.promoMillitokens;
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    provider: user.provider,
    avatarUrl: user.avatarUrl,
    purchasedTokens: Number((user.purchasedMillitokens / MILLITOKENS_PER_TOKEN).toFixed(3)),
    promoCredits: Number((user.promoMillitokens / MILLITOKENS_PER_TOKEN).toFixed(3)),
    totalTokens: Number((totalMillitokens / MILLITOKENS_PER_TOKEN).toFixed(3)),
    purchasedMillitokens: user.purchasedMillitokens,
    promoMillitokens: user.promoMillitokens,
    totalMillitokens,
    preferences: user.preferences,
    clipperHub: {
      registered: Boolean(hub),
      pageName: hub?.pageName || null,
      platform: hub?.platform || null,
      handleOrUrl: hub?.handleOrUrl || null,
      hubToken: hub?.hubToken || null,
      status: hub?.status || null,
      totalPromoAwarded: hub?.totalPromoAwarded || 0,
      maxPromoAllowance: CLIPPER_HUB_MAX_CREDITS,
      submissionsCount: hub?.submissions?.length || 0,
    },
    createdAt: user.createdAt,
  };
}

export function registerEmailUser(params: {
  name: string;
  email: string;
  password: string;
}): StoredUserRecord {
  const store = ensureStoreLoaded();
  const cleanEmail = normalizeEmail(params.email);
  const cleanName = params.name.trim();
  if (!cleanName || cleanName.length < 2) {
    throw new Error('Please enter your name (at least 2 characters).');
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error('Please enter a valid email address.');
  }
  if (params.password.length < 6) {
    throw new Error('Password must be at least 6 characters.');
  }

  const key = makeAccountKey('email', cleanEmail);
  const existing = Object.values(store.db.users).find(
    (u) => makeAccountKey(u.provider, u.email) === key
  );
  if (existing) {
    throw new Error('An email account with this address already exists. Please log in instead.');
  }

  const now = new Date().toISOString();
  const user: StoredUserRecord = {
    id: crypto.randomUUID(),
    name: cleanName.slice(0, 80),
    email: cleanEmail,
    provider: 'email',
    passwordHash: hashPassword(params.password),
    googleSub: null,
    avatarUrl: null,
    purchasedMillitokens: 0,
    promoMillitokens: 0,
    preferences: {
      defaultShorts: 5,
      subtitleSettings: { ...DEFAULT_SUBTITLE_SETTINGS },
    },
    createdAt: now,
    updatedAt: now,
  };

  store.db.users[user.id] = user;
  persistDb(store.db);
  return user;
}

export function loginEmailUser(params: {
  email: string;
  password: string;
}): StoredUserRecord {
  const store = ensureStoreLoaded();
  const cleanEmail = normalizeEmail(params.email);
  if (!cleanEmail || !params.password) {
    throw new Error('Email and password are required.');
  }
  const key = makeAccountKey('email', cleanEmail);
  const user = Object.values(store.db.users).find(
    (u) => makeAccountKey(u.provider, u.email) === key
  );
  if (!user || !user.passwordHash || !verifyPassword(params.password, user.passwordHash)) {
    throw new Error('Incorrect email or password.');
  }
  user.updatedAt = new Date().toISOString();
  persistDb(store.db);
  return user;
}

export function upsertGoogleUser(params: {
  googleSub: string;
  email: string;
  name: string;
  avatarUrl: string | null;
}): StoredUserRecord {
  const store = ensureStoreLoaded();
  const cleanEmail = normalizeEmail(params.email);
  const existingBySub = Object.values(store.db.users).find(
    (u) => u.provider === 'google' && u.googleSub === params.googleSub
  );
  const existingByGoogleEmail =
    existingBySub ||
    Object.values(store.db.users).find(
      (u) => u.provider === 'google' && normalizeEmail(u.email) === cleanEmail
    );

  const now = new Date().toISOString();
  if (existingByGoogleEmail) {
    existingByGoogleEmail.name = params.name.trim() || existingByGoogleEmail.name;
    existingByGoogleEmail.avatarUrl = params.avatarUrl || existingByGoogleEmail.avatarUrl;
    existingByGoogleEmail.googleSub = params.googleSub;
    existingByGoogleEmail.updatedAt = now;
    persistDb(store.db);
    return existingByGoogleEmail;
  }

  const user: StoredUserRecord = {
    id: crypto.randomUUID(),
    name: params.name.trim() || cleanEmail.split('@')[0] || 'Creator',
    email: cleanEmail,
    provider: 'google',
    googleSub: params.googleSub,
    avatarUrl: params.avatarUrl,
    purchasedMillitokens: 0,
    promoMillitokens: 0,
    preferences: {
      defaultShorts: 5,
      subtitleSettings: { ...DEFAULT_SUBTITLE_SETTINGS },
    },
    createdAt: now,
    updatedAt: now,
  };
  store.db.users[user.id] = user;
  persistDb(store.db);
  return user;
}

export function updateUserPreferences(
  userId: string,
  params: {
    name?: string;
    defaultShorts?: number;
    subtitleSettings?: Partial<SubtitleCustomization>;
  }
): StoredUserRecord {
  const store = ensureStoreLoaded();
  const user = store.db.users[userId];
  if (!user) throw new Error('Account not found.');

  if (typeof params.name === 'string' && params.name.trim().length >= 2) {
    user.name = params.name.trim().slice(0, 80);
  }
  if (typeof params.defaultShorts === 'number' && Number.isFinite(params.defaultShorts)) {
    user.preferences.defaultShorts = Math.max(1, Math.min(5, Math.round(params.defaultShorts)));
  }
  if (params.subtitleSettings) {
    user.preferences.subtitleSettings = sanitizeSubtitleSettings({
      ...user.preferences.subtitleSettings,
      ...params.subtitleSettings,
    });
  }
  user.updatedAt = new Date().toISOString();
  persistDb(store.db);
  return user;
}

export function deductTokensAtomic(params: {
  userId: string;
  jobId: string;
  costMillitokens: number;
  note: string;
}): { ok: boolean; alreadyDeducted: boolean; balanceMillitokens: number } {
  const store = ensureStoreLoaded();
  const user = store.db.users[params.userId];
  if (!user) {
    return { ok: false, alreadyDeducted: false, balanceMillitokens: 0 };
  }

  const existing = store.db.ledger.find(
    (e) =>
      e.userId === params.userId &&
      e.jobId === params.jobId &&
      e.kind === 'generation_deduct'
  );
  if (existing) {
    return {
      ok: true,
      alreadyDeducted: true,
      balanceMillitokens: user.purchasedMillitokens + user.promoMillitokens,
    };
  }

  const totalAvailable = user.purchasedMillitokens + user.promoMillitokens;
  if (totalAvailable < params.costMillitokens) {
    return { ok: false, alreadyDeducted: false, balanceMillitokens: totalAvailable };
  }

  // Spend promotional credits first, preserving purchased tokens as long as possible
  let remainingCost = params.costMillitokens;
  const fromPromo = Math.min(user.promoMillitokens, remainingCost);
  user.promoMillitokens -= fromPromo;
  remainingCost -= fromPromo;
  user.purchasedMillitokens = Math.max(0, user.purchasedMillitokens - remainingCost);
  user.updatedAt = new Date().toISOString();

  const balanceAfter = user.purchasedMillitokens + user.promoMillitokens;
  store.db.ledger.push({
    id: crypto.randomUUID(),
    userId: params.userId,
    jobId: params.jobId,
    kind: 'generation_deduct',
    deltaMillitokens: -params.costMillitokens,
    balanceAfterMillitokens: balanceAfter,
    note: params.note,
    createdAt: new Date().toISOString(),
  });
  persistDb(store.db);
  return { ok: true, alreadyDeducted: false, balanceMillitokens: balanceAfter };
}

export function refundTokensForJob(params: {
  userId: string;
  jobId: string;
  ratio: number;
  reason: string;
}): { refundedMillitokens: number; alreadyRefunded: boolean } {
  const clampedRatio = Math.max(0, Math.min(1, params.ratio));
  if (clampedRatio <= 0) return { refundedMillitokens: 0, alreadyRefunded: false };

  const store = ensureStoreLoaded();
  const user = store.db.users[params.userId];
  if (!user) return { refundedMillitokens: 0, alreadyRefunded: false };

  const existingRefund = store.db.ledger.find(
    (e) =>
      e.userId === params.userId &&
      e.jobId === params.jobId &&
      e.kind === 'generation_refund'
  );
  if (existingRefund) {
    return {
      refundedMillitokens: existingRefund.deltaMillitokens,
      alreadyRefunded: true,
    };
  }

  const deductEntry = store.db.ledger.find(
    (e) =>
      e.userId === params.userId &&
      e.jobId === params.jobId &&
      e.kind === 'generation_deduct'
  );
  if (!deductEntry) return { refundedMillitokens: 0, alreadyRefunded: false };

  const chargedMillitokens = Math.abs(deductEntry.deltaMillitokens);
  const refundAmount = Math.round(chargedMillitokens * clampedRatio);
  if (refundAmount <= 0) return { refundedMillitokens: 0, alreadyRefunded: false };

  user.purchasedMillitokens += refundAmount;
  user.updatedAt = new Date().toISOString();

  const gen = store.db.generations[params.jobId];
  if (gen && gen.userId === params.userId) {
    gen.tokensRefundedMillitokens = refundAmount;
  }

  const balanceAfter = user.purchasedMillitokens + user.promoMillitokens;
  store.db.ledger.push({
    id: crypto.randomUUID(),
    userId: params.userId,
    jobId: params.jobId,
    kind: 'generation_refund',
    deltaMillitokens: refundAmount,
    balanceAfterMillitokens: balanceAfter,
    note: params.reason,
    createdAt: new Date().toISOString(),
  });
  persistDb(store.db);
  return { refundedMillitokens: refundAmount, alreadyRefunded: false };
}

export function createGenerationRecord(params: {
  jobId: string;
  userId: string;
  youtubeUrl: string;
  requestedShorts: number;
  tokensChargedMillitokens: number;
  subtitleSettings: SubtitleCustomization;
  message: string;
}): GenerationHistoryRecord {
  const store = ensureStoreLoaded();
  const record: GenerationHistoryRecord = {
    jobId: params.jobId,
    userId: params.userId,
    youtubeUrl: params.youtubeUrl,
    requestedShorts: params.requestedShorts,
    generatedShorts: 0,
    tokensChargedMillitokens: params.tokensChargedMillitokens,
    tokensRefundedMillitokens: 0,
    subtitleSettings: params.subtitleSettings,
    status: 'processing',
    stage: 'ecs_provisioning',
    message: params.message,
    clips: [],
    zipReady: false,
    createdAt: new Date().toISOString(),
    readyAt: null,
    expiresAt: null,
    expiredAt: null,
    retentionSeconds: getPostReadyRetentionSeconds(),
  };
  store.db.generations[params.jobId] = record;
  persistDb(store.db);
  return record;
}

export function updateGenerationRecord(
  jobId: string,
  patch: Partial<{
    status: GenerationHistoryRecord['status'];
    stage: string;
    message: string;
    generatedShorts: number;
    clips: ShortClipInfo[];
    zipReady: boolean;
    readyAt: string | null;
    expiresAt: string | null;
    expiredAt: string | null;
    tokensRefundedMillitokens: number;
  }>
): GenerationHistoryRecord | null {
  const store = ensureStoreLoaded();
  const existing = store.db.generations[jobId];
  if (!existing) return null;

  Object.assign(existing, patch);
  persistDb(store.db);
  return existing;
}

export function getGenerationRecord(jobId: string): GenerationHistoryRecord | null {
  const store = ensureStoreLoaded();
  return store.db.generations[jobId] || null;
}

export function listUserGenerations(userId: string): GenerationHistoryRecord[] {
  const store = ensureStoreLoaded();
  const retentionSeconds = getPostReadyRetentionSeconds();
  const nowMs = Date.now();
  let dirty = false;

  const list = Object.values(store.db.generations)
    .filter((gItem) => gItem.userId === userId)
    .map((gItem) => {
      if (gItem.status === 'completed' && gItem.expiresAt) {
        const expMs = Date.parse(gItem.expiresAt);
        if (Number.isFinite(expMs) && nowMs >= expMs) {
          gItem.status = 'expired';
          gItem.stage = 'wiped';
          gItem.zipReady = false;
          gItem.expiredAt = gItem.expiredAt || new Date().toISOString();
          gItem.message = `Temporary 5-minute (${retentionSeconds}s) download window expired and files were removed.`;
          dirty = true;
        }
      }
      return gItem;
    })
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

  if (dirty) persistDb(store.db);
  return list;
}

export function listUserLedger(userId: string): TokenLedgerEntry[] {
  const store = ensureStoreLoaded();
  return store.db.ledger
    .filter((e) => e.userId === userId)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

export function getClipperHubRecord(userId: string): ClipperHubRecord | null {
  const store = ensureStoreLoaded();
  return store.db.clipperHub[userId] || null;
}

export function registerClipperHubPage(params: {
  userId: string;
  pageName: string;
  platform: string;
  handleOrUrl: string;
}): ClipperHubRecord {
  const store = ensureStoreLoaded();
  const user = store.db.users[params.userId];
  if (!user) throw new Error('Account not found.');

  const existing = store.db.clipperHub[params.userId];
  if (existing) {
    throw new Error('Your account is already registered in Clipper Hub.');
  }

  const cleanPageName = params.pageName.trim();
  const cleanPlatform = params.platform.trim();
  const cleanHandle = params.handleOrUrl.trim();
  if (cleanPageName.length < 2) throw new Error('Please enter your clipping page name.');
  if (cleanHandle.length < 3) throw new Error('Please enter your clipping page handle or URL.');

  const hubToken = `CH-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const initialMilli = CLIPPER_HUB_INITIAL_CREDITS * MILLITOKENS_PER_TOKEN;

  const hub: ClipperHubRecord = {
    userId: params.userId,
    pageName: cleanPageName.slice(0, 80),
    platform: cleanPlatform.slice(0, 40) || 'YouTube Shorts',
    handleOrUrl: cleanHandle.slice(0, 160),
    hubToken,
    status: 'active',
    initialPromoGranted: true,
    totalPromoAwarded: CLIPPER_HUB_INITIAL_CREDITS,
    submissions: [],
    registeredAt: new Date().toISOString(),
  };

  store.db.clipperHub[params.userId] = hub;
  user.promoMillitokens += initialMilli;
  user.updatedAt = new Date().toISOString();

  store.db.ledger.push({
    id: crypto.randomUUID(),
    userId: params.userId,
    jobId: null,
    kind: 'promo_grant',
    deltaMillitokens: initialMilli,
    balanceAfterMillitokens: user.purchasedMillitokens + user.promoMillitokens,
    note: `Clipper Hub starter allocation (${CLIPPER_HUB_INITIAL_CREDITS} credit for ${hub.pageName})`,
    createdAt: new Date().toISOString(),
  });

  persistDb(store.db);
  return hub;
}

export function submitClipperHubPost(params: {
  userId: string;
  postUrl: string;
  platform: string;
  note?: string;
  hasPromoEndingDeclared: boolean;
}): ClipperSubmissionRecord {
  const store = ensureStoreLoaded();
  const hub = store.db.clipperHub[params.userId];
  if (!hub) {
    throw new Error('Register your clipping page first before submitting a post.');
  }
  if (hub.status === 'revoked') {
    throw new Error('Clipper Hub membership is currently revoked.');
  }

  let parsed: URL;
  try {
    parsed = new URL(params.postUrl.trim());
  } catch {
    throw new Error('Please enter a valid public post URL (starting with https://).');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Post URL must use http or https.');
  }
  if (!params.hasPromoEndingDeclared) {
    throw new Error(
      'Please confirm the published video includes the required ClipThat promotional ending.'
    );
  }

  const normalizedUrl = parsed.toString();
  if (hub.submissions.some((s) => s.postUrl === normalizedUrl)) {
    throw new Error('This public post URL has already been submitted.');
  }

  const record: ClipperSubmissionRecord = {
    id: crypto.randomUUID(),
    postUrl: normalizedUrl,
    platform: params.platform.trim().slice(0, 40) || hub.platform,
    note: (params.note || '').trim().slice(0, 200),
    hasPromoEndingDeclared: true,
    // Social platform verification APIs are not connected yet — never auto-award up to 50 credits falsely
    status: 'pending_manual_verification',
    creditsAwarded: 0,
    submittedAt: new Date().toISOString(),
  };

  hub.submissions.unshift(record);
  persistDb(store.db);
  return record;
}
