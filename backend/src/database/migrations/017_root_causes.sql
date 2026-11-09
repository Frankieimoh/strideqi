-- 017: Root cause analysis (agreed 9 November 2026).
-- Adds fishbone root causes to plans, links activities to the causes they
-- address, and adds expected output and "how often" to activities.
-- Plans record how the gap was found and can be marked as the training
-- example. Templates can be flagged as needing the CQI Coordinator's review.
-- Safe to run more than once.

BEGIN;

CREATE TABLE IF NOT EXISTS cqi_root_causes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_id uuid NOT NULL REFERENCES cqi_plans(id),
  category varchar(30) NOT NULL CHECK (category IN (
    'health_workers', 'clients_community', 'processes', 'tools_supplies',
    'documentation_data', 'management_policy', 'environment'
  )),
  statement varchar(500) NOT NULL CHECK (length(btrim(statement)) >= 3),
  gap_note text,
  is_priority boolean NOT NULL DEFAULT false,
  position integer NOT NULL DEFAULT 0,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, plan_id)
);

CREATE INDEX IF NOT EXISTS idx_root_causes_plan ON cqi_root_causes(plan_id, position);

-- An activity and a cause must belong to the same plan.
CREATE TABLE IF NOT EXISTS action_root_causes (
  action_plan_id uuid NOT NULL,
  root_cause_id uuid NOT NULL,
  plan_id uuid NOT NULL,
  PRIMARY KEY (action_plan_id, root_cause_id),
  FOREIGN KEY (root_cause_id, plan_id) REFERENCES cqi_root_causes(id, plan_id) ON DELETE CASCADE
);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'uq_action_plans_id_plan') THEN
    ALTER TABLE action_plans ADD CONSTRAINT uq_action_plans_id_plan UNIQUE (id, plan_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_action_root_causes_action') THEN
    ALTER TABLE action_root_causes ADD CONSTRAINT fk_action_root_causes_action
      FOREIGN KEY (action_plan_id, plan_id) REFERENCES action_plans(id, plan_id) ON DELETE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_action_root_causes_cause ON action_root_causes(root_cause_id);

ALTER TABLE action_plans ADD COLUMN IF NOT EXISTS expected_output varchar(500);
ALTER TABLE action_plans ADD COLUMN IF NOT EXISTS frequency varchar(20);
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'action_plans_frequency_check') THEN
    ALTER TABLE action_plans ADD CONSTRAINT action_plans_frequency_check
      CHECK (frequency IS NULL OR frequency IN ('once', 'daily', 'weekly', 'monthly', 'every_visit'));
  END IF;
END $$;

ALTER TABLE cqi_plans ADD COLUMN IF NOT EXISTS gap_source varchar(30);
ALTER TABLE cqi_plans ADD COLUMN IF NOT EXISTS gap_source_note varchar(300);
ALTER TABLE cqi_plans ADD COLUMN IF NOT EXISTS is_example boolean NOT NULL DEFAULT false;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'cqi_plans_gap_source_check') THEN
    ALTER TABLE cqi_plans ADD CONSTRAINT cqi_plans_gap_source_check
      CHECK (gap_source IS NULL OR gap_source IN (
        'self_assessment', 'supervisory_visit', 'recommendation', 'dqa', 'client_feedback', 'other'
      ));
  END IF;
END $$;

-- Only one training example plan.
CREATE UNIQUE INDEX IF NOT EXISTS ux_cqi_plans_one_example ON cqi_plans(is_example) WHERE is_example;

-- A reviewer's return comment can point at one root cause.
ALTER TABLE plan_approval_actions ADD COLUMN IF NOT EXISTS root_cause_id uuid
  REFERENCES cqi_root_causes(id) ON DELETE SET NULL;

-- Template content written by developers waits for the CQI Coordinator's check.
ALTER TABLE cqi_templates ADD COLUMN IF NOT EXISTS needs_review boolean NOT NULL DEFAULT false;

COMMIT;
