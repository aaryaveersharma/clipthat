-- ClipThat Core Supabase Schema Migration (Idempotent & Safe for Existing Production Databases)
-- Note:
--   1) Supabase handles all Auth & application user/token/referral/voucher/waitlist/audit records.
--   2) Video files and blobs are NEVER stored in PostgreSQL (AWS Fargate handles ephemeral rendering + 5-min window).
--   3) Automated referral reward payouts are intentionally paused (`status = 'held_policy_pending'`) until reward policy conflict is resolved.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Unique referral code generator (uses built-in pg_catalog functions; never depends on pgcrypto search_path)
CREATE OR REPLACE FUNCTION public.generate_clipthat_referral_code()
RETURNS text
LANGUAGE plpgsql
SET search_path = public, extensions
AS $$
DECLARE
  candidate text;
  attempt int := 0;
BEGIN
  LOOP
    attempt := attempt + 1;
    candidate := 'CT-' || upper(substr(md5(random()::text || clock_timestamp()::text || COALESCE(pg_backend_pid()::text, '') || attempt::text), 1, 8));
    IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE referral_code = candidate) THEN
      RETURN candidate;
    END IF;
    IF attempt > 25 THEN
      RETURN 'CT-' || upper(substr(md5(random()::text || clock_timestamp()::text || 'fallback'), 1, 12));
    END IF;
  END LOOP;
END;
$$;

-- 2. User profiles (1:1 with auth.users)
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL,
  name text NOT NULL DEFAULT 'Creator',
  provider text NOT NULL DEFAULT 'email' CHECK (provider IN ('email', 'google')),
  avatar_url text NULL,
  role text NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
  purchased_millitokens bigint NOT NULL DEFAULT 0 CHECK (purchased_millitokens >= 0),
  promo_millitokens bigint NOT NULL DEFAULT 0 CHECK (promo_millitokens >= 0),
  total_purchased_millitokens bigint NOT NULL DEFAULT 0 CHECK (total_purchased_millitokens >= 0),
  total_used_millitokens bigint NOT NULL DEFAULT 0 CHECK (total_used_millitokens >= 0),
  referral_code text UNIQUE NOT NULL DEFAULT public.generate_clipthat_referral_code(),
  referred_by_user_id uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  default_shorts integer NOT NULL DEFAULT 5 CHECK (default_shorts BETWEEN 1 AND 5),
  subtitle_settings jsonb NOT NULL DEFAULT '{
    "fontFamily": "DejaVu Sans",
    "textColor": "#FFFFFF",
    "outlineColor": "#000000",
    "position": "bottom",
    "size": "standard",
    "bgBox": false,
    "subjectTracking": true
  }'::jsonb,
  last_active_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Safe additive column checks if profiles already existed prior to this migration
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS email text NOT NULL DEFAULT '';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS name text NOT NULL DEFAULT 'Creator';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS provider text NOT NULL DEFAULT 'email';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS avatar_url text NULL;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT 'user';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS purchased_millitokens bigint NOT NULL DEFAULT 0;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS promo_millitokens bigint NOT NULL DEFAULT 0;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS total_purchased_millitokens bigint NOT NULL DEFAULT 0;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS total_used_millitokens bigint NOT NULL DEFAULT 0;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS referral_code text;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS referred_by_user_id uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS default_shorts integer NOT NULL DEFAULT 5;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS subtitle_settings jsonb NOT NULL DEFAULT '{"fontFamily":"DejaVu Sans","textColor":"#FFFFFF","outlineColor":"#000000","position":"bottom","size":"standard","bgBox":false,"subjectTracking":true}'::jsonb;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS last_active_at timestamptz NULL;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE public.profiles ALTER COLUMN referral_code SET DEFAULT public.generate_clipthat_referral_code();

-- Clean up any orphaned profiles not linked to an active auth.users row before enforcing unique email index
DELETE FROM public.profiles p
WHERE NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = p.id);

CREATE UNIQUE INDEX IF NOT EXISTS profiles_email_lower_idx ON public.profiles (lower(email));
CREATE UNIQUE INDEX IF NOT EXISTS profiles_referral_code_idx ON public.profiles (referral_code);
CREATE INDEX IF NOT EXISTS profiles_role_idx ON public.profiles (role);
CREATE INDEX IF NOT EXISTS profiles_referred_by_idx ON public.profiles (referred_by_user_id);

