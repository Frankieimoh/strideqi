-- 004_readable_references.sql
-- Apply ONCE after taking a PostgreSQL backup. Transactional and non-destructive.
-- Global sequences give distinct references across states and facilities.
-- Reference numbers are permanent and do not replace UUID primary keys.
BEGIN;

ALTER TABLE public.cqi_plans ADD COLUMN IF NOT EXISTS reference_no varchar(40);
ALTER TABLE public.action_plans ADD COLUMN IF NOT EXISTS reference_no varchar(40);

CREATE SEQUENCE IF NOT EXISTS public.cqi_plan_reference_seq;
CREATE SEQUENCE IF NOT EXISTS public.action_plan_reference_seq;

-- Make the migration safe if it is re-run after earlier references were generated.
SELECT setval('public.cqi_plan_reference_seq',
  GREATEST(
    COALESCE((SELECT max(substring(reference_no from '([0-9]+)$')::bigint)
      FROM public.cqi_plans WHERE reference_no ~ '^CQI-[A-Z0-9]+-[0-9]{4}-[0-9]+$'), 0),
    (SELECT last_value FROM public.cqi_plan_reference_seq)
  ), true);
SELECT setval('public.action_plan_reference_seq',
  GREATEST(
    COALESCE((SELECT max(substring(reference_no from '([0-9]+)$')::bigint)
      FROM public.action_plans WHERE reference_no ~ '^ACT-[A-Z0-9]+-[0-9]{4}-[0-9]+$'), 0),
    (SELECT last_value FROM public.action_plan_reference_seq)
  ), true);

CREATE OR REPLACE FUNCTION public.assign_cqi_plan_reference()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_state_code text;
BEGIN
  IF NEW.reference_no IS NOT NULL THEN RETURN NEW; END IF;
  SELECT upper(s.code) INTO v_state_code
  FROM public.facilities f
  JOIN public.lgas l ON l.id = f.lga_id
  JOIN public.states s ON s.id = l.state_id
  WHERE f.id = NEW.facility_id;
  IF v_state_code IS NULL THEN
    RAISE EXCEPTION 'Cannot generate CQI reference: facility % has no state', NEW.facility_id;
  END IF;
  NEW.reference_no := 'CQI-' || v_state_code || '-' ||
    to_char(COALESCE(NEW.created_at, now()), 'YYYY') || '-' ||
    lpad(nextval('public.cqi_plan_reference_seq')::text, 5, '0');
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.assign_action_plan_reference()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_state_code text;
BEGIN
  IF NEW.reference_no IS NOT NULL THEN RETURN NEW; END IF;
  SELECT upper(s.code) INTO v_state_code
  FROM public.cqi_plans p
  JOIN public.facilities f ON f.id = p.facility_id
  JOIN public.lgas l ON l.id = f.lga_id
  JOIN public.states s ON s.id = l.state_id
  WHERE p.id = NEW.plan_id;
  IF v_state_code IS NULL THEN
    RAISE EXCEPTION 'Cannot generate action reference: plan % has no state', NEW.plan_id;
  END IF;
  NEW.reference_no := 'ACT-' || v_state_code || '-' ||
    to_char(COALESCE(NEW.created_at, now()), 'YYYY') || '-' ||
    lpad(nextval('public.action_plan_reference_seq')::text, 5, '0');
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_assign_cqi_plan_reference ON public.cqi_plans;
CREATE TRIGGER trg_assign_cqi_plan_reference
BEFORE INSERT OR UPDATE ON public.cqi_plans
FOR EACH ROW EXECUTE FUNCTION public.assign_cqi_plan_reference();

DROP TRIGGER IF EXISTS trg_assign_action_plan_reference ON public.action_plans;
CREATE TRIGGER trg_assign_action_plan_reference
BEFORE INSERT OR UPDATE ON public.action_plans
FOR EACH ROW EXECUTE FUNCTION public.assign_action_plan_reference();

-- Backfill existing records in stable chronological order. Sequences allocate
-- unique values; numbers need not be gap-free.
DO $$
DECLARE rec record;
BEGIN
  FOR rec IN SELECT id FROM public.cqi_plans WHERE reference_no IS NULL ORDER BY created_at, id LOOP
    UPDATE public.cqi_plans SET reference_no = NULL WHERE id = rec.id;
  END LOOP;
  FOR rec IN SELECT id FROM public.action_plans WHERE reference_no IS NULL ORDER BY created_at, id LOOP
    UPDATE public.action_plans SET reference_no = NULL WHERE id = rec.id;
  END LOOP;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS ux_cqi_plans_reference_no ON public.cqi_plans(reference_no);
CREATE UNIQUE INDEX IF NOT EXISTS ux_action_plans_reference_no ON public.action_plans(reference_no);
ALTER TABLE public.cqi_plans ALTER COLUMN reference_no SET NOT NULL;
ALTER TABLE public.action_plans ALTER COLUMN reference_no SET NOT NULL;
COMMIT;
