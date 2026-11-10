-- 020: results against each SMART objective, and M&E verification
-- (requirements section 13, agreed 7 November 2026; details agreed 10 November 2026).
-- Each objective is the plan's measure. The Facility Focal Person records the
-- baseline (needed before the plan is submitted), a result for each month while
-- the plan runs, and the endline, each as numbers with where they came from.
-- An M&E Officer whose area covers the facility verifies or returns each one.
-- Numbers only: no files. Clinical reports are never uploaded.
-- Safe to run more than once.

BEGIN;

CREATE TABLE IF NOT EXISTS objective_results (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_id uuid NOT NULL REFERENCES cqi_plans(id) ON DELETE CASCADE,
  objective_id uuid NOT NULL,
  kind varchar(10) NOT NULL CHECK (kind IN ('baseline', 'monthly', 'endline')),
  period_start date NOT NULL,
  period_end date NOT NULL,
  numerator numeric(16,4),
  denominator numeric(16,4),
  value numeric(16,4) NOT NULL,
  source_note text NOT NULL CHECK (char_length(btrim(source_note)) BETWEEN 3 AND 300),
  note text CHECK (note IS NULL OR char_length(note) <= 1000),
  status varchar(10) NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'verified', 'returned')),
  recorded_by uuid NOT NULL REFERENCES users(id),
  recorded_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES users(id),
  updated_at timestamptz NOT NULL DEFAULT now(),
  reviewed_by uuid REFERENCES users(id),
  reviewed_at timestamptz,
  review_comment text CHECK (review_comment IS NULL OR char_length(review_comment) <= 1000),
  CONSTRAINT objective_results_objective_fk FOREIGN KEY (objective_id, plan_id)
    REFERENCES cqi_objectives (id, plan_id) ON DELETE CASCADE,
  CHECK (period_end >= period_start),
  CHECK (denominator IS NULL OR denominator > 0),
  CHECK (numerator IS NULL OR numerator >= 0),
  CHECK ((numerator IS NULL) = (denominator IS NULL)),
  CHECK (numerator IS NULL OR numerator <= denominator)
);

-- One baseline and one endline per objective; one result per month.
CREATE UNIQUE INDEX IF NOT EXISTS uq_objective_results_baseline
  ON objective_results (objective_id) WHERE kind = 'baseline';
CREATE UNIQUE INDEX IF NOT EXISTS uq_objective_results_endline
  ON objective_results (objective_id) WHERE kind = 'endline';
CREATE UNIQUE INDEX IF NOT EXISTS uq_objective_results_month
  ON objective_results (objective_id, period_start) WHERE kind = 'monthly';
CREATE INDEX IF NOT EXISTS idx_objective_results_plan ON objective_results (plan_id);
CREATE INDEX IF NOT EXISTS idx_objective_results_status ON objective_results (status);

COMMIT;