-- Prevent non-service-role clients (anon / authenticated JWTs) from modifying privileged profile columns
CREATE OR REPLACE FUNCTION public.guard_privileged_profile_columns()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF COALESCE(auth.role(), '') IN ('anon', 'authenticated')
     AND current_setting('clipthat.trusted_rpc', true) IS DISTINCT FROM 'true' THEN
    IF NEW.role IS DISTINCT FROM OLD.role
      OR NEW.purchased_millitokens IS DISTINCT FROM OLD.purchased_millitokens
      OR NEW.promo_millitokens IS DISTINCT FROM OLD.promo_millitokens
      OR NEW.total_purchased_millitokens IS DISTINCT FROM OLD.total_purchased_millitokens
      OR NEW.total_used_millitokens IS DISTINCT FROM OLD.total_used_millitokens
      OR NEW.referred_by_user_id IS DISTINCT FROM OLD.referred_by_user_id
      OR NEW.referral_code IS DISTINCT FROM OLD.referral_code
    THEN
      RAISE EXCEPTION 'Unauthorized modification of protected profile fields.';
    END IF;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- Backfill any empty referral codes safely after guard update
UPDATE public.profiles
SET referral_code = public.generate_clipthat_referral_code()
WHERE referral_code IS NULL OR btrim(referral_code) = '';

DROP TRIGGER IF EXISTS trg_guard_privileged_profile_columns ON public.profiles;
CREATE TRIGGER trg_guard_privileged_profile_columns
BEFORE UPDATE ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.guard_privileged_profile_columns();

-- 3. Immutable Token Ledger
CREATE TABLE IF NOT EXISTS public.token_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  job_id uuid NULL,
  kind text NOT NULL CHECK (
    kind IN (
      'generation_deduct',
      'generation_refund',
      'promo_grant',
      'purchase_credit',
      'admin_adjustment',
      'voucher_redemption',
      'referral_reward',
      'test_credit'
    )
  ),
  delta_millitokens bigint NOT NULL,
  balance_after_millitokens bigint NOT NULL CHECK (balance_after_millitokens >= 0),
  note text NOT NULL,
  idempotency_key text UNIQUE NULL,
  actor_admin_id uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS token_ledger_user_created_idx ON public.token_ledger (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS token_ledger_kind_idx ON public.token_ledger (kind);
CREATE INDEX IF NOT EXISTS token_ledger_job_idx ON public.token_ledger (job_id);

-- 4. Payment Transactions
CREATE TABLE IF NOT EXISTS public.payment_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  provider text NOT NULL DEFAULT 'razorpay',
  provider_order_id text UNIQUE NULL,
  provider_payment_id text UNIQUE NULL,
  amount_inr numeric(10, 2) NOT NULL CHECK (amount_inr >= 0),
  millitokens bigint NOT NULL CHECK (millitokens >= 0),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'failed', 'refunded')),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS payment_transactions_user_idx ON public.payment_transactions (user_id, created_at DESC);

-- 5. Vouchers & Redemptions
CREATE TABLE IF NOT EXISTS public.vouchers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text UNIQUE NOT NULL,
  millitokens bigint NOT NULL CHECK (millitokens > 0),
  max_redemptions integer NOT NULL DEFAULT 1 CHECK (max_redemptions >= 1),
  redemption_count integer NOT NULL DEFAULT 0 CHECK (redemption_count >= 0),
  expires_at timestamptz NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_by_admin_id uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS vouchers_code_upper_idx ON public.vouchers (upper(code));

CREATE TABLE IF NOT EXISTS public.voucher_redemptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  voucher_id uuid NOT NULL REFERENCES public.vouchers(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  millitokens bigint NOT NULL CHECK (millitokens > 0),
  ledger_id uuid NULL REFERENCES public.token_ledger(id) ON DELETE SET NULL,
  redeemed_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (voucher_id, user_id)
);

CREATE INDEX IF NOT EXISTS voucher_redemptions_user_idx ON public.voucher_redemptions (user_id, redeemed_at DESC);
CREATE INDEX IF NOT EXISTS voucher_redemptions_voucher_idx ON public.voucher_redemptions (voucher_id, redeemed_at DESC);

