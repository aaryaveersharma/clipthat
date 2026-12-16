-- ClipThat Per-User Video Duration Limits Migration
-- Safe & idempotent for existing production databases.
-- Global default remains 1800 seconds (30 minutes).
-- Admins may assign 1800 (30 min), 3600 (60 min), 7200 (2 hours), or 10800 (3 hours) per account.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS max_video_duration_sec integer NOT NULL DEFAULT 1800;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'profiles_max_video_duration_sec_check'
      AND conrelid = 'public.profiles'::regclass
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_max_video_duration_sec_check
      CHECK (max_video_duration_sec IN (1800, 3600, 7200, 10800));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS profiles_max_video_duration_idx
  ON public.profiles (max_video_duration_sec);

-- Ensure authenticated/anon client requests cannot modify max_video_duration_sec directly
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
      OR NEW.max_video_duration_sec IS DISTINCT FROM OLD.max_video_duration_sec
    THEN
      RAISE EXCEPTION 'Unauthorized modification of protected profile fields.';
    END IF;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

REVOKE UPDATE (max_video_duration_sec) ON public.profiles FROM anon, authenticated;
