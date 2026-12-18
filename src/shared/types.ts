export interface ShortClipInfo {
  index: number;
  filename: string;
  title: string;
  hook: string;
  start_sec: number;
  end_sec: number;
  duration_sec: number;
  size_bytes?: number;
  preview_url?: string;
  preview_proxy_url?: string;
  download_url?: string;
  proxy_download_url?: string;
}

export type CaptionSelectionPage = 1 | 2;

export interface SubtitleCustomization {
  fontFamily: string;
  textColor: string; // #RRGGBB
  outlineColor: string; // #RRGGBB
  position: 'bottom' | 'middle' | 'top';
  size: 'compact' | 'standard' | 'large';
  bgBox: boolean;
  subjectTracking: boolean;
}

export interface CostAudit {
  requested_shorts: number;
  generated_shorts: number;
  worker_startup_sec: number;
  processing_duration_sec: number;
  fargate_runtime_sec: number;
  fargate_vcpu_usd: number;
  fargate_memory_usd: number;
  public_ipv4_usd: number;
  fargate_usd: number;
  bedrock_model_id: string;
  bedrock_calls: number;
  bedrock_input_tokens: number;
  bedrock_output_tokens: number;
  bedrock_usd: number;
  bedrock_fallback_reason?: string | null;
  whisper_calls: number;
  egress_est_bytes: number;
  egress_est_usd: number;
  total_usd: number;
  cost_ceiling_usd: number;
  per_short_ceiling_usd: number;
  cost_per_generated_short_usd?: number | null;
  cost_guard_triggered: boolean;
  cost_guard_reason?: string | null;
  cleanup_completed: boolean;
  target_cap_usd: number;
  within_target: boolean;
}

export interface CostAuditMetrics extends CostAudit {
  job_id: string;
}

export interface LiveJobStatus {
  job_id: string;
  stage: string;
  message: string;
  requested_shorts?: number;
  generated_shorts?: number;
  duration_sec?: number | null;
  word_count?: number | null;
  elapsed_sec?: number | null;
  clips?: ShortClipInfo[];
  zip_ready?: boolean;
  wiped?: boolean;
  error?: string | null;
  cost_estimate_usd?: number | null;
  cost_ceiling_usd?: number | null;
  cost_guard_triggered?: boolean;
  partial_success?: boolean;
  credits_refund_ratio?: number;
  cost_audit?: CostAudit | null;
  self_destruct_remaining_sec?: number | null;
  retention_seconds?: number | null;
  ready_at_ms?: number | null;
  expires_at_ms?: number | null;
  expired?: boolean;
  permanent?: boolean;
  zip_download_url?: string;
  zip_proxy_url?: string;
  zip_filename?: string;
  source_title?: string;
  subtitle_settings?: SubtitleCustomization;
}

export type UserRole = 'user' | 'admin';

export interface PublicUserProfile {
  id: string;
  name: string;
  email: string;
  provider: 'email' | 'google';
  role: UserRole;
  avatarUrl: string | null;
  referralCode: string;
  referredByUserId: string | null;
  purchasedTokens: number;
  promoCredits: number;
  totalTokens: number;
  purchasedMillitokens: number;
  promoMillitokens: number;
  totalMillitokens: number;
  totalPurchasedMillitokens: number;
  totalUsedMillitokens: number;
  preferences: {
    defaultShorts: number;
    subtitleSettings: SubtitleCustomization;
  };
  clipperHub: {
    waitlisted: boolean;
    pageName: string | null;
    platform: string | null;
    handleOrUrl: string | null;
    status: 'waitlisted' | 'invited' | 'archived' | null;
    registeredAt: string | null;
  };
  maxVideoDurationSec: number;
  hasConfiguredPreferences: boolean;
  hasPreviousGeneration: boolean;
  createdAt: string;
}