-- 6. Generation Jobs Metadata (NO video blobs stored)
CREATE TABLE IF NOT EXISTS public.generation_jobs (
  job_id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  youtube_url text NOT NULL,
  requested_shorts integer NOT NULL CHECK (requested_shorts BETWEEN 1 AND 5),
  generated_shorts integer NOT NULL DEFAULT 0 CHECK (generated_shorts >= 0),
  tokens_charged_millitokens bigint NOT NULL DEFAULT 0 CHECK (tokens_charged_millitokens >= 0),
  tokens_refunded_millitokens bigint NOT NULL DEFAULT 0 CHECK (tokens_refunded_millitokens >= 0),
  subtitle_settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'processing' CHECK (status IN ('processing', 'completed', 'failed', 'cancelled', 'expired')),
  stage text NOT NULL DEFAULT 'ecs_provisioning',
  message text NOT NULL DEFAULT '',
  clips jsonb NOT NULL DEFAULT '[]'::jsonb,
  zip_ready boolean NOT NULL DEFAULT false,
  retention_seconds integer NOT NULL DEFAULT 300,
  created_at timestamptz NOT NULL DEFAULT now(),
  ready_at timestamptz NULL,
  expires_at timestamptz NULL,
  expired_at timestamptz NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS generation_jobs_user_created_idx ON public.generation_jobs (user_id, created_at DESC);

-- 7. Referrals & Auditable Referral Rewards
CREATE TABLE IF NOT EXISTS public.referrals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  referrer_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  referred_user_id uuid UNIQUE NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  referral_code_used text NOT NULL,
  signup_status text NOT NULL DEFAULT 'pending_verification' CHECK (signup_status IN ('pending_verification', 'verified', 'rejected')),
  first_topup_status text NOT NULL DEFAULT 'not_completed' CHECK (first_topup_status IN ('not_completed', 'completed')),
  tokens_earned_millitokens bigint NOT NULL DEFAULT 0 CHECK (tokens_earned_millitokens >= 0),
  policy_status text NOT NULL DEFAULT 'rewards_paused_pending_policy',
  created_at timestamptz NOT NULL DEFAULT now(),
  verified_at timestamptz NULL,
  CHECK (referrer_user_id <> referred_user_id)
);

