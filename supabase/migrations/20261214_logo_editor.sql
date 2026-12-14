-- Persistent, per-placement website logo configuration.
CREATE TABLE IF NOT EXISTS public.brand_logo_configs (
  placement text PRIMARY KEY CHECK (
    placement IN (
      'landing_navbar',
      'footer',
      'workspace_header',
      'workspace_menu',
      'auth',
      'password_reset',
      'showcase_logo',
      'showcase_badge',
      'showcase_billboard',
      'showcase_hand',
      'showcase_app_icon',
      'grain_tile'
    )
  ),
  image_url text NULL,
  offset_x numeric(6, 2) NOT NULL DEFAULT 0 CHECK (offset_x BETWEEN -28 AND 28),
  offset_y numeric(6, 2) NOT NULL DEFAULT 0 CHECK (offset_y BETWEEN -28 AND 28),
  scale numeric(4, 2) NOT NULL DEFAULT 1 CHECK (scale BETWEEN 0.65 AND 1.5),
  version bigint NOT NULL DEFAULT 1 CHECK (version >= 1),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.brand_logo_configs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS brand_logo_configs_public_read ON public.brand_logo_configs;
CREATE POLICY brand_logo_configs_public_read ON public.brand_logo_configs
  FOR SELECT TO anon, authenticated USING (true);

INSERT INTO public.brand_logo_configs (placement)
VALUES
  ('landing_navbar'),
  ('footer'),
  ('workspace_header'),
  ('workspace_menu'),
  ('auth'),
  ('password_reset'),
  ('showcase_logo'),
  ('showcase_badge'),
  ('showcase_billboard'),
  ('showcase_hand'),
  ('showcase_app_icon'),
  ('grain_tile')
ON CONFLICT (placement) DO NOTHING;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'clipthat-logo-assets',
  'clipthat-logo-assets',
  true,
  5242880,
  ARRAY['image/png', 'image/jpeg', 'image/webp']
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;
