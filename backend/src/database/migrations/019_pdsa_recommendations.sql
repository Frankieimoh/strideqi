-- 019: PDSA cycles on activities, and recommendations (agreed 9 November 2026).
-- PDSA: the existing pdsa_cycles table (one row per cycle) is tied to an
-- activity and gains the fields of each step. Recommendations: the
-- supervisory team's advice to a state, LGA, facility or plan, tracked from
-- open to addressed. Safe to run more than once.

BEGIN;

-- ---------------------------------------------------------------- PDSA

ALTER TABLE pdsa_cycles ADD COLUMN IF NOT EXISTS action_plan_id uuid REFERENCES action_plans(id) ON DELETE CASCADE;
ALTER TABLE pdsa_cycles ADD COLUMN IF NOT EXISTS prediction text;
ALTER TABLE pdsa_cycles ADD COLUMN IF NOT EXISTS measure text;
ALTER TABLE pdsa_cycles ADD COLUMN IF NOT EXISTS started_on date;
ALTER TABLE pdsa_cycles ADD COLUMN IF NOT EXISTS ended_on date;
ALTER TABLE pdsa_cycles ADD COLUMN IF NOT EXISTS result_numerator integer;
ALTER TABLE pdsa_cycles ADD COLUMN IF NOT EXISTS result_denominator integer;
ALTER TABLE pdsa_cycles ADD COLUMN IF NOT EXISTS expectation varchar(10);
ALTER TABLE pdsa_cycles ADD COLUMN IF NOT EXISTS decision varchar(10);
ALTER TABLE pdsa_cycles ADD COLUMN IF NOT EXISTS created_by uuid REFERENCES users(id);
ALTER TABLE pdsa_cycles ADD COLUMN IF NOT EXISTS updated_by uuid REFERENCES users(id);
ALTER TABLE pdsa_cycles ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE pdsa_cycles ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE pdsa_cycles ADD COLUMN IF NOT EXISTS completed_at timestamptz;

DO $$
BEGIN
  -- Cycles are numbered per activity now, not per plan.
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'pdsa_cycles_plan_id_cycle_no_key') THEN
    ALTER TABLE pdsa_cycles DROP CONSTRAINT pdsa_cycles_plan_id_cycle_no_key;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'pdsa_cycles_action_cycle_key') THEN
    ALTER TABLE pdsa_cycles ADD CONSTRAINT pdsa_cycles_action_cycle_key UNIQUE (action_plan_id, cycle_no);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'pdsa_cycles_expectation_check') THEN
    ALTER TABLE pdsa_cycles ADD CONSTRAINT pdsa_cycles_expectation_check
      CHECK (expectation IS NULL OR expectation IN ('better', 'as', 'worse'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'pdsa_cycles_decision_check') THEN
    ALTER TABLE pdsa_cycles ADD CONSTRAINT pdsa_cycles_decision_check
      CHECK (decision IS NULL OR decision IN ('adopt', 'adapt', 'abandon'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'pdsa_cycles_result_check') THEN
    ALTER TABLE pdsa_cycles ADD CONSTRAINT pdsa_cycles_result_check CHECK (
      (result_numerator IS NULL AND result_denominator IS NULL)
      OR (result_denominator > 0 AND result_numerator >= 0 AND result_numerator <= result_denominator)
    );
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_pdsa_cycles_action ON pdsa_cycles(action_plan_id, cycle_no);

-- ---------------------------------------------------------------- Recommendations

CREATE TABLE IF NOT EXISTS recommendations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  author_id uuid NOT NULL REFERENCES users(id),
  author_role varchar(40) NOT NULL,
  target_type varchar(10) NOT NULL CHECK (target_type IN ('state', 'lga', 'facility', 'plan')),
  state_id uuid NOT NULL REFERENCES states(id),
  lga_id uuid REFERENCES lgas(id),
  facility_id uuid REFERENCES facilities(id),
  plan_id uuid REFERENCES cqi_plans(id),
  kind varchar(20) NOT NULL DEFAULT 'general' CHECK (kind IN ('general', 'start_project')),
  title varchar(200) NOT NULL CHECK (length(btrim(title)) >= 5),
  body text NOT NULL CHECK (length(btrim(body)) >= 10),
  due_date date,
  status varchar(20) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'acknowledged', 'addressed', 'withdrawn')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (target_type = 'state' AND lga_id IS NULL AND facility_id IS NULL AND plan_id IS NULL)
    OR (target_type = 'lga' AND lga_id IS NOT NULL AND facility_id IS NULL AND plan_id IS NULL)
    OR (target_type = 'facility' AND lga_id IS NOT NULL AND facility_id IS NOT NULL AND plan_id IS NULL)
    OR (target_type = 'plan' AND lga_id IS NOT NULL AND facility_id IS NOT NULL AND plan_id IS NOT NULL)
  ),
  CHECK (kind = 'general' OR target_type = 'facility')
);

CREATE INDEX IF NOT EXISTS idx_recommendations_state ON recommendations(state_id, status);
CREATE INDEX IF NOT EXISTS idx_recommendations_facility ON recommendations(facility_id) WHERE facility_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_recommendations_author ON recommendations(author_id);

-- Every step on a recommendation, with what was said.
CREATE TABLE IF NOT EXISTS recommendation_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recommendation_id uuid NOT NULL REFERENCES recommendations(id),
  actor_id uuid NOT NULL REFERENCES users(id),
  action varchar(20) NOT NULL CHECK (action IN ('created', 'acknowledged', 'responded', 'addressed', 'reopened', 'withdrawn', 'plan_started')),
  comments text,
  plan_id uuid REFERENCES cqi_plans(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_recommendation_events_rec ON recommendation_events(recommendation_id, created_at);

-- A plan started from a "start a CQI project" recommendation.
ALTER TABLE cqi_plans ADD COLUMN IF NOT EXISTS recommendation_id uuid REFERENCES recommendations(id);

COMMIT;
