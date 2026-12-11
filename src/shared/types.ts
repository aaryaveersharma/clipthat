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

export interface CostAudit {
  fargate_runtime_sec: number;
  fargate_usd: number;
  bedrock_model_id: string;
  bedrock_input_tokens: number;
  bedrock_output_tokens: number;
  bedrock_usd: number;
  bedrock_fallback_reason?: string | null;
  total_usd: number;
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
  duration_sec?: number | null;
  word_count?: number | null;
  elapsed_sec?: number | null;
  clips?: ShortClipInfo[];
  zip_ready?: boolean;
  wiped?: boolean;
  error?: string | null;
  cost_audit?: CostAudit | null;
  self_destruct_remaining_sec?: number | null;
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
    target_usd_per_30m_video: number;
    tracked_session_jobs: number;
    average_usd: number;
    latest_job_cost: CostAuditMetrics | null;
  };
}
