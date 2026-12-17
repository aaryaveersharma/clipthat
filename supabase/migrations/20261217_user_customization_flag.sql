-- ClipThat User Customization History Flag Migration
-- Safe & idempotent for existing production databases.
-- Tracks whether a user has explicitly saved or configured their default preferences
-- so dashboard auto-scroll only assists first-time users who have neither configured
-- preferences nor generated any video before.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS preferences_configured boolean NOT NULL DEFAULT false;

-- Backfill existing users who already customized preferences or generated videos
UPDATE public.profiles p
SET preferences_configured = true
WHERE p.preferences_configured = false
  AND (
    p.default_shorts <> 5
    OR COALESCE(p.subtitle_settings->>'fontFamily', 'DejaVu Sans') <> 'DejaVu Sans'
    OR upper(COALESCE(p.subtitle_settings->>'textColor', '#FFFFFF')) <> '#FFFFFF'
    OR upper(COALESCE(p.subtitle_settings->>'outlineColor', '#000000')) <> '#000000'
    OR COALESCE(p.subtitle_settings->>'position', 'bottom') <> 'bottom'
    OR COALESCE(p.subtitle_settings->>'size', 'standard') <> 'standard'
    OR COALESCE((p.subtitle_settings->>'bgBox')::boolean, false) <> false
    OR p.total_used_millitokens > 0
    OR EXISTS (
      SELECT 1 FROM public.generation_jobs gj WHERE gj.user_id = p.id
    )
  );

GRANT UPDATE (name, default_shorts, subtitle_settings, preferences_configured, last_active_at)
  ON public.profiles TO authenticated;
