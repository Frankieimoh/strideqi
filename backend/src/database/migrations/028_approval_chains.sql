-- 028: Approval chains (StrideQI design, Part 3, built 9 December 2026).
--
-- A chain is the existing approval_workflows row with its steps. The chain
-- with no state is the default; the Super Administrator can give a state its
-- own chain. Each step is one role at one org unit level, with a name and a
-- number of days. A plan keeps a copy of its chain when it is submitted
-- (plan_approval_instances.workflow_snapshot), so a change to a chain only
-- affects plans submitted after it. Nothing is removed.
-- Safe to run more than once.

BEGIN;

ALTER TABLE approval_workflow_steps ADD COLUMN IF NOT EXISTS level_id uuid REFERENCES org_unit_levels(id);
ALTER TABLE approval_workflow_steps ADD COLUMN IF NOT EXISTS name varchar(80);
ALTER TABLE approval_workflows ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE approval_workflows ADD COLUMN IF NOT EXISTS updated_by uuid REFERENCES users(id);

-- Today's three steps: the LGA CQI Supervisor at LGA level, then the State
-- CQI Coordinator and the GON Administrator at State level.
UPDATE approval_workflow_steps s
SET level_id = (SELECT id FROM org_unit_levels WHERE code = CASE r.code WHEN 'lga_supervisor' THEN 'lga' ELSE 'state' END)
FROM roles r
WHERE r.id = s.reviewer_role_id AND s.level_id IS NULL;

UPDATE approval_workflow_steps s
SET name = CASE r.code
  WHEN 'lga_supervisor' THEN 'LGA review'
  WHEN 'state_coordinator' THEN 'State CQI Coordinator review'
  WHEN 'gon_administrator' THEN 'GON final approval'
  ELSE r.name END
FROM roles r
WHERE r.id = s.reviewer_role_id AND s.name IS NULL;

UPDATE approval_workflows SET name = 'Default approval chain'
WHERE state_id IS NULL AND program_id IS NULL AND name = 'ECEWS Bridge CQI - Four-Level Approval';

ALTER TABLE approval_workflow_steps ALTER COLUMN level_id SET NOT NULL;
ALTER TABLE approval_workflow_steps ALTER COLUMN name SET NOT NULL;

-- A role appears once in a chain, so each stage has one clear reviewer.
CREATE UNIQUE INDEX IF NOT EXISTS ux_workflow_steps_role ON approval_workflow_steps(workflow_id, reviewer_role_id);
-- One active chain per state (and one default).
CREATE UNIQUE INDEX IF NOT EXISTS ux_workflows_one_per_state
  ON approval_workflows (COALESCE(state_id, '00000000-0000-0000-0000-000000000000'::uuid))
  WHERE is_active AND program_id IS NULL;

COMMIT;