export type LedgerKind =
  | 'generation_deduct'
  | 'generation_refund'
  | 'promo_grant'
  | 'purchase_credit'
  | 'admin_adjustment'
  | 'voucher_redemption'
  | 'referral_reward'
  | 'test_credit';

export interface TokenLedgerEntry {
  id: string;
  userId: string;
  jobId: string | null;
  kind: LedgerKind;
  deltaMillitokens: number;
  balanceAfterMillitokens: number;
  note: string;
  actorAdminId?: string | null;
  createdAt: string;
}

export interface GenerationHistoryRecord {
  jobId: string;
  userId: string;
  youtubeUrl: string;
  requestedShorts: number;
  generatedShorts: number;
  tokensChargedMillitokens: number;
  tokensRefundedMillitokens: number;
  subtitleSettings: SubtitleCustomization;
  status: 'processing' | 'completed' | 'failed' | 'cancelled' | 'expired';
  stage: string;
  message: string;
  clips: ShortClipInfo[];
  zipReady: boolean;
  createdAt: string;
  readyAt: string | null;
  expiresAt: string | null;
  expiredAt: string | null;
  retentionSeconds: number;
}

export interface ClipperWaitlistEntry {
  id: string;
  userId: string | null;
  email: string;
  name: string;
  pageName: string;
  platform: string;
  handleOrUrl: string;
  status: 'waitlisted' | 'invited' | 'archived';
  createdAt: string;
}

export interface ReferralActivityItem {
  id: string;
  referredDisplayName: string;
  signupStatus: 'pending_verification' | 'verified' | 'rejected';
  firstTopupStatus: 'not_completed' | 'completed';
  tokensEarnedMillitokens: number;
  policyStatus: string;
  createdAt: string;
}

export interface VoucherRecord {
  id: string;
  code: string;
  millitokens: number;
  maxRedemptions: number;
  redemptionCount: number;
  expiresAt: string | null;
  isActive: boolean;
  note: string;
  createdAt: string;
}

export interface VoucherRedemptionView {
  id: string;
  voucherId: string;
  voucherCode: string;
  userId: string;
  userEmail: string;
  userName: string;
  millitokens: number;
  redeemedAt: string;
}

export interface AdminOverviewStats {
  totalUsers: number;
  activeUsersLast30Days: number;
  totalHeldMillitokens: number;
  totalPurchasedMillitokens: number;
  totalReferralMillitokens: number;
  totalAdminAdjustedMillitokens: number;
  totalVouchersCreated: number;
  totalVoucherRedemptions: number;
  totalWaitlistedPeople: number;
}

export interface AdminUserSummary {
  id: string;
  name: string;
  email: string;
  provider: 'email' | 'google';
  role: UserRole;
  referralCode: string;
  referredByUserId: string | null;
  referredCount: number;
  currentMillitokens: number;
  totalPurchasedMillitokens: number;
  totalUsedMillitokens: number;
  maxVideoDurationSec: number;
  lastActiveAt: string | null;
  createdAt: string;
}

export interface AdminAuditLogEntry {
  id: string;
  adminUserId: string | null;
  adminEmail: string;
  targetUserId: string | null;
  targetEmail: string | null;
  actionType: string;
  amountMillitokens: number | null;
  reason: string;
  createdAt: string;
}

export interface AdminHealthResponse {
  status: string;
  region: string;
  missing_env_vars: string[];
  cookies_configured: boolean;
  safety_guard: {
    month: string;
    monthly_jobs: number;
    max_monthly_jobs: number;
    tmp_free_gb: number;
    min_required_free_gb: number;
    active_fargate_tasks: number;
    max_concurrent_tasks: number;
    ecs_check_error?: string | null;
  };
  cost_audit: {
    max_cost_per_short_usd: number;
    min_job_cost_ceiling_usd: number;
    target_usd_per_30m_video: number;
    tracked_session_jobs: number;
    average_usd: number;
    latest_job_cost: CostAuditMetrics | null;
  };
}
