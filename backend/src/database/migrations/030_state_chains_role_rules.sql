-- 030: One approval chain per state, and roles shaped by the Super
-- Administrator (agreed with Frank on 10 December 2026).
--
-- Chains: there is no default chain any more. Every state that used the
-- default gets its own copy of it, so nothing changes for plans today; then
-- the default is switched off. A state without a chain cannot submit plans
-- until the Super Administrator sets one.
--
-- Roles: what a role can do now lives in the roles table, not in the code:
--   plan_access          'area' (all plans in their area), 'at_step' (only
--                        plans that reach a step of theirs) or 'none'
--   can_edit_facilities  edits facilities in their state
--   can_assign_roles     gives roles to people in their state
-- The values below are what the code did until now, so nobody sees a change
-- until the Super Administrator changes a role. Whether a role reviews plans
-- comes only from the approval chains. The Facility CQI Focal Person, the
-- Facility CQI Team Member, the M&E Officer and the Super Administrator keep
-- their fixed jobs (the code checks that, not these columns).
-- Safe to run more than once.

BEGIN;

ALTER TABLE roles ADD COLUMN IF NOT EXISTS plan_access text NOT NULL DEFAULT 'area';
ALTER TABLE roles ADD COLUMN IF NOT EXISTS can_edit_facilities boolean NOT NULL DEFAULT false;
ALTER TABLE roles ADD COLUMN IF NOT EXISTS can_assign_roles boolean NOT NULL DEFAULT false;
ALTER TABLE roles DROP CONSTRAINT IF EXISTS roles_plan_access_known;
ALTER TABLE roles ADD CONSTRAINT roles_plan_access_known CHECK (plan_access IN ('area', 'at_step', 'none'));
-- Reviewing is decided by the chains now, so this old rule goes.
ALTER TABLE roles DROP CONSTRAINT IF EXISTS roles_reviewers_see_plans;

-- Set only while every role still has the column defaults, so a second run
-- does not undo changes the Super Administrator made since.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM roles WHERE plan_access <> 'area' OR can_edit_facilities OR can_assign_roles) THEN
    UPDATE roles SET plan_access = 'at_step' WHERE code = 'gon_administrator';
    UPDATE roles SET can_edit_facilities = true, can_assign_roles = true WHERE code = 'state_coordinator';
    UPDATE roles SET plan_access = CASE WHEN can_view_plans THEN 'area' ELSE 'none' END WHERE NOT is_builtin;
  END IF;
END $$;

-- Every state gets its own copy of the default chain where it has none.
DO $$
DECLARE
  def uuid;
  st record;
  w uuid;
BEGIN
  SELECT id INTO def FROM approval_workflows
   WHERE state_id IS NULL AND program_id IS NULL AND is_active
   ORDER BY created_at DESC LIMIT 1;
  IF def IS NULL THEN RETURN; END IF;
  FOR st IN
    SELECT s.id, s.name FROM states s
    WHERE NOT EXISTS (SELECT 1 FROM approval_workflows x WHERE x.state_id = s.id AND x.is_active AND x.program_id IS NULL)
  LOOP
    INSERT INTO approval_workflows (name, state_id, program_id, is_active)
    VALUES (st.name || ' approval chain', st.id, NULL, true) RETURNING id INTO w;
    INSERT INTO approval_workflow_steps (workflow_id, step_order, reviewer_role_id, due_days, level_id, name)
    SELECT w, step_order, reviewer_role_id, due_days, level_id, name
    FROM approval_workflow_steps WHERE workflow_id = def;
  END LOOP;
  UPDATE approval_workflows SET is_active = false, updated_at = now() WHERE id = def;
END $$;

COMMIT;
