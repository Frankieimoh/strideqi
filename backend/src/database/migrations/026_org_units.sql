-- 026: Org Unit hierarchy, step 1 (StrideQI design, 8 December 2026).
--
-- Every place becomes an org unit in one tree: Nigeria at the top, then
-- states, LGAs and facilities. Each unit keeps ancestor_ids, the list of all
-- units above it (top first), so "does this user's unit cover that place?" is
-- one check: target.id = my_unit OR target.ancestor_ids @> ARRAY[my_unit].
--
-- Nothing is removed. states, lgas and facilities keep their rows and gain
-- org_unit_id. user_role_assignments, role_assignment_history and cqi_plans
-- also gain org_unit_id.
--
-- Until the application code writes org units itself (later steps), triggers
-- keep everything in step: adding or renaming a state, LGA or facility
-- updates its org unit, and every new role assignment, history row or plan is
-- given the org unit of its place. The app keeps working exactly as before.
--
-- Safe to run more than once.

BEGIN;

-- 1. Levels -----------------------------------------------------------------

CREATE TABLE IF NOT EXISTS org_unit_levels (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  depth integer NOT NULL CHECK (depth > 0),
  -- code matches user_role_assignments.scope_type for the first four levels
  code varchar(30) NOT NULL UNIQUE CHECK (code ~ '^[a-z][a-z0-9_]*$'),
  name varchar(60) NOT NULL UNIQUE,
  plural_name varchar(60) NOT NULL,
  plans_made_here boolean NOT NULL DEFAULT false,
  code_in_plan_reference boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT org_unit_levels_depth_key UNIQUE (depth) DEFERRABLE INITIALLY DEFERRED
);

-- Only one level is where plans are made, and only one gives its code to
-- plan references.
CREATE UNIQUE INDEX IF NOT EXISTS ux_levels_plans_made_here
  ON org_unit_levels ((true)) WHERE plans_made_here;
CREATE UNIQUE INDEX IF NOT EXISTS ux_levels_code_in_reference
  ON org_unit_levels ((true)) WHERE code_in_plan_reference;

INSERT INTO org_unit_levels (depth, code, name, plural_name, plans_made_here, code_in_plan_reference) VALUES
  (1, 'national', 'National', 'National', false, false),
  (2, 'state', 'State', 'States', false, true),
  (3, 'lga', 'LGA', 'LGAs', false, false),
  (4, 'facility', 'Facility', 'Facilities', true, false)
ON CONFLICT (code) DO NOTHING;

-- 2. Org units --------------------------------------------------------------

CREATE TABLE IF NOT EXISTS org_units (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  parent_id uuid REFERENCES org_units(id),
  level_id uuid NOT NULL REFERENCES org_unit_levels(id),
  name varchar(220) NOT NULL,
  code varchar(30),
  ancestor_ids uuid[] NOT NULL DEFAULT '{}',
  is_open boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((parent_id IS NULL) = (cardinality(ancestor_ids) = 0)),
  CHECK (parent_id IS NULL OR parent_id <> id)
);

-- One top unit only.
CREATE UNIQUE INDEX IF NOT EXISTS ux_org_units_one_root ON org_units ((true)) WHERE parent_id IS NULL;
CREATE INDEX IF NOT EXISTS idx_org_units_parent ON org_units(parent_id);
CREATE INDEX IF NOT EXISTS idx_org_units_ancestors ON org_units USING gin (ancestor_ids);

-- Recompute ancestor_ids for a unit and everything below it. Called after a
-- unit is given a new parent (for example a facility moved to another LGA).
CREATE OR REPLACE FUNCTION org_unit_rebuild_ancestors(p_unit uuid) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  WITH RECURSIVE tree AS (
    SELECT u.id,
           CASE WHEN u.parent_id IS NULL THEN '{}'::uuid[]
                ELSE p.ancestor_ids || u.parent_id END AS ancestors
    FROM org_units u LEFT JOIN org_units p ON p.id = u.parent_id
    WHERE u.id = p_unit
    UNION ALL
    SELECT c.id, t.ancestors || t.id
    FROM org_units c JOIN tree t ON c.parent_id = t.id
  )
  UPDATE org_units u SET ancestor_ids = tree.ancestors, updated_at = now()
  FROM tree WHERE u.id = tree.id AND u.ancestor_ids IS DISTINCT FROM tree.ancestors;
