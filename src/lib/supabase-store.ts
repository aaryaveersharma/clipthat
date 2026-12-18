import crypto from 'node:crypto';
import type { User } from '@supabase/supabase-js';
import {
  DEFAULT_MAX_VIDEO_DURATION_SEC,
  DEFAULT_SUBTITLE_SETTINGS,
  formatDurationLimitLabel,
  getPostReadyRetentionSeconds,
  isReferralRewardsEnabled,
  MILLITOKENS_PER_TOKEN,
  REFERRAL_MAX_TOKENS,
  sanitizeCaptionSelectionPage,
  sanitizeSubtitleSettings,
  sanitizeVideoDurationLimitSec,
} from '@/src/shared/clipthat-config';
import { getSupabaseAdminClient } from '@/src/lib/supabase/admin';
import {
  createSupabaseServerClient,
  type PendingSupabaseCookie,
} from '@/src/lib/supabase/server';
import type {
  AdminAuditLogEntry,
  AdminOverviewStats,
  AdminUserSummary,
  CaptionSelectionPage,
  ClipperWaitlistEntry,
  GenerationHistoryRecord,
  PublicUserProfile,
  ReferralActivityItem,
  ShortClipInfo,
  SubtitleCustomization,
  TokenLedgerEntry,
  UserRole,
  VoucherRecord,
  VoucherRedemptionView,
} from '@/src/shared/types';

export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