CREATE INDEX IF NOT EXISTS referrals_referrer_idx ON public.referrals (referrer_user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.referral_rewards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  referral_id uuid NOT NULL REFERENCES public.referrals(id) ON DELETE CASCADE,
  referrer_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  referred_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  milestone text NOT NULL CHECK (milestone IN ('signup', 'first_topup')),
  millitokens bigint NOT NULL CHECK (millitokens >= 0),
  status text NOT NULL DEFAULT 'held_policy_pending' CHECK (status IN ('held_policy_pending', 'credited', 'cancelled')),
  idempotency_key text UNIQUE NOT NULL,
  ledger_id uuid NULL REFERENCES public.token_ledger(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  credited_at timestamptz NULL,
  UNIQUE (referral_id, milestone)
);

-- 8. Clipper Hub Waitlist (Separate from Referrals — Waitlist Only, Zero Auto Free Tokens)
CREATE TABLE IF NOT EXISTS public.clipper_hub_waitlist (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  email text NOT NULL,
  name text NOT NULL DEFAULT '',
  page_name text NOT NULL DEFAULT '',
  platform text NOT NULL DEFAULT 'YouTube Shorts',
  handle_or_url text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'waitlisted' CHECK (status IN ('waitlisted', 'invited', 'archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS clipper_hub_waitlist_email_lower_idx ON public.clipper_hub_waitlist (lower(email));

-- 9. Admin Audit Logs (Immutable Audit Trail; supports two-step admin identifier email)
CREATE TABLE IF NOT EXISTS public.admin_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_user_id uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  admin_email text NOT NULL DEFAULT 'admin',
  target_user_id uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  action_type text NOT NULL,
  amount_millitokens bigint NULL,
  reason text NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.admin_audit_logs ADD COLUMN IF NOT EXISTS admin_email text NOT NULL DEFAULT 'admin';
ALTER TABLE public.admin_audit_logs ALTER COLUMN admin_user_id DROP NOT NULL;

DO $$
DECLARE
  v_conname text;
BEGIN
  SELECT c.conname INTO v_conname
  FROM pg_constraint c
  JOIN pg_class t ON t.oid = c.conrelid
  JOIN pg_namespace n ON n.oid = t.relnamespace
  WHERE n.nspname = 'public'
    AND t.relname = 'admin_audit_logs'
    AND c.contype = 'f'
    AND pg_get_constraintdef(c.oid) LIKE '%admin_user_id%';

  IF v_conname IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.admin_audit_logs DROP CONSTRAINT %I', v_conname);
    EXECUTE 'ALTER TABLE public.admin_audit_logs ADD CONSTRAINT admin_audit_logs_admin_user_id_fkey FOREIGN KEY (admin_user_id) REFERENCES public.profiles(id) ON DELETE SET NULL';
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS admin_audit_logs_created_idx ON public.admin_audit_logs (created_at DESC);

-- 10. Auto-provision profile on auth.users signup (resilient so Auth user creation never fails with DB error)
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_name text;
  v_email text;
  v_provider text;
  v_avatar text;
BEGIN
  v_email := lower(btrim(COALESCE(NEW.email, '')));
  v_name := COALESCE(
    NULLIF(btrim(NEW.raw_user_meta_data ->> 'name'), ''),
    NULLIF(btrim(NEW.raw_user_meta_data ->> 'full_name'), ''),
    NULLIF(split_part(v_email, '@', 1), ''),
    'Creator'
  );
  v_provider := CASE
    WHEN COALESCE(NEW.raw_app_meta_data ->> 'provider', '') = 'google' THEN 'google'
    ELSE 'email'
  END;
  v_avatar := NULLIF(btrim(COALESCE(NEW.raw_user_meta_data ->> 'avatar_url', NEW.raw_user_meta_data ->> 'picture', '')), '');

  IF v_email <> '' THEN
    DELETE FROM public.profiles p
    WHERE lower(p.email) = v_email
      AND p.id <> NEW.id
      AND NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = p.id);
  END IF;

  INSERT INTO public.profiles (id, email, name, provider, avatar_url, referral_code)
  VALUES (
    NEW.id,
    v_email,
    left(v_name, 80),
    v_provider,
    v_avatar,
    public.generate_clipthat_referral_code()
  )
  ON CONFLICT (id) DO UPDATE SET
    email = EXCLUDED.email,
    avatar_url = COALESCE(EXCLUDED.avatar_url, public.profiles.avatar_url),
    updated_at = now();

  RETURN NEW;
EXCEPTION
  WHEN OTHERS THEN
    RAISE WARNING 'handle_new_auth_user deferred profile insert for %: %', NEW.id, SQLERRM;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.handle_new_auth_user();

-- 11. Row Level Security (Strict Default Deny, Server Service-Role Handles Privileged Writes)
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.token_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vouchers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.voucher_redemptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.generation_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.referrals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.referral_rewards ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clipper_hub_waitlist ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS profiles_select_own ON public.profiles;
CREATE POLICY profiles_select_own ON public.profiles
  FOR SELECT USING (auth.uid() = id);

DROP POLICY IF EXISTS profiles_update_own ON public.profiles;
CREATE POLICY profiles_update_own ON public.profiles
  FOR UPDATE USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS token_ledger_select_own ON public.token_ledger;
CREATE POLICY token_ledger_select_own ON public.token_ledger
  FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS payment_transactions_select_own ON public.payment_transactions;
CREATE POLICY payment_transactions_select_own ON public.payment_transactions
  FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS voucher_redemptions_select_own ON public.voucher_redemptions;
CREATE POLICY voucher_redemptions_select_own ON public.voucher_redemptions
  FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS generation_jobs_select_own ON public.generation_jobs;
CREATE POLICY generation_jobs_select_own ON public.generation_jobs
  FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS referrals_select_own ON public.referrals;
CREATE POLICY referrals_select_own ON public.referrals
  FOR SELECT USING (auth.uid() = referrer_user_id);

DROP POLICY IF EXISTS referral_rewards_select_own ON public.referral_rewards;
CREATE POLICY referral_rewards_select_own ON public.referral_rewards
  FOR SELECT USING (auth.uid() = referrer_user_id);

DROP POLICY IF EXISTS waitlist_select_own ON public.clipper_hub_waitlist;
CREATE POLICY waitlist_select_own ON public.clipper_hub_waitlist
  FOR SELECT USING (auth.uid() = user_id);

-- 12. Atomic Server-Side RPC Functions (SECURITY DEFINER, Trusted Row Locks & Idempotency)

-- A) Deduct tokens atomically for a generation job (promo first, then purchased)
CREATE OR REPLACE FUNCTION public.deduct_tokens_for_job_atomic(
  p_user_id uuid,
  p_job_id uuid,
  p_cost_millitokens bigint,
  p_note text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_profile public.profiles%ROWTYPE;
  v_existing public.token_ledger%ROWTYPE;
  v_idempotency text;
  v_total bigint;
  v_from_promo bigint;
  v_from_purchased bigint;
  v_balance_after bigint;
BEGIN
  IF p_cost_millitokens <= 0 THEN
    RAISE EXCEPTION 'Deduction amount must be positive.';
  END IF;

  PERFORM set_config('clipthat.trusted_rpc', 'true', true);
  v_idempotency := 'job_deduct:' || p_job_id::text;

  SELECT * INTO v_existing FROM public.token_ledger WHERE idempotency_key = v_idempotency;
  IF FOUND THEN
    SELECT * INTO v_profile FROM public.profiles WHERE id = p_user_id;
    RETURN jsonb_build_object(
      'ok', true,
      'already_deducted', true,
      'balance_millitokens', COALESCE(v_profile.purchased_millitokens + v_profile.promo_millitokens, v_existing.balance_after_millitokens)
    );
  END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'already_deducted', false, 'balance_millitokens', 0);
  END IF;

  v_total := v_profile.purchased_millitokens + v_profile.promo_millitokens;
  IF v_total < p_cost_millitokens THEN
    RETURN jsonb_build_object('ok', false, 'already_deducted', false, 'balance_millitokens', v_total);
  END IF;

  v_from_promo := LEAST(v_profile.promo_millitokens, p_cost_millitokens);
  v_from_purchased := p_cost_millitokens - v_from_promo;
  v_balance_after := v_total - p_cost_millitokens;

  UPDATE public.profiles
  SET
    promo_millitokens = promo_millitokens - v_from_promo,
    purchased_millitokens = purchased_millitokens - v_from_purchased,
    total_used_millitokens = total_used_millitokens + p_cost_millitokens,
    last_active_at = now(),
    updated_at = now()
  WHERE id = p_user_id;

  INSERT INTO public.token_ledger (
    user_id, job_id, kind, delta_millitokens, balance_after_millitokens, note, idempotency_key
  ) VALUES (
    p_user_id, p_job_id, 'generation_deduct', -p_cost_millitokens, v_balance_after, p_note, v_idempotency
  );

  RETURN jsonb_build_object('ok', true, 'already_deducted', false, 'balance_millitokens', v_balance_after);
END;
$$;

-- B) Refund tokens atomically on job failure/cancel (idempotent per job_id)
CREATE OR REPLACE FUNCTION public.refund_tokens_for_job_atomic(
  p_user_id uuid,
  p_job_id uuid,
  p_ratio numeric,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ratio numeric;
  v_existing public.token_ledger%ROWTYPE;
  v_deduct public.token_ledger%ROWTYPE;
  v_profile public.profiles%ROWTYPE;
  v_refund bigint;
  v_balance_after bigint;
  v_idempotency text;
BEGIN
  v_ratio := GREATEST(0, LEAST(1, COALESCE(p_ratio, 0)));
  IF v_ratio <= 0 THEN
    RETURN jsonb_build_object('refunded_millitokens', 0, 'already_refunded', false);
  END IF;

  PERFORM set_config('clipthat.trusted_rpc', 'true', true);
  v_idempotency := 'job_refund:' || p_job_id::text;

  SELECT * INTO v_existing FROM public.token_ledger WHERE idempotency_key = v_idempotency;
  IF FOUND THEN
    RETURN jsonb_build_object('refunded_millitokens', v_existing.delta_millitokens, 'already_refunded', true);
  END IF;

  SELECT * INTO v_deduct
  FROM public.token_ledger
  WHERE user_id = p_user_id AND job_id = p_job_id AND kind = 'generation_deduct'
  LIMIT 1;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('refunded_millitokens', 0, 'already_refunded', false);
  END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('refunded_millitokens', 0, 'already_refunded', false);
  END IF;

  v_refund := ROUND(ABS(v_deduct.delta_millitokens) * v_ratio)::bigint;
  IF v_refund <= 0 THEN
    RETURN jsonb_build_object('refunded_millitokens', 0, 'already_refunded', false);
  END IF;

  v_balance_after := v_profile.purchased_millitokens + v_profile.promo_millitokens + v_refund;

  UPDATE public.profiles
  SET
    purchased_millitokens = purchased_millitokens + v_refund,
    total_used_millitokens = GREATEST(0, total_used_millitokens - v_refund),
    updated_at = now()
  WHERE id = p_user_id;

  UPDATE public.generation_jobs
  SET
    tokens_refunded_millitokens = v_refund,
    updated_at = now()
  WHERE job_id = p_job_id AND user_id = p_user_id;

  INSERT INTO public.token_ledger (
    user_id, job_id, kind, delta_millitokens, balance_after_millitokens, note, idempotency_key
  ) VALUES (
    p_user_id, p_job_id, 'generation_refund', v_refund, v_balance_after, p_reason, v_idempotency
  );

  RETURN jsonb_build_object('refunded_millitokens', v_refund, 'already_refunded', false);
END;
$$;

-- C) Admin Token Adjustment (Add / Deduct / TEST_CREDIT with audit log & non-negative guard)
DROP FUNCTION IF EXISTS public.admin_adjust_tokens_atomic(uuid, uuid, bigint, text, text, text);
DROP FUNCTION IF EXISTS public.admin_adjust_tokens_atomic(uuid, uuid, bigint, text, text, text, text);

CREATE OR REPLACE FUNCTION public.admin_adjust_tokens_atomic(
  p_admin_id uuid,
  p_target_user_id uuid,
  p_delta_millitokens bigint,
  p_kind text,
  p_reason text,
  p_idempotency_key text DEFAULT NULL,
  p_admin_email text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin public.profiles%ROWTYPE;
  v_target public.profiles%ROWTYPE;
  v_existing public.token_ledger%ROWTYPE;
  v_actor_email text;
  v_total bigint;
  v_balance_after bigint;
  v_abs_deduct bigint;
  v_from_promo bigint;
  v_from_purchased bigint;
  v_ledger_id uuid;
BEGIN
  IF p_delta_millitokens = 0 THEN
    RAISE EXCEPTION 'Token adjustment must be non-zero.';
  END IF;
  IF btrim(COALESCE(p_reason, '')) = '' THEN
    RAISE EXCEPTION 'Adjustment reason is required.';
  END IF;
  IF p_kind NOT IN ('admin_adjustment', 'test_credit', 'promo_grant') THEN
    RAISE EXCEPTION 'Invalid ledger adjustment kind.';
  END IF;

  PERFORM set_config('clipthat.trusted_rpc', 'true', true);

  IF p_admin_id IS NOT NULL THEN
    SELECT * INTO v_admin FROM public.profiles WHERE id = p_admin_id;
    IF NOT FOUND OR v_admin.role <> 'admin' THEN
      RAISE EXCEPTION 'Administrator role required.';
    END IF;
    v_actor_email := COALESCE(NULLIF(btrim(p_admin_email), ''), v_admin.email);
  ELSE
    v_actor_email := NULLIF(btrim(COALESCE(p_admin_email, '')), '');
    IF v_actor_email IS NULL THEN
      RAISE EXCEPTION 'Administrator identifier required.';
    END IF;
  END IF;

  IF p_idempotency_key IS NOT NULL AND btrim(p_idempotency_key) <> '' THEN
    SELECT * INTO v_existing FROM public.token_ledger WHERE idempotency_key = p_idempotency_key;
    IF FOUND THEN
      SELECT * INTO v_target FROM public.profiles WHERE id = p_target_user_id;
      RETURN jsonb_build_object(
        'ok', true,
        'duplicate', true,
        'ledger_id', v_existing.id,
        'balance_millitokens', COALESCE(v_target.purchased_millitokens + v_target.promo_millitokens, v_existing.balance_after_millitokens)
      );
    END IF;
  END IF;

  SELECT * INTO v_target FROM public.profiles WHERE id = p_target_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target user account not found.';
  END IF;

  v_total := v_target.purchased_millitokens + v_target.promo_millitokens;

  IF p_delta_millitokens > 0 THEN
    v_balance_after := v_total + p_delta_millitokens;
    UPDATE public.profiles
    SET
      promo_millitokens = promo_millitokens + p_delta_millitokens,
      updated_at = now()
    WHERE id = p_target_user_id;
  ELSE
    v_abs_deduct := ABS(p_delta_millitokens);
    IF v_total < v_abs_deduct THEN
      RAISE EXCEPTION 'Cannot deduct % tokens because user only holds % tokens.', (v_abs_deduct / 1000.0), (v_total / 1000.0);
    END IF;
    v_from_promo := LEAST(v_target.promo_millitokens, v_abs_deduct);
    v_from_purchased := v_abs_deduct - v_from_promo;
    v_balance_after := v_total - v_abs_deduct;

    UPDATE public.profiles
    SET
      promo_millitokens = promo_millitokens - v_from_promo,
      purchased_millitokens = purchased_millitokens - v_from_purchased,
      updated_at = now()
    WHERE id = p_target_user_id;
  END IF;

  INSERT INTO public.token_ledger (
    user_id, kind, delta_millitokens, balance_after_millitokens, note, idempotency_key, actor_admin_id, metadata
  ) VALUES (
    p_target_user_id, p_kind, p_delta_millitokens, v_balance_after, p_reason, NULLIF(btrim(COALESCE(p_idempotency_key, '')), ''), p_admin_id,
    jsonb_build_object('admin_email', v_actor_email)
  ) RETURNING id INTO v_ledger_id;

  INSERT INTO public.admin_audit_logs (
    admin_user_id, admin_email, target_user_id, action_type, amount_millitokens, reason, metadata
  ) VALUES (
    p_admin_id, v_actor_email, p_target_user_id, p_kind, p_delta_millitokens, p_reason,
    jsonb_build_object('ledger_id', v_ledger_id, 'balance_after_millitokens', v_balance_after)
  );

  RETURN jsonb_build_object(
    'ok', true,
    'duplicate', false,
    'ledger_id', v_ledger_id,
    'balance_millitokens', v_balance_after
  );
END;
$$;

-- D) Atomic Voucher Redemption (prevents expired, disabled, duplicate per user, over-limit)
CREATE OR REPLACE FUNCTION public.redeem_voucher_atomic(
  p_user_id uuid,
  p_code text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean_code text;
  v_voucher public.vouchers%ROWTYPE;
  v_profile public.profiles%ROWTYPE;
  v_balance_after bigint;
  v_ledger_id uuid;
BEGIN
  v_clean_code := upper(btrim(COALESCE(p_code, '')));
  IF v_clean_code = '' THEN
    RAISE EXCEPTION 'Please enter a voucher code.';
  END IF;

  PERFORM set_config('clipthat.trusted_rpc', 'true', true);

  SELECT * INTO v_voucher FROM public.vouchers WHERE upper(code) = v_clean_code FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Voucher code was not found.';
  END IF;
  IF NOT v_voucher.is_active THEN
    RAISE EXCEPTION 'This voucher is currently disabled.';
  END IF;
  IF v_voucher.expires_at IS NOT NULL AND v_voucher.expires_at <= now() THEN
    RAISE EXCEPTION 'This voucher has expired.';
  END IF;
  IF v_voucher.redemption_count >= v_voucher.max_redemptions THEN
    RAISE EXCEPTION 'This voucher has reached its maximum redemption limit.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.voucher_redemptions WHERE voucher_id = v_voucher.id AND user_id = p_user_id
  ) THEN
    RAISE EXCEPTION 'You have already redeemed this voucher.';
  END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'User profile not found.';
  END IF;

  v_balance_after := v_profile.purchased_millitokens + v_profile.promo_millitokens + v_voucher.millitokens;

  UPDATE public.profiles
  SET promo_millitokens = promo_millitokens + v_voucher.millitokens,
      updated_at = now()
  WHERE id = p_user_id;

  UPDATE public.vouchers
  SET redemption_count = redemption_count + 1,
      updated_at = now()
  WHERE id = v_voucher.id;

  INSERT INTO public.token_ledger (
    user_id, kind, delta_millitokens, balance_after_millitokens, note, idempotency_key, metadata
  ) VALUES (
    p_user_id,
    'voucher_redemption',
    v_voucher.millitokens,
    v_balance_after,
    'Redeemed voucher ' || v_voucher.code,
    'voucher:' || v_voucher.id::text || ':' || p_user_id::text,
    jsonb_build_object('voucher_id', v_voucher.id, 'code', v_voucher.code)
  ) RETURNING id INTO v_ledger_id;

  INSERT INTO public.voucher_redemptions (
    voucher_id, user_id, millitokens, ledger_id
  ) VALUES (
    v_voucher.id, p_user_id, v_voucher.millitokens, v_ledger_id
  );

  RETURN jsonb_build_object(
    'ok', true,
    'code', v_voucher.code,
    'millitokens', v_voucher.millitokens,
    'balance_millitokens', v_balance_after
  );
END;
$$;

-- E) Atomic Referral Association (prevents self-referrals, duplicate referrals, changing referrers; rewards paused pending policy)
CREATE OR REPLACE FUNCTION public.claim_referral_atomic(
  p_referred_user_id uuid,
  p_referral_code text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean_code text;
  v_referrer public.profiles%ROWTYPE;
  v_referred public.profiles%ROWTYPE;
  v_referral_id uuid;
BEGIN
  v_clean_code := upper(btrim(COALESCE(p_referral_code, '')));
  IF v_clean_code = '' THEN
    RETURN jsonb_build_object('linked', false, 'reason', 'empty_code');
  END IF;

  PERFORM set_config('clipthat.trusted_rpc', 'true', true);

  SELECT * INTO v_referred FROM public.profiles WHERE id = p_referred_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('linked', false, 'reason', 'referred_not_found');
  END IF;

  IF v_referred.referred_by_user_id IS NOT NULL THEN
    RETURN jsonb_build_object('linked', false, 'reason', 'already_attributed');
  END IF;

  SELECT * INTO v_referrer FROM public.profiles WHERE upper(referral_code) = v_clean_code;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('linked', false, 'reason', 'code_not_found');
  END IF;

  IF v_referrer.id = p_referred_user_id THEN
    RETURN jsonb_build_object('linked', false, 'reason', 'self_referral_rejected');
  END IF;

  UPDATE public.profiles
  SET referred_by_user_id = v_referrer.id,
      updated_at = now()
  WHERE id = p_referred_user_id;

  INSERT INTO public.referrals (
    referrer_user_id,
    referred_user_id,
    referral_code_used,
    signup_status,
    first_topup_status,
    tokens_earned_millitokens,
    policy_status,
    verified_at
  ) VALUES (
    v_referrer.id,
    p_referred_user_id,
    v_referrer.referral_code,
    'verified',
    'not_completed',
    0,
    'rewards_paused_pending_policy',
    now()
  )
  ON CONFLICT (referred_user_id) DO NOTHING
  RETURNING id INTO v_referral_id;

  RETURN jsonb_build_object('linked', v_referral_id IS NOT NULL, 'referral_id', v_referral_id);
END;
$$;

-- Restrict RPC execute permissions from public/anon so only trusted server calls (service_role) invoke them
REVOKE ALL ON FUNCTION public.deduct_tokens_for_job_atomic(uuid, uuid, bigint, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.refund_tokens_for_job_atomic(uuid, uuid, numeric, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_adjust_tokens_atomic(uuid, uuid, bigint, text, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.redeem_voucher_atomic(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.claim_referral_atomic(uuid, text) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.deduct_tokens_for_job_atomic(uuid, uuid, bigint, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.refund_tokens_for_job_atomic(uuid, uuid, numeric, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.admin_adjust_tokens_atomic(uuid, uuid, bigint, text, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.redeem_voucher_atomic(uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.claim_referral_atomic(uuid, text) TO service_role;

-- 13. Explicit Schema, Table, Sequence & Default Privilege Grants
-- Fixes `permission denied for table ...` (42501) for service_role and authenticated clients
GRANT USAGE ON SCHEMA public TO postgres, anon, authenticated, service_role;
GRANT USAGE ON SCHEMA extensions TO postgres, anon, authenticated, service_role;

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC, anon, authenticated;

GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO postgres, service_role;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO postgres, service_role;

GRANT SELECT ON
  public.profiles,
  public.token_ledger,
  public.payment_transactions,
  public.voucher_redemptions,
  public.generation_jobs,
  public.referrals,
  public.referral_rewards,
  public.clipper_hub_waitlist
TO authenticated;

GRANT UPDATE (name, default_shorts, subtitle_settings, last_active_at) ON public.profiles TO authenticated;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  GRANT ALL PRIVILEGES ON TABLES TO postgres, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  GRANT ALL PRIVILEGES ON SEQUENCES TO postgres, service_role;


-- ============================================================================
-- VERIFIED ACCOUNT TEST_CREDIT PROCEDURE FOR 'legend1599' (Run ONLY if account exists!)
-- Notice: Never creates an account automatically; idempotent via idempotency_key.
-- DO $$
-- DECLARE
--   v_user_id uuid;
--   v_balance_after bigint;
-- BEGIN
--   SELECT p.id INTO v_user_id
--   FROM public.profiles p
--   JOIN auth.users u ON u.id = p.id
--   WHERE lower(p.email) = 'legend1599' OR lower(u.email) LIKE 'legend1599@%'
--   LIMIT 1;
--
--   IF v_user_id IS NULL THEN
--     RAISE NOTICE 'No verified account matching legend1599 exists in auth.users/profiles.';
--     RETURN;
--   END IF;
--
--   IF EXISTS (SELECT 1 FROM public.token_ledger WHERE idempotency_key = 'test_credit:legend1599:100') THEN
--     RAISE NOTICE 'TEST_CREDIT already applied idempotently for legend1599.';
--     RETURN;
--   END IF;
--
--   PERFORM set_config('clipthat.trusted_rpc', 'true', true);
--   UPDATE public.profiles
--   SET promo_millitokens = promo_millitokens + 100000, updated_at = now()
--   WHERE id = v_user_id
--   RETURNING (purchased_millitokens + promo_millitokens) INTO v_balance_after;
--
--   INSERT INTO public.token_ledger (user_id, kind, delta_millitokens, balance_after_millitokens, note, idempotency_key)
--   VALUES (v_user_id, 'test_credit', 100000, v_balance_after, 'TEST_CREDIT: Initial 100 test tokens for verified legend1599 account', 'test_credit:legend1599:100');
-- END $$;