END $$;

-- 3. Links from the existing tables -----------------------------------------

ALTER TABLE states ADD COLUMN IF NOT EXISTS org_unit_id uuid REFERENCES org_units(id);
ALTER TABLE lgas ADD COLUMN IF NOT EXISTS org_unit_id uuid REFERENCES org_units(id);
ALTER TABLE facilities ADD COLUMN IF NOT EXISTS org_unit_id uuid REFERENCES org_units(id);
CREATE UNIQUE INDEX IF NOT EXISTS ux_states_org_unit ON states(org_unit_id);
CREATE UNIQUE INDEX IF NOT EXISTS ux_lgas_org_unit ON lgas(org_unit_id);
CREATE UNIQUE INDEX IF NOT EXISTS ux_facilities_org_unit ON facilities(org_unit_id);

ALTER TABLE user_role_assignments ADD COLUMN IF NOT EXISTS org_unit_id uuid REFERENCES org_units(id);
ALTER TABLE role_assignment_history ADD COLUMN IF NOT EXISTS org_unit_id uuid REFERENCES org_units(id);
ALTER TABLE cqi_plans ADD COLUMN IF NOT EXISTS org_unit_id uuid REFERENCES org_units(id);
CREATE INDEX IF NOT EXISTS idx_assignments_org_unit ON user_role_assignments(org_unit_id);
CREATE INDEX IF NOT EXISTS idx_plans_org_unit ON cqi_plans(org_unit_id);

-- 4. Build the tree from today's data ---------------------------------------

INSERT INTO org_units (level_id, name, code)
SELECT id, 'Nigeria', 'NG' FROM org_unit_levels WHERE code = 'national'
AND NOT EXISTS (SELECT 1 FROM org_units WHERE parent_id IS NULL);

-- One unit per state, LGA and facility that has none yet. A temporary column
-- remembers which row each new unit was made for.
ALTER TABLE org_units ADD COLUMN IF NOT EXISTS source_id uuid;

INSERT INTO org_units (parent_id, level_id, name, code, ancestor_ids, source_id)
SELECT root.id, lv.id, s.name, s.code, ARRAY[root.id], s.id
FROM states s
CROSS JOIN (SELECT id FROM org_units WHERE parent_id IS NULL) root
CROSS JOIN (SELECT id FROM org_unit_levels WHERE code = 'state') lv
WHERE s.org_unit_id IS NULL;
UPDATE states s SET org_unit_id = u.id FROM org_units u WHERE u.source_id = s.id AND s.org_unit_id IS NULL;

INSERT INTO org_units (parent_id, level_id, name, ancestor_ids, source_id)
SELECT su.id, lv.id, l.name, su.ancestor_ids || su.id, l.id
FROM lgas l
JOIN states s ON s.id = l.state_id
JOIN org_units su ON su.id = s.org_unit_id
CROSS JOIN (SELECT id FROM org_unit_levels WHERE code = 'lga') lv
WHERE l.org_unit_id IS NULL;
UPDATE lgas l SET org_unit_id = u.id FROM org_units u WHERE u.source_id = l.id AND l.org_unit_id IS NULL;

