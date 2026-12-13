export interface ShortClipInfo {
  index: number;
  filename: string;
  title: string;
  hook: string;
  start_sec: number;
  end_sec: number;
  duration_sec: number;
  size_bytes?: number;
}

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
  retention_seconds?: number;
  ready_at_ms?: number | null;
  expires_at_ms?: number | null;
  expired?: boolean;
  subtitle_settings?: SubtitleCustomization;
}

export interface PublicUserProfile {
  id: string;
  name: string;
  email: string;
  provider: 'email' | 'google';
  avatarUrl: string | null;
  purchasedTokens: number;
  promoCredits: number;
  totalTokens: number;
  purchasedMillitokens: number;
  promoMillitokens: number;
  totalMillitokens: number;
  preferences: {
    defaultShorts: number;
    subtitleSettings: SubtitleCustomization;
  };
  clipperHub: {
    registered: boolean;
    pageName: string | null;
    platform: string | null;
    handleOrUrl: string | null;
    hubToken: string | null;
    status: 'active' | 'revoked' | null;
    totalPromoAwarded: number;
    maxPromoAllowance: number;
    submissionsCount: number;
  };
  createdAt: string;
}

export interface TokenLedgerEntry {
  id: string;
  userId: string;
  jobId: string | null;
  kind:
    | 'generation_deduct'
    | 'generation_refund'
    | 'promo_grant'
    | 'purchase_credit';
  deltaMillitokens: number;
  balanceAfterMillitokens: number;
  note: string;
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

export interface ClipperSubmissionRecord {
  id: string;
  postUrl: string;
  platform: string;
  note: string;
  hasPromoEndingDeclared: boolean;
  status: 'pending_manual_verification' | 'verified' | 'rejected';
  creditsAwarded: number;
  submittedAt: string;
}

export interface ClipperHubRecord {
  userId: string;
  pageName: string;
  platform: string;
  handleOrUrl: string;
  hubToken: string;
  status: 'active' | 'revoked';
  initialPromoGranted: boolean;
  totalPromoAwarded: number;
  submissions: ClipperSubmissionRecord[];
  registeredAt: string;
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