export function assertSameOriginMutation(request: Request): boolean {
  const origin = request.headers.get('origin');
  if (!origin) return true;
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

interface ProfileRow {
  id: string;
  email: string;
  name: string;
  provider: 'email' | 'google';
  avatar_url: string | null;
  role: UserRole;
  purchased_millitokens: number;
  promo_millitokens: number;
  total_purchased_millitokens: number;
  total_used_millitokens: number;
  referral_code: string;
  referred_by_user_id: string | null;
  default_shorts: number;
  subtitle_settings: Partial<SubtitleCustomization> | null;
  preferences_configured?: boolean | null;
  max_video_duration_sec?: number | null;
  last_active_at: string | null;
  created_at: string;
  updated_at: string;
}

interface WaitlistRow {
  id: string;
  user_id: string | null;
  email: string;
  name: string;
  page_name: string;
  platform: string;
  handle_or_url: string;
  status: 'waitlisted' | 'invited' | 'archived';
  created_at: string;
}

function generateLocalReferralCandidate(): string {
  return `CT-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

export async function ensureProfileForAuthUser(authUser: User): Promise<ProfileRow> {
  const admin = getSupabaseAdminClient();
  const { data: existing, error: fetchErr } = await admin
    .from('profiles')
    .select('*')
    .eq('id', authUser.id)
    .maybeSingle();

  if (fetchErr) {
    throw new Error(`Unable to load user profile: ${fetchErr.message}`);
  }
  if (existing) {
    return existing as ProfileRow;
  }

  const email = normalizeEmail(authUser.email || '');
  const meta = (authUser.user_metadata || {}) as Record<string, unknown>;
  const appMeta = (authUser.app_metadata || {}) as Record<string, unknown>;
  const rawName = String(meta.name || meta.full_name || email.split('@')[0] || 'Creator').trim();
  const provider: 'email' | 'google' =
    appMeta.provider === 'google' ? 'google' : 'email';
  const avatarUrl =
    typeof meta.avatar_url === 'string'
      ? meta.avatar_url
      : typeof meta.picture === 'string'
        ? meta.picture
        : null;

  const insertPayload = {
    id: authUser.id,
    email,
    name: rawName.slice(0, 80) || 'Creator',
    provider,
    avatar_url: avatarUrl,
    referral_code: generateLocalReferralCandidate(),
    last_active_at: new Date().toISOString(),
  };

  const { data: inserted, error: insertErr } = await admin
    .from('profiles')
    .insert(insertPayload)
    .select('*')
    .single();

  if (!insertErr && inserted) {
    return inserted as ProfileRow;
  }

  // Handle unique key collision (trigger created row concurrently or stale orphan profile exists with same email)
  if (insertErr?.code === '23505') {
    const { data: concurrentRow } = await admin
      .from('profiles')
      .select('*')
      .eq('id', authUser.id)
      .maybeSingle();
    if (concurrentRow) {
      return concurrentRow as ProfileRow;
    }

    if (email) {
      const { data: conflictByEmail } = await admin
        .from('profiles')
        .select('*')
        .ilike('email', email)
        .maybeSingle();

      if (conflictByEmail && String(conflictByEmail.id) !== authUser.id) {
        const { data: authLookup } = await admin.auth.admin.getUserById(String(conflictByEmail.id));
        if (!authLookup?.user) {
          await admin.from('profiles').delete().eq('id', String(conflictByEmail.id));
          const { data: retried, error: retryErr } = await admin
            .from('profiles')
            .insert({ ...insertPayload, referral_code: generateLocalReferralCandidate() })
            .select('*')
            .single();
          if (!retryErr && retried) {
            return retried as ProfileRow;
          }
        }
      }
    }
  }

  throw new Error(insertErr?.message || 'Unable to provision user profile.');
}

function hasNonDefaultCustomization(row: ProfileRow): boolean {
  if (Number(row.default_shorts || 5) !== 5) {
    return true;
  }
  const subs = sanitizeSubtitleSettings(row.subtitle_settings || DEFAULT_SUBTITLE_SETTINGS);
  return (
    subs.fontFamily !== DEFAULT_SUBTITLE_SETTINGS.fontFamily ||
    subs.textColor !== DEFAULT_SUBTITLE_SETTINGS.textColor ||
    subs.outlineColor !== DEFAULT_SUBTITLE_SETTINGS.outlineColor ||
    subs.position !== DEFAULT_SUBTITLE_SETTINGS.position ||
    subs.size !== DEFAULT_SUBTITLE_SETTINGS.size ||
    subs.bgBox !== DEFAULT_SUBTITLE_SETTINGS.bgBox
  );
}

function mapProfileToPublic(
  row: ProfileRow,
  waitlist: WaitlistRow | null,
  generationCount = 0
): PublicUserProfile {
  const purchasedMilli = Number(row.purchased_millitokens || 0);
  const promoMilli = Number(row.promo_millitokens || 0);
  const totalMilli = purchasedMilli + promoMilli;
  const hasConfiguredPreferences =
    Boolean(row.preferences_configured) || hasNonDefaultCustomization(row);
  const hasPreviousGeneration =
    generationCount > 0 || Number(row.total_used_millitokens || 0) > 0;
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    provider: row.provider,
    role: row.role === 'admin' ? 'admin' : 'user',
    avatarUrl: row.avatar_url,
    referralCode: row.referral_code,
    referredByUserId: row.referred_by_user_id,
    purchasedTokens: Number((purchasedMilli / MILLITOKENS_PER_TOKEN).toFixed(3)),
    promoCredits: Number((promoMilli / MILLITOKENS_PER_TOKEN).toFixed(3)),
    totalTokens: Number((totalMilli / MILLITOKENS_PER_TOKEN).toFixed(3)),
    purchasedMillitokens: purchasedMilli,
    promoMillitokens: promoMilli,
    totalMillitokens: totalMilli,
    totalPurchasedMillitokens: Number(row.total_purchased_millitokens || 0),
    totalUsedMillitokens: Number(row.total_used_millitokens || 0),
    preferences: {
      defaultShorts: Number(row.default_shorts || 5),
      subtitleSettings: sanitizeSubtitleSettings(row.subtitle_settings || DEFAULT_SUBTITLE_SETTINGS),
    },
    clipperHub: {
      waitlisted: Boolean(waitlist),
      pageName: waitlist?.page_name || null,
      platform: waitlist?.platform || null,
      handleOrUrl: waitlist?.handle_or_url || null,
      status: waitlist?.status || null,
      registeredAt: waitlist?.created_at || null,
    },
    maxVideoDurationSec: sanitizeVideoDurationLimitSec(
      row.max_video_duration_sec ?? DEFAULT_MAX_VIDEO_DURATION_SEC
    ),
    hasConfiguredPreferences,
    hasPreviousGeneration,
    createdAt: row.created_at,
  };
}

export async function getAuthenticatedUserProfile(options?: {
  cookieCollector?: PendingSupabaseCookie[];
}): Promise<PublicUserProfile | null> {
  const supabase = await createSupabaseServerClient({
    persistent: true,
    cookieCollector: options?.cookieCollector,
  });
  if (!supabase) return null;

  const {
    data: { user: authUser },
    error,
  } = await supabase.auth.getUser();

  if (error || !authUser) return null;

  const admin = getSupabaseAdminClient();
  const profile = await ensureProfileForAuthUser(authUser);

  // Best-effort last_active_at heartbeat (non-blocking)
  const nowIso = new Date().toISOString();
  const lastActiveMs = profile.last_active_at ? Date.parse(profile.last_active_at) : 0;
  if (!lastActiveMs || Date.now() - lastActiveMs > 5 * 60 * 1000) {
    void admin
      .from('profiles')
      .update({ last_active_at: nowIso })
      .eq('id', profile.id);
  }

  const [{ data: waitlist }, { count: generationCount }] = await Promise.all([
    admin
      .from('clipper_hub_waitlist')
      .select('*')
      .or(`user_id.eq.${profile.id},email.eq.${normalizeEmail(profile.email)}`)
      .maybeSingle(),
    admin
      .from('generation_jobs')
      .select('job_id', { count: 'exact', head: true })
      .eq('user_id', profile.id),
  ]);

  return mapProfileToPublic(
    profile,
    (waitlist as WaitlistRow | null) || null,
    generationCount || 0
  );
}

export async function requireVerifiedAdminUser(): Promise<PublicUserProfile> {
  const profile = await getAuthenticatedUserProfile();
  if (!profile) {
    throw new Error('UNAUTHORIZED: Authentication required.');
  }
  if (profile.role !== 'admin') {
    throw new Error('FORBIDDEN: Administrator privileges required.');
  }
  return profile;
}

export async function updateUserPreferences(
  userId: string,
  params: {
    name?: string;
    defaultShorts?: number;
    subtitleSettings?: Partial<SubtitleCustomization>;
  }
): Promise<PublicUserProfile> {
  const admin = getSupabaseAdminClient();
  const { data: existing, error: readErr } = await admin
    .from('profiles')
    .select('*')
    .eq('id', userId)
    .single();
  if (readErr || !existing) throw new Error('Account profile not found.');

  const row = existing as ProfileRow;
  const patch: Record<string, unknown> = {
    updated_at: new Date().toISOString(),
  };

  const isCustomizingPreferences =
    typeof params.defaultShorts === 'number' || Boolean(params.subtitleSettings);

  if (typeof params.name === 'string' && params.name.trim().length >= 2) {
    patch.name = params.name.trim().slice(0, 80);
  }
  if (typeof params.defaultShorts === 'number' && Number.isFinite(params.defaultShorts)) {
    patch.default_shorts = Math.max(1, Math.min(5, Math.round(params.defaultShorts)));
  }
  if (params.subtitleSettings) {
    patch.subtitle_settings = sanitizeSubtitleSettings({
      ...(row.subtitle_settings || DEFAULT_SUBTITLE_SETTINGS),
      ...params.subtitleSettings,
    });
  }
  if (isCustomizingPreferences) {
    patch.preferences_configured = true;
  }

  let { data: updated, error: updErr } = await admin
    .from('profiles')
    .update(patch)
    .eq('id', userId)
    .select('*')
    .single();

  // Graceful fallback if 20261217_user_customization_flag.sql migration has not been applied yet
  if (updErr && updErr.message?.toLowerCase().includes('preferences_configured')) {
    const fallbackPatch = { ...patch };
    delete fallbackPatch.preferences_configured;
    const retry = await admin
      .from('profiles')
      .update(fallbackPatch)
      .eq('id', userId)
      .select('*')
      .single();
    updated = retry.data;
    updErr = retry.error;
  }

  if (updErr || !updated) throw new Error(updErr?.message || 'Unable to update preferences.');

  const [{ data: waitlist }, { count: generationCount }] = await Promise.all([
    admin
      .from('clipper_hub_waitlist')
      .select('*')
      .or(`user_id.eq.${userId},email.eq.${normalizeEmail((updated as ProfileRow).email)}`)
      .maybeSingle(),
    admin
      .from('generation_jobs')
      .select('job_id', { count: 'exact', head: true })
      .eq('user_id', userId),
  ]);

  const mapped = mapProfileToPublic(
    updated as ProfileRow,
    (waitlist as WaitlistRow | null) || null,
    generationCount || 0
  );
  if (isCustomizingPreferences) {
    mapped.hasConfiguredPreferences = true;
  }
  return mapped;
}

export async function listUserLedger(userId: string, limit = 50): Promise<TokenLedgerEntry[]> {
  const admin = getSupabaseAdminClient();
  const { data, error } = await admin
    .from('token_ledger')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error || !data) return [];
  return data.map((r) => ({
    id: String(r.id),
    userId: String(r.user_id),
    jobId: r.job_id ? String(r.job_id) : null,
    kind: r.kind as TokenLedgerEntry['kind'],
    deltaMillitokens: Number(r.delta_millitokens),
    balanceAfterMillitokens: Number(r.balance_after_millitokens),
    note: String(r.note),
    actorAdminId: r.actor_admin_id ? String(r.actor_admin_id) : null,
    createdAt: String(r.created_at),
  }));
}

export async function deductTokensAtomic(params: {
  userId: string;
  jobId: string;
  costMillitokens: number;
  note: string;
}): Promise<{ ok: boolean; alreadyDeducted: boolean; balanceMillitokens: number }> {
  const admin = getSupabaseAdminClient();
  const { data, error } = await admin.rpc('deduct_tokens_for_job_atomic', {
    p_user_id: params.userId,
    p_job_id: params.jobId,
    p_cost_millitokens: params.costMillitokens,
    p_note: params.note,
  });

  if (error || !data) {
    throw new Error(error?.message || 'Atomic token deduction failed.');
  }
  const result = data as {
    ok?: boolean;
    already_deducted?: boolean;
    balance_millitokens?: number;
  };
  return {
    ok: Boolean(result.ok),
    alreadyDeducted: Boolean(result.already_deducted),
    balanceMillitokens: Number(result.balance_millitokens || 0),
  };
}

export async function refundTokensForJob(params: {
  userId: string;
  jobId: string;
  ratio: number;
  reason: string;
}): Promise<{ refundedMillitokens: number; alreadyRefunded: boolean }> {
  const admin = getSupabaseAdminClient();
  const { data, error } = await admin.rpc('refund_tokens_for_job_atomic', {
    p_user_id: params.userId,
    p_job_id: params.jobId,
    p_ratio: params.ratio,
    p_reason: params.reason,
  });

  if (error || !data) {
    console.error('[REFUND_RPC_ERROR]', error?.message);
    return { refundedMillitokens: 0, alreadyRefunded: false };
  }
  const result = data as {
    refunded_millitokens?: number;
    already_refunded?: boolean;
  };
  return {
    refundedMillitokens: Number(result.refunded_millitokens || 0),
    alreadyRefunded: Boolean(result.already_refunded),
  };
}

export async function createGenerationRecord(params: {
  jobId: string;
  userId: string;
  youtubeUrl: string;
  requestedShorts: number;
  tokensChargedMillitokens: number;
  subtitleSettings: SubtitleCustomization;
  message: string;
}): Promise<GenerationHistoryRecord> {
  const admin = getSupabaseAdminClient();
  const retentionSeconds = getPostReadyRetentionSeconds();
  const { data, error } = await admin
    .from('generation_jobs')
    .insert({
      job_id: params.jobId,
      user_id: params.userId,
      youtube_url: params.youtubeUrl,
      requested_shorts: params.requestedShorts,
      generated_shorts: 0,
      tokens_charged_millitokens: params.tokensChargedMillitokens,
      tokens_refunded_millitokens: 0,
      subtitle_settings: params.subtitleSettings,
      status: 'processing',
      stage: 'ecs_provisioning',
      message: params.message,
      clips: [],
      zip_ready: false,
      retention_seconds: retentionSeconds,
    })
    .select('*')
    .single();

  if (error || !data) {
    throw new Error(error?.message || 'Unable to save generation job metadata.');
  }
  return mapGenerationRow(data);
}

function mapGenerationRow(r: Record<string, unknown>): GenerationHistoryRecord {
  return {
    jobId: String(r.job_id),
    userId: String(r.user_id),
    youtubeUrl: String(r.youtube_url),
    requestedShorts: Number(r.requested_shorts || 5),
    generatedShorts: Number(r.generated_shorts || 0),
    tokensChargedMillitokens: Number(r.tokens_charged_millitokens || 0),
    tokensRefundedMillitokens: Number(r.tokens_refunded_millitokens || 0),
    subtitleSettings: sanitizeSubtitleSettings(
      (r.subtitle_settings as Partial<SubtitleCustomization>) || DEFAULT_SUBTITLE_SETTINGS
    ),
    status: r.status as GenerationHistoryRecord['status'],
    stage: String(r.stage || 'initializing'),
    message: String(r.message || ''),
    clips: Array.isArray(r.clips) ? (r.clips as ShortClipInfo[]) : [],
    zipReady: Boolean(r.zip_ready),
    createdAt: String(r.created_at),
    readyAt: r.ready_at ? String(r.ready_at) : null,
    expiresAt: r.expires_at ? String(r.expires_at) : null,
    expiredAt: r.expired_at ? String(r.expired_at) : null,
    retentionSeconds: Number(r.retention_seconds || getPostReadyRetentionSeconds()),
  };
}

export async function updateGenerationRecord(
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
): Promise<GenerationHistoryRecord | null> {
  try {
    const admin = getSupabaseAdminClient();
    const dbPatch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (patch.status !== undefined) dbPatch.status = patch.status;
    if (patch.stage !== undefined) dbPatch.stage = patch.stage;
    if (patch.message !== undefined) dbPatch.message = patch.message;
    if (patch.generatedShorts !== undefined) dbPatch.generated_shorts = patch.generatedShorts;
    if (patch.clips !== undefined) dbPatch.clips = patch.clips;
    if (patch.zipReady !== undefined) dbPatch.zip_ready = patch.zipReady;
    if (patch.readyAt !== undefined) dbPatch.ready_at = patch.readyAt;
    if (patch.expiresAt !== undefined) dbPatch.expires_at = patch.expiresAt;
    if (patch.expiredAt !== undefined) dbPatch.expired_at = patch.expiredAt;
    if (patch.tokensRefundedMillitokens !== undefined) {
      dbPatch.tokens_refunded_millitokens = patch.tokensRefundedMillitokens;
    }

    const { data, error } = await admin
      .from('generation_jobs')
      .update(dbPatch)
      .eq('job_id', jobId)
      .select('*')
      .maybeSingle();

    if (error || !data) return null;
    return mapGenerationRow(data);
  } catch {
    return null;
  }
}

export async function getGenerationRecord(jobId: string): Promise<GenerationHistoryRecord | null> {
  try {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from('generation_jobs')
      .select('*')
      .eq('job_id', jobId)
      .maybeSingle();
    if (error || !data) return null;
    return mapGenerationRow(data);
  } catch {
    return null;
  }
}

export async function listUserGenerations(userId: string): Promise<GenerationHistoryRecord[]> {
  const admin = getSupabaseAdminClient();
  const { data, error } = await admin
    .from('generation_jobs')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(40);
  if (error || !data) return [];
  return data.map((r) => mapGenerationRow(r));
}

export async function claimReferralForUser(params: {
  userId: string;
  referralCode: string;
}): Promise<{ linked: boolean; reason?: string }> {
  const cleanCode = params.referralCode.trim().toUpperCase();
  if (!cleanCode) return { linked: false, reason: 'empty_code' };
  const admin = getSupabaseAdminClient();
  const { data, error } = await admin.rpc('claim_referral_atomic', {
    p_referred_user_id: params.userId,
    p_referral_code: cleanCode,
  });
  if (error || !data) {
    return { linked: false, reason: error?.message || 'claim_failed' };
  }
  const out = data as { linked?: boolean; reason?: string };
  return { linked: Boolean(out.linked), reason: out.reason };
}

function maskReferredDisplay(name: string, email: string): string {
  const cleanName = name.trim();
  if (cleanName && cleanName.length >= 2) {
    const first = cleanName.split(/\s+/)[0];
    if (first.length <= 2) return `${first}***`;
    return `${first.slice(0, 2)}${'*'.repeat(Math.min(5, first.length - 2))}`;
  }
  const local = email.split('@')[0] || 'Creator';
  return `${local.slice(0, 2)}***`;
}

export async function getUserReferralDashboard(userId: string, baseOrigin: string) {
  const admin = getSupabaseAdminClient();
  const { data: profile, error: profErr } = await admin
    .from('profiles')
    .select('id, referral_code')
    .eq('id', userId)
    .single();
  if (profErr || !profile) {
    throw new Error('Unable to load referral profile.');
  }

  const { data: referrals } = await admin
    .from('referrals')
    .select(
      `
      id,
      referred_user_id,
      signup_status,
      first_topup_status,
      tokens_earned_millitokens,
      policy_status,
      created_at
    `
    )
    .eq('referrer_user_id', userId)
    .order('created_at', { ascending: false });

  const referredIds = (referrals || []).map((r) => String(r.referred_user_id));
  const displayMap = new Map<string, { name: string; email: string }>();
  if (referredIds.length > 0) {
    const { data: friends } = await admin
      .from('profiles')
      .select('id, name, email')
      .in('id', referredIds);
    for (const f of friends || []) {
      displayMap.set(String(f.id), { name: String(f.name || ''), email: String(f.email || '') });
    }
  }

  const { data: rewards } = await admin
    .from('referral_rewards')
    .select('millitokens, status')
    .eq('referrer_user_id', userId)
    .eq('status', 'credited');

  const earnedMillitokens = (rewards || []).reduce(
    (sum, r) => sum + Number(r.millitokens || 0),
    0
  );

  const activity: ReferralActivityItem[] = (referrals || []).map((r) => {
    const friend = displayMap.get(String(r.referred_user_id));
    return {
      id: String(r.id),
      referredDisplayName: friend
        ? maskReferredDisplay(friend.name, friend.email)
        : 'Referred Creator',
      signupStatus: r.signup_status as ReferralActivityItem['signupStatus'],
      firstTopupStatus: r.first_topup_status as ReferralActivityItem['firstTopupStatus'],
      tokensEarnedMillitokens: Number(r.tokens_earned_millitokens || 0),
      policyStatus: String(r.policy_status || 'rewards_paused_pending_policy'),
      createdAt: String(r.created_at),
    };
  });

  const cleanOrigin = baseOrigin.replace(/\/+$/, '');
  const referralCode = String(profile.referral_code);

  return {
    referralCode,
    referralUrl: `${cleanOrigin}/signup?ref=${encodeURIComponent(referralCode)}`,
    earnedMillitokens,
    maxTokens: REFERRAL_MAX_TOKENS,
    rewardsEnabled: isReferralRewardsEnabled(),
    activity,
  };
}

export async function joinClipperHubWaitlist(params: {
  userId?: string | null;
  email: string;
  name?: string;
  pageName: string;
  platform: string;
  handleOrUrl: string;
}): Promise<ClipperWaitlistEntry> {
  const admin = getSupabaseAdminClient();
  const cleanEmail = normalizeEmail(params.email);
  const cleanName = (params.name || '').trim().slice(0, 80);
  const cleanPageName = params.pageName.trim().slice(0, 80);
  const cleanPlatform = params.platform.trim().slice(0, 40) || 'YouTube Shorts';
  const cleanHandle = params.handleOrUrl.trim().slice(0, 180);

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error('Please enter a valid email address.');
  }
  if (cleanPageName.length < 2) {
    throw new Error('Please enter your clipping page name.');
  }
  if (cleanHandle.length < 2) {
    throw new Error('Please enter your channel handle or public URL.');
  }

  const { data: existing } = await admin
    .from('clipper_hub_waitlist')
    .select('id')
    .ilike('email', cleanEmail)
    .maybeSingle();

  if (existing) {
    throw new Error('This email address is already registered on the Clipper Hub waitlist.');
  }

  const { data: inserted, error } = await admin
    .from('clipper_hub_waitlist')
    .insert({
      user_id: params.userId || null,
      email: cleanEmail,
      name: cleanName,
      page_name: cleanPageName,
      platform: cleanPlatform,
      handle_or_url: cleanHandle,
      status: 'waitlisted',
    })
    .select('*')
    .single();

  if (error || !inserted) {
    if (error?.code === '23505') {
      throw new Error('This email address is already registered on the Clipper Hub waitlist.');
    }
    throw new Error(error?.message || 'Could not save Clipper Hub waitlist registration.');
  }

  return {
    id: String(inserted.id),
    userId: inserted.user_id ? String(inserted.user_id) : null,
    email: String(inserted.email),
    name: String(inserted.name || ''),
    pageName: String(inserted.page_name || ''),
    platform: String(inserted.platform || 'YouTube Shorts'),
    handleOrUrl: String(inserted.handle_or_url || ''),
    status: inserted.status as ClipperWaitlistEntry['status'],
    createdAt: String(inserted.created_at),
  };
}

export async function redeemVoucherForUser(params: {
  userId: string;
  code: string;
}): Promise<{ code: string; millitokens: number; balanceMillitokens: number }> {
  const admin = getSupabaseAdminClient();
  const { data, error } = await admin.rpc('redeem_voucher_atomic', {
    p_user_id: params.userId,
    p_code: params.code,
  });

  if (error || !data) {
    throw new Error(error?.message || 'Unable to redeem voucher code.');
  }

  const out = data as {
    code?: string;
    millitokens?: number;
    balance_millitokens?: number;
  };
  return {
    code: String(out.code || params.code.toUpperCase()),
    millitokens: Number(out.millitokens || 0),
    balanceMillitokens: Number(out.balance_millitokens || 0),
  };
}

// ============================================================================
// SERVER-ONLY ADMIN QUERIES & MUTATIONS (Called strictly after requireVerifiedAdminUser)
// ============================================================================

export async function getAdminOverviewStats(): Promise<AdminOverviewStats> {
  const admin = getSupabaseAdminClient();
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();

  const [
    { data: profiles },
    { data: referralLedger },
    { data: adminLedger },
    { count: vouchersCount },
    { count: redemptionsCount },
    { count: waitlistCount },
  ] = await Promise.all([
    admin
      .from('profiles')
      .select('id, purchased_millitokens, promo_millitokens, total_purchased_millitokens, last_active_at'),
    admin
      .from('token_ledger')
      .select('delta_millitokens')
      .eq('kind', 'referral_reward'),
    admin
      .from('token_ledger')
      .select('delta_millitokens')
      .in('kind', ['admin_adjustment', 'test_credit']),
    admin.from('vouchers').select('id', { count: 'exact', head: true }),
    admin.from('voucher_redemptions').select('id', { count: 'exact', head: true }),
    admin.from('clipper_hub_waitlist').select('id', { count: 'exact', head: true }),
  ]);

  const rows = profiles || [];
  let activeUsersLast30Days = 0;
  let totalHeldMillitokens = 0;
  let totalPurchasedMillitokens = 0;

  for (const r of rows) {
    totalHeldMillitokens +=
      Number(r.purchased_millitokens || 0) + Number(r.promo_millitokens || 0);
    totalPurchasedMillitokens += Number(r.total_purchased_millitokens || 0);
    if (r.last_active_at && String(r.last_active_at) >= thirtyDaysAgo) {
      activeUsersLast30Days += 1;
    }
  }

  const totalReferralMillitokens = (referralLedger || []).reduce(
    (s, r) => s + Number(r.delta_millitokens || 0),
    0
  );
  const totalAdminAdjustedMillitokens = (adminLedger || []).reduce(
    (s, r) => s + Number(r.delta_millitokens || 0),
    0
  );

  return {
    totalUsers: rows.length,
    activeUsersLast30Days,
    totalHeldMillitokens,
    totalPurchasedMillitokens,
    totalReferralMillitokens,
    totalAdminAdjustedMillitokens,
    totalVouchersCreated: vouchersCount || 0,
    totalVoucherRedemptions: redemptionsCount || 0,
    totalWaitlistedPeople: waitlistCount || 0,
  };
}

export async function listAdminUsers(searchQuery = ''): Promise<AdminUserSummary[]> {
  const admin = getSupabaseAdminClient();
  const trimmed = searchQuery.trim();
  const safePattern = trimmed ? `%${trimmed.replace(/[%_]/g, '')}%` : null;

  const buildQuery = (includeDurationColumn: boolean) => {
    const cols = includeDurationColumn
      ? 'id, name, email, provider, role, referral_code, referred_by_user_id, purchased_millitokens, promo_millitokens, total_purchased_millitokens, total_used_millitokens, max_video_duration_sec, last_active_at, created_at'
      : 'id, name, email, provider, role, referral_code, referred_by_user_id, purchased_millitokens, promo_millitokens, total_purchased_millitokens, total_used_millitokens, last_active_at, created_at';
    let q = admin
      .from('profiles')
      .select(cols)
      .order('created_at', { ascending: false })
      .limit(200);
    if (safePattern) {
      q = q.or(`email.ilike.${safePattern},name.ilike.${safePattern},referral_code.ilike.${safePattern}`);
    }
    return q;
  };

  let [usersRes, { data: referrals }] = await Promise.all([
    buildQuery(true),
    admin.from('referrals').select('referrer_user_id'),
  ]);

  if (usersRes.error) {
    // Graceful fallback if SQL migration adding max_video_duration_sec hasn't been applied yet
    usersRes = await buildQuery(false);
  }

  const users = ((usersRes.data || []) as unknown) as Array<Record<string, unknown>>;

  const refCounts = new Map<string, number>();
  for (const r of referrals || []) {
    const k = String(r.referrer_user_id);
    refCounts.set(k, (refCounts.get(k) || 0) + 1);
  }

  return users.map((u) => ({
    id: String(u.id),
    name: String(u.name || ''),
    email: String(u.email || ''),
    provider: u.provider === 'google' ? 'google' : 'email',
    role: u.role === 'admin' ? 'admin' : 'user',
    referralCode: String(u.referral_code || ''),
    referredByUserId: u.referred_by_user_id ? String(u.referred_by_user_id) : null,
    referredCount: refCounts.get(String(u.id)) || 0,
    currentMillitokens:
      Number(u.purchased_millitokens || 0) + Number(u.promo_millitokens || 0),
    totalPurchasedMillitokens: Number(u.total_purchased_millitokens || 0),
    totalUsedMillitokens: Number(u.total_used_millitokens || 0),
    maxVideoDurationSec: sanitizeVideoDurationLimitSec(
      u.max_video_duration_sec ?? DEFAULT_MAX_VIDEO_DURATION_SEC
    ),
    lastActiveAt: u.last_active_at ? String(u.last_active_at) : null,
    createdAt: String(u.created_at),
  }));
}

export async function getAdminUserDetail(targetUserId: string) {
  const admin = getSupabaseAdminClient();
  const [{ data: profile }, ledger, { data: referrerInfo }, { data: referredList }] =
    await Promise.all([
      admin.from('profiles').select('*').eq('id', targetUserId).maybeSingle(),
      listUserLedger(targetUserId, 100),
      admin
        .from('referrals')
        .select('referrer_user_id, created_at, signup_status')
        .eq('referred_user_id', targetUserId)
        .maybeSingle(),
      admin
        .from('referrals')
        .select('id, referred_user_id, signup_status, first_topup_status, tokens_earned_millitokens, created_at')
        .eq('referrer_user_id', targetUserId)
        .order('created_at', { ascending: false }),
    ]);

  if (!profile) return null;

  return {
    user: {
      id: String(profile.id),
      name: String(profile.name || ''),
      email: String(profile.email || ''),
      provider: profile.provider === 'google' ? 'google' : 'email',
      role: profile.role === 'admin' ? 'admin' : 'user',
      referralCode: String(profile.referral_code || ''),
      referredByUserId: profile.referred_by_user_id ? String(profile.referred_by_user_id) : null,
      referredCount: (referredList || []).length,
      currentMillitokens:
        Number(profile.purchased_millitokens || 0) + Number(profile.promo_millitokens || 0),
      totalPurchasedMillitokens: Number(profile.total_purchased_millitokens || 0),
      totalUsedMillitokens: Number(profile.total_used_millitokens || 0),
      maxVideoDurationSec: sanitizeVideoDurationLimitSec(
        profile.max_video_duration_sec ?? DEFAULT_MAX_VIDEO_DURATION_SEC
      ),
      lastActiveAt: profile.last_active_at ? String(profile.last_active_at) : null,
      createdAt: String(profile.created_at),
    } satisfies AdminUserSummary,
    ledger,
    referredBy: referrerInfo || null,
    referredCount: (referredList || []).length,
  };
}

export async function adminUpdateUserDurationLimit(params: {
  adminId?: string | null;
  adminEmail: string;
  targetUserId: string;
  maxVideoDurationSec: number;
  reason?: string;
}): Promise<{ ok: boolean; maxVideoDurationSec: number; previousLimitSec: number }> {
  const admin = getSupabaseAdminClient();
  const nextLimit = sanitizeVideoDurationLimitSec(params.maxVideoDurationSec);

  const { data: existing, error: readErr } = await admin
    .from('profiles')
    .select('id, email, max_video_duration_sec')
    .eq('id', params.targetUserId)
    .maybeSingle();

  if (readErr) {
    if (readErr.message?.toLowerCase().includes('max_video_duration_sec')) {
      throw new Error(
        'Database migration pending: please run the 20261216_user_video_duration_limits.sql migration in Supabase first.'
      );
    }
    throw new Error(readErr.message || 'Unable to load user profile.');
  }
  if (!existing) {
    throw new Error('User account not found.');
  }

  const prevLimit = sanitizeVideoDurationLimitSec(
    (existing as { max_video_duration_sec?: number | null }).max_video_duration_sec ??
      DEFAULT_MAX_VIDEO_DURATION_SEC
  );

  const { error: updateErr } = await admin
    .from('profiles')
    .update({
      max_video_duration_sec: nextLimit,
      updated_at: new Date().toISOString(),
    })
    .eq('id', params.targetUserId);

  if (updateErr) {
    throw new Error(updateErr.message || 'Unable to update user video duration limit.');
  }

  const customReason = (params.reason || '').trim();
  const auditReason = customReason
    ? `${customReason} (${formatDurationLimitLabel(prevLimit)} -> ${formatDurationLimitLabel(nextLimit)})`
    : `Updated video duration limit from ${formatDurationLimitLabel(prevLimit)} to ${formatDurationLimitLabel(nextLimit)}`;

  await admin.from('admin_audit_logs').insert({
    admin_user_id: params.adminId ?? null,
    admin_email: normalizeEmail(params.adminEmail) || 'admin',
    target_user_id: params.targetUserId,
    action_type: 'user_duration_limit_updated',
    amount_millitokens: null,
    reason: auditReason.slice(0, 240),
  });

  return {
    ok: true,
    maxVideoDurationSec: nextLimit,
    previousLimitSec: prevLimit,
  };
}

export async function adminAdjustUserTokens(params: {
  adminId?: string | null;
  adminEmail: string;
  targetUserId: string;
  deltaMillitokens: number;
  kind: 'admin_adjustment' | 'test_credit' | 'promo_grant';
  reason: string;
  idempotencyKey?: string;
}) {
  const admin = getSupabaseAdminClient();
  const { data, error } = await admin.rpc('admin_adjust_tokens_atomic', {
    p_admin_id: params.adminId ?? null,
    p_target_user_id: params.targetUserId,
    p_delta_millitokens: params.deltaMillitokens,
    p_kind: params.kind,
    p_reason: params.reason.trim(),
    p_idempotency_key: params.idempotencyKey || null,
    p_admin_email: normalizeEmail(params.adminEmail) || 'admin',
  });

  if (error || !data) {
    throw new Error(error?.message || 'Unable to apply token adjustment.');
  }
  return data as {
    ok: boolean;
    duplicate: boolean;
    ledger_id: string;
    balance_millitokens: number;
  };
}

export async function listAdminVouchers(): Promise<{
  vouchers: VoucherRecord[];
  redemptions: VoucherRedemptionView[];
}> {
  const admin = getSupabaseAdminClient();
  const [{ data: vouchers }, { data: redemptions }] = await Promise.all([
    admin.from('vouchers').select('*').order('created_at', { ascending: false }),
    admin
      .from('voucher_redemptions')
      .select('id, voucher_id, user_id, millitokens, redeemed_at')
      .order('redeemed_at', { ascending: false })
      .limit(200),
  ]);

  const voucherMap = new Map<string, string>();
  const mappedVouchers: VoucherRecord[] = (vouchers || []).map((v) => {
    voucherMap.set(String(v.id), String(v.code));
    return {
      id: String(v.id),
      code: String(v.code),
      millitokens: Number(v.millitokens),
      maxRedemptions: Number(v.max_redemptions),
      redemptionCount: Number(v.redemption_count),
      expiresAt: v.expires_at ? String(v.expires_at) : null,
      isActive: Boolean(v.is_active),
      note: String(v.note || ''),
      createdAt: String(v.created_at),
    };
  });

  const userIds = Array.from(new Set((redemptions || []).map((r) => String(r.user_id))));
  const userMap = new Map<string, { email: string; name: string }>();
  if (userIds.length > 0) {
    const { data: profiles } = await admin
      .from('profiles')
      .select('id, email, name')
      .in('id', userIds);
    for (const p of profiles || []) {
      userMap.set(String(p.id), { email: String(p.email), name: String(p.name) });
    }
  }

  const mappedRedemptions: VoucherRedemptionView[] = (redemptions || []).map((r) => {
    const u = userMap.get(String(r.user_id));
    return {
      id: String(r.id),
      voucherId: String(r.voucher_id),
      voucherCode: voucherMap.get(String(r.voucher_id)) || '—',
      userId: String(r.user_id),
      userEmail: u?.email || 'Unknown',
      userName: u?.name || 'Unknown',
      millitokens: Number(r.millitokens),
      redeemedAt: String(r.redeemed_at),
    };
  });

  return { vouchers: mappedVouchers, redemptions: mappedRedemptions };
}

export async function createAdminVoucher(params: {
  adminId?: string | null;
  adminEmail: string;
  code?: string;
  tokensAmount: number;
  maxRedemptions: number;
  expiresAt: string | null;
  note?: string;
}): Promise<VoucherRecord> {
  const admin = getSupabaseAdminClient();
  const cleanCode = (
    params.code?.trim() || `CLIP-${crypto.randomBytes(3).toString('hex').toUpperCase()}`
  )
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '');

  if (cleanCode.length < 4 || cleanCode.length > 32) {
    throw new Error('Voucher code must be 4–32 alphanumeric characters.');
  }
  const millitokens = Math.round(params.tokensAmount * MILLITOKENS_PER_TOKEN);
  if (!Number.isFinite(millitokens) || millitokens <= 0) {
    throw new Error('Voucher token amount must be greater than 0.');
  }
  const maxRedemptions = Math.max(1, Math.round(params.maxRedemptions));

  const { data, error } = await admin
    .from('vouchers')
    .insert({
      code: cleanCode,
      millitokens,
      max_redemptions: maxRedemptions,
      expires_at: params.expiresAt || null,
      is_active: true,
      created_by_admin_id: params.adminId ?? null,
      note: (params.note || '').trim().slice(0, 160),
    })
    .select('*')
    .single();

  if (error || !data) {
    if (error?.code === '23505') {
      throw new Error(`Voucher code "${cleanCode}" already exists.`);
    }
    throw new Error(error?.message || 'Unable to create voucher.');
  }

  await admin.from('admin_audit_logs').insert({
    admin_user_id: params.adminId ?? null,
    admin_email: normalizeEmail(params.adminEmail) || 'admin',
    target_user_id: null,
    action_type: 'voucher_created',
    amount_millitokens: millitokens,
    reason: `Created voucher ${cleanCode} (${params.tokensAmount} tokens, max ${maxRedemptions} uses)`,
  });

  return {
    id: String(data.id),
    code: String(data.code),
    millitokens: Number(data.millitokens),
    maxRedemptions: Number(data.max_redemptions),
    redemptionCount: Number(data.redemption_count),
    expiresAt: data.expires_at ? String(data.expires_at) : null,
    isActive: Boolean(data.is_active),
    note: String(data.note || ''),
    createdAt: String(data.created_at),
  };
}

export async function toggleAdminVoucher(params: {
  adminId?: string | null;
  adminEmail: string;
  voucherId: string;
  isActive: boolean;
}) {
  const admin = getSupabaseAdminClient();
  const { data, error } = await admin
    .from('vouchers')
    .update({ is_active: params.isActive, updated_at: new Date().toISOString() })
    .eq('id', params.voucherId)
    .select('*')
    .single();

  if (error || !data) {
    throw new Error(error?.message || 'Voucher not found.');
  }

  await admin.from('admin_audit_logs').insert({
    admin_user_id: params.adminId ?? null,
    admin_email: normalizeEmail(params.adminEmail) || 'admin',
    target_user_id: null,
    action_type: params.isActive ? 'voucher_enabled' : 'voucher_disabled',
    amount_millitokens: null,
    reason: `${params.isActive ? 'Enabled' : 'Disabled'} voucher ${data.code}`,
  });

  return data;
}

export async function listAdminWaitlist(
  searchQuery = '',
  statusFilter = 'all'
): Promise<ClipperWaitlistEntry[]> {
  const admin = getSupabaseAdminClient();
  let query = admin
    .from('clipper_hub_waitlist')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(300);

  if (statusFilter && statusFilter !== 'all') {
    query = query.eq('status', statusFilter);
  }
  const trimmed = searchQuery.trim();
  if (trimmed) {
    const pat = `%${trimmed.replace(/[%_]/g, '')}%`;
    query = query.or(`email.ilike.${pat},name.ilike.${pat},page_name.ilike.${pat},handle_or_url.ilike.${pat}`);
  }

  const { data } = await query;
  return (data || []).map((w) => ({
    id: String(w.id),
    userId: w.user_id ? String(w.user_id) : null,
    email: String(w.email),
    name: String(w.name || ''),
    pageName: String(w.page_name || ''),
    platform: String(w.platform || 'YouTube Shorts'),
    handleOrUrl: String(w.handle_or_url || ''),
    status: w.status as ClipperWaitlistEntry['status'],
    createdAt: String(w.created_at),
  }));
}

export async function updateWaitlistStatus(params: {
  adminId?: string | null;
  adminEmail: string;
  entryId: string;
  status: 'waitlisted' | 'invited' | 'archived';
}) {
  const admin = getSupabaseAdminClient();
  const { data, error } = await admin
    .from('clipper_hub_waitlist')
    .update({ status: params.status, updated_at: new Date().toISOString() })
    .eq('id', params.entryId)
    .select('*')
    .single();
  if (error || !data) {
    throw new Error(error?.message || 'Waitlist entry not found.');
  }
  await admin.from('admin_audit_logs').insert({
    admin_user_id: params.adminId ?? null,
    admin_email: normalizeEmail(params.adminEmail) || 'admin',
    target_user_id: data.user_id || null,
    action_type: 'waitlist_status_updated',
    amount_millitokens: null,
    reason: `Updated Clipper Hub waitlist entry ${data.email} to ${params.status}`,
  });
  return data;
}

export async function listAdminReferralsAndTransactions() {
  const admin = getSupabaseAdminClient();
  const [{ data: referrals }, { data: ledger }, { data: auditLogs }, { data: profiles }] =
    await Promise.all([
      admin.from('referrals').select('*').order('created_at', { ascending: false }).limit(200),
      admin.from('token_ledger').select('*').order('created_at', { ascending: false }).limit(200),
      admin
        .from('admin_audit_logs')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(150),
      admin.from('profiles').select('id, email, name'),
    ]);

  const profileMap = new Map<string, { email: string; name: string }>();
  for (const p of profiles || []) {
    profileMap.set(String(p.id), { email: String(p.email), name: String(p.name) });
  }

  return {
    referrals: (referrals || []).map((r) => ({
      id: String(r.id),
      referrerEmail: profileMap.get(String(r.referrer_user_id))?.email || 'Unknown',
      referredEmail: profileMap.get(String(r.referred_user_id))?.email || 'Unknown',
      referralCodeUsed: String(r.referral_code_used),
      signupStatus: String(r.signup_status),
      firstTopupStatus: String(r.first_topup_status),
      tokensEarnedMillitokens: Number(r.tokens_earned_millitokens || 0),
      policyStatus: String(r.policy_status),
      createdAt: String(r.created_at),
    })),
    transactions: (ledger || []).map((l) => ({
      id: String(l.id),
      userId: String(l.user_id),
      userEmail: profileMap.get(String(l.user_id))?.email || 'Unknown',
      jobId: l.job_id ? String(l.job_id) : null,
      kind: String(l.kind),
      deltaMillitokens: Number(l.delta_millitokens),
      balanceAfterMillitokens: Number(l.balance_after_millitokens),
      note: String(l.note),
      createdAt: String(l.created_at),
    })),
    auditLogs: (auditLogs || []).map(
      (a): AdminAuditLogEntry => ({
        id: String(a.id),
        adminUserId: a.admin_user_id ? String(a.admin_user_id) : null,
        adminEmail:
          (typeof a.admin_email === 'string' && a.admin_email.trim()) ||
          (a.admin_user_id ? profileMap.get(String(a.admin_user_id))?.email : null) ||
          'Admin',
        targetUserId: a.target_user_id ? String(a.target_user_id) : null,
        targetEmail: a.target_user_id
          ? profileMap.get(String(a.target_user_id))?.email || null
          : null,
        actionType: String(a.action_type),
        amountMillitokens:
          a.amount_millitokens !== null && a.amount_millitokens !== undefined
            ? Number(a.amount_millitokens)
            : null,
        reason: String(a.reason),
        createdAt: String(a.created_at),
      })
    ),
  };
}

export async function getDefaultCaptionSelectionPage(): Promise<CaptionSelectionPage> {
  try {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from('app_settings')
      .select('value')
      .eq('key', 'default_caption_page')
      .maybeSingle();

    if (error || !data) {
      return 1;
    }
    const rawVal = (data.value as { page?: unknown } | null)?.page;
    return sanitizeCaptionSelectionPage(rawVal);
  } catch {
    return 1;
  }
}

export async function setDefaultCaptionSelectionPage(params: {
  adminId?: string | null;
  adminEmail: string;
  page: CaptionSelectionPage;
}): Promise<CaptionSelectionPage> {
  const admin = getSupabaseAdminClient();
  const nextPage = sanitizeCaptionSelectionPage(params.page);
  const nowIso = new Date().toISOString();

  const { error } = await admin.from('app_settings').upsert(
    {
      key: 'default_caption_page',
      value: { page: nextPage },
      updated_by: params.adminId ?? null,
      updated_at: nowIso,
    },
    { onConflict: 'key' }
  );

  if (error) {
    if (error.message?.toLowerCase().includes('app_settings')) {
      throw new Error(
        'Database migration pending: please run the 20261217_app_settings_caption_page.sql migration in Supabase first.'
      );
    }
    throw new Error(error.message || 'Unable to save default caption page setting.');
  }

  await admin.from('admin_audit_logs').insert({
    admin_user_id: params.adminId ?? null,
    admin_email: normalizeEmail(params.adminEmail) || 'admin',
    target_user_id: null,
    action_type: 'default_caption_page_updated',
    amount_millitokens: null,
    reason: `Updated default dashboard caption page to Page ${nextPage}`,
  });

  return nextPage;
}