INSERT INTO org_units (parent_id, level_id, name, code, is_open, ancestor_ids, source_id)
SELECT lu.id, lv.id, f.name, f.nhfr_code, f.closed_at IS NULL, lu.ancestor_ids || lu.id, f.id
FROM facilities f
JOIN lgas l ON l.id = f.lga_id
JOIN org_units lu ON lu.id = l.org_unit_id
CROSS JOIN (SELECT id FROM org_unit_levels WHERE code = 'facility') lv
WHERE f.org_unit_id IS NULL;
UPDATE facilities f SET org_unit_id = u.id FROM org_units u WHERE u.source_id = f.id AND f.org_unit_id IS NULL;

ALTER TABLE org_units DROP COLUMN source_id;

-- The org unit of a place given as scope_type plus state, LGA or facility.
CREATE OR REPLACE FUNCTION org_unit_for_place(p_scope text, p_state uuid, p_lga uuid, p_facility uuid)
RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT CASE p_scope
    WHEN 'national' THEN (SELECT id FROM org_units WHERE parent_id IS NULL)
    WHEN 'state' THEN (SELECT org_unit_id FROM states WHERE id = p_state)
    WHEN 'lga' THEN (SELECT org_unit_id FROM lgas WHERE id = p_lga)
    WHEN 'facility' THEN (SELECT org_unit_id FROM facilities WHERE id = p_facility)
  END
$$;

UPDATE user_role_assignments
SET org_unit_id = org_unit_for_place(scope_type, state_id, lga_id, facility_id)
WHERE org_unit_id IS NULL;

UPDATE role_assignment_history
SET org_unit_id = org_unit_for_place(scope_type, state_id, lga_id, facility_id)
WHERE org_unit_id IS NULL;

UPDATE cqi_plans p SET org_unit_id = f.org_unit_id
FROM facilities f WHERE f.id = p.facility_id AND p.org_unit_id IS NULL;

-- 5. Keep the tree in step while the app still writes the old columns -------

CREATE OR REPLACE FUNCTION org_units_sync_state() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.org_unit_id IS NULL THEN
    INSERT INTO org_units (parent_id, level_id, name, code, ancestor_ids)
    SELECT root.id, lv.id, NEW.name, NEW.code, ARRAY[root.id]
    FROM (SELECT id FROM org_units WHERE parent_id IS NULL) root,
         (SELECT id FROM org_unit_levels WHERE code = 'state') lv
    RETURNING id INTO NEW.org_unit_id;
  ELSIF TG_OP = 'UPDATE' AND (NEW.name, NEW.code) IS DISTINCT FROM (OLD.name, OLD.code) THEN
    UPDATE org_units SET name = NEW.name, code = NEW.code, updated_at = now() WHERE id = NEW.org_unit_id;
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION org_units_sync_lga() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE parent uuid;
BEGIN
  SELECT org_unit_id INTO parent FROM states WHERE id = NEW.state_id;
  IF NEW.org_unit_id IS NULL THEN
    INSERT INTO org_units (parent_id, level_id, name, ancestor_ids)
    SELECT p.id, lv.id, NEW.name, p.ancestor_ids || p.id
    FROM org_units p, (SELECT id FROM org_unit_levels WHERE code = 'lga') lv
    WHERE p.id = parent
    RETURNING id INTO NEW.org_unit_id;
  ELSIF TG_OP = 'UPDATE' THEN
    IF NEW.name IS DISTINCT FROM OLD.name THEN
      UPDATE org_units SET name = NEW.name, updated_at = now() WHERE id = NEW.org_unit_id;
    END IF;
    IF NEW.state_id IS DISTINCT FROM OLD.state_id THEN
      UPDATE org_units SET parent_id = parent WHERE id = NEW.org_unit_id;
      PERFORM org_unit_rebuild_ancestors(NEW.org_unit_id);
    END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION org_units_sync_facility() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE parent uuid;
