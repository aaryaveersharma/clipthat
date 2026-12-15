-- Repair databases that still have an older scale check constraint.
DO $$
DECLARE
  v_constraint_name text;
BEGIN
  FOR v_constraint_name IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.brand_logo_configs'::regclass
      AND contype = 'c'
      AND position('scale' IN pg_get_constraintdef(oid)) > 0
  LOOP
    EXECUTE format(
      'ALTER TABLE public.brand_logo_configs DROP CONSTRAINT %I',
      v_constraint_name
    );
  END LOOP;
END;
$$;

ALTER TABLE public.brand_logo_configs
  ADD CONSTRAINT brand_logo_configs_scale_check CHECK (scale BETWEEN 0.65 AND 3);
