-- Extend existing logo settings to cover every PNG image placement in the app,
-- including each logo/icon used in the Built for Every Frame showcase and grain tile.
ALTER TABLE public.brand_logo_configs
  DROP CONSTRAINT IF EXISTS brand_logo_configs_placement_check;

ALTER TABLE public.brand_logo_configs
  ADD CONSTRAINT brand_logo_configs_placement_check CHECK (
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
  );

INSERT INTO public.brand_logo_configs (placement)
VALUES
  ('showcase_logo'),
  ('showcase_badge'),
  ('showcase_billboard'),
  ('showcase_hand'),
  ('showcase_app_icon'),
  ('grain_tile')
ON CONFLICT (placement) DO NOTHING;