BEGIN
  SELECT org_unit_id INTO parent FROM lgas WHERE id = NEW.lga_id;
  IF NEW.org_unit_id IS NULL THEN
    INSERT INTO org_units (parent_id, level_id, name, code, is_open, ancestor_ids)
    SELECT p.id, lv.id, NEW.name, NEW.nhfr_code, NEW.closed_at IS NULL, p.ancestor_ids || p.id
    FROM org_units p, (SELECT id FROM org_unit_levels WHERE code = 'facility') lv
    WHERE p.id = parent
    RETURNING id INTO NEW.org_unit_id;
  ELSIF TG_OP = 'UPDATE' THEN
    IF (NEW.name, NEW.nhfr_code, NEW.closed_at IS NULL)
       IS DISTINCT FROM (OLD.name, OLD.nhfr_code, OLD.closed_at IS NULL) THEN
      UPDATE org_units SET name = NEW.name, code = NEW.nhfr_code, is_open = NEW.closed_at IS NULL,
                           updated_at = now()
      WHERE id = NEW.org_unit_id;
    END IF;
    IF NEW.lga_id IS DISTINCT FROM OLD.lga_id THEN
      UPDATE org_units SET parent_id = parent WHERE id = NEW.org_unit_id;
      PERFORM org_unit_rebuild_ancestors(NEW.org_unit_id);
    END IF;
  END IF;
  RETURN NEW;
END $$;

-- Assignments, history rows and plans take the org unit of their place.
CREATE OR REPLACE FUNCTION org_units_fill_from_place() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.org_unit_id := org_unit_for_place(NEW.scope_type, NEW.state_id, NEW.lga_id, NEW.facility_id);
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION org_units_fill_plan() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  SELECT org_unit_id INTO NEW.org_unit_id FROM facilities WHERE id = NEW.facility_id;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_states_org_unit ON states;
CREATE TRIGGER trg_states_org_unit BEFORE INSERT OR UPDATE ON states
  FOR EACH ROW EXECUTE FUNCTION org_units_sync_state();

DROP TRIGGER IF EXISTS trg_lgas_org_unit ON lgas;
CREATE TRIGGER trg_lgas_org_unit BEFORE INSERT OR UPDATE ON lgas
  FOR EACH ROW EXECUTE FUNCTION org_units_sync_lga();

DROP TRIGGER IF EXISTS trg_facilities_org_unit ON facilities;
CREATE TRIGGER trg_facilities_org_unit BEFORE INSERT OR UPDATE ON facilities
  FOR EACH ROW EXECUTE FUNCTION org_units_sync_facility();

DROP TRIGGER IF EXISTS trg_assignments_org_unit ON user_role_assignments;
CREATE TRIGGER trg_assignments_org_unit
  BEFORE INSERT OR UPDATE OF scope_type, state_id, lga_id, facility_id ON user_role_assignments
  FOR EACH ROW EXECUTE FUNCTION org_units_fill_from_place();

DROP TRIGGER IF EXISTS trg_role_history_org_unit ON role_assignment_history;
CREATE TRIGGER trg_role_history_org_unit
  BEFORE INSERT OR UPDATE OF scope_type, state_id, lga_id, facility_id ON role_assignment_history
  FOR EACH ROW EXECUTE FUNCTION org_units_fill_from_place();

DROP TRIGGER IF EXISTS trg_plans_org_unit ON cqi_plans;
CREATE TRIGGER trg_plans_org_unit BEFORE INSERT OR UPDATE OF facility_id ON cqi_plans
  FOR EACH ROW EXECUTE FUNCTION org_units_fill_plan();

-- Every place and assignment now has its unit.
ALTER TABLE states ALTER COLUMN org_unit_id SET NOT NULL;
ALTER TABLE lgas ALTER COLUMN org_unit_id SET NOT NULL;
ALTER TABLE facilities ALTER COLUMN org_unit_id SET NOT NULL;
ALTER TABLE user_role_assignments ALTER COLUMN org_unit_id SET NOT NULL;
ALTER TABLE role_assignment_history ALTER COLUMN org_unit_id SET NOT NULL;
ALTER TABLE cqi_plans ALTER COLUMN org_unit_id SET NOT NULL;

COMMIT;
