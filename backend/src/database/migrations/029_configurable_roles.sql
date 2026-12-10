-- 029: Configurable roles (StrideQI design, Part 2, built 9 December 2026).
--
-- The nine roles StrideQI was built with stay as they are: the Super
-- Administrator can rename them and describe them, but what they can do is
-- fixed in the code. The Super Administrator can also add new roles: a name,
-- the levels the role is given at, whether its holders see the plans in their
-- area, and whether it can be a step in an approval chain. A new role is
-- given by the Super Administrator only. Nothing is removed.
-- Safe to run more than once.

BEGIN;

ALTER TABLE roles ADD COLUMN IF NOT EXISTS description text;
ALTER TABLE roles ADD COLUMN IF NOT EXISTS is_builtin boolean NOT NULL DEFAULT false;
ALTER TABLE roles ADD COLUMN IF NOT EXISTS levels text[] NOT NULL DEFAULT '{}';
ALTER TABLE roles ADD COLUMN IF NOT EXISTS can_view_plans boolean NOT NULL DEFAULT false;
ALTER TABLE roles ADD COLUMN IF NOT EXISTS can_review boolean NOT NULL DEFAULT false;
ALTER TABLE roles ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true;
ALTER TABLE roles ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE roles ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE roles ADD COLUMN IF NOT EXISTS updated_by uuid REFERENCES users(id);

-- The built-in roles, with the levels and permissions the code gives them.
-- (For built-in roles these columns are for display; the code decides.)
UPDATE roles r SET is_builtin = true, levels = v.levels, can_view_plans = v.can_view, can_review = v.can_review
FROM (VALUES
  ('super_admin',          ARRAY['national'],              true,  false),
  ('national_admin',       ARRAY['national'],              true,  true),
  ('state_admin',          ARRAY['state'],                 true,  true),
  ('state_coordinator',    ARRAY['state'],                 true,  true),
  ('gon_administrator',    ARRAY['state'],                 false, true),
  ('me_officer',           ARRAY['national','state','lga'], true, true),
  ('lga_supervisor',       ARRAY['lga'],                   true,  true),
  ('facility_focal',       ARRAY['facility'],              true,  false),
  ('facility_team_member', ARRAY['facility'],              true,  false)
) AS v(code, levels, can_view, can_review)
WHERE r.code = v.code;

ALTER TABLE roles DROP CONSTRAINT IF EXISTS roles_levels_known;
ALTER TABLE roles ADD CONSTRAINT roles_levels_known
  CHECK (levels <@ ARRAY['national','state','lga','facility']::text[]);
-- A role that reviews plans must also see them.
ALTER TABLE roles DROP CONSTRAINT IF EXISTS roles_reviewers_see_plans;
ALTER TABLE roles ADD CONSTRAINT roles_reviewers_see_plans
  CHECK (is_builtin OR NOT can_review OR can_view_plans);

CREATE UNIQUE INDEX IF NOT EXISTS ux_roles_name ON roles (lower(name));

COMMIT;
