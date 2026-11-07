-- 008_action_objective_link.sql
-- Records schema changes that were applied to the development database by
-- hand and never captured in a migration: linking action plans to SMART
-- objectives and preventing duplicate objectives in a plan.
-- Every statement is idempotent, so this is a no-op on a database that
-- already has these objects.
BEGIN;

ALTER TABLE action_plans ADD COLUMN IF NOT EXISTS objective_id uuid;

CREATE INDEX IF NOT EXISTS idx_action_plans_objective_id
  ON action_plans (objective_id);

CREATE UNIQUE INDEX IF NOT EXISTS uq_cqi_objectives_id_plan
  ON cqi_objectives (id, plan_id);

CREATE UNIQUE INDEX IF NOT EXISTS uq_cqi_objectives_plan_statement
  ON cqi_objectives (plan_id, lower(btrim(statement)));

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_action_plans_objective_plan'
  ) THEN
    ALTER TABLE action_plans
      ADD CONSTRAINT fk_action_plans_objective_plan
      FOREIGN KEY (objective_id, plan_id) REFERENCES cqi_objectives (id, plan_id);
  END IF;
END $$;

COMMIT;
