-- ClipThat Global App Settings Migration
-- Safe & idempotent for existing production databases.
-- Stores global admin-configurable UI defaults such as default caption selection page (1 or 2).

CREATE TABLE IF NOT EXISTS public.app_settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_by uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.app_settings (key, value)
VALUES ('default_caption_page', '{"page": 1}'::jsonb)
ON CONFLICT (key) DO UPDATE SET value = '{"page": 1}'::jsonb;

ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public can read app_settings" ON public.app_settings;
CREATE POLICY "Public can read app_settings"
  ON public.app_settings
  FOR SELECT
  TO anon, authenticated
  USING (true);

REVOKE ALL ON public.app_settings FROM anon, authenticated;
GRANT SELECT ON public.app_settings TO anon, authenticated;
GRANT ALL ON public.app_settings TO service_role;
