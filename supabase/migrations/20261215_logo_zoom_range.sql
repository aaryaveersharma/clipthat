-- Allow the live PNG editor to zoom placements up to 300%.
ALTER TABLE public.brand_logo_configs
  DROP CONSTRAINT IF EXISTS brand_logo_configs_scale_check;

ALTER TABLE public.brand_logo_configs
  ADD CONSTRAINT brand_logo_configs_scale_check CHECK (scale BETWEEN 0.65 AND 3);
