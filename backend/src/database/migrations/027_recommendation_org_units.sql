-- 027: Recommendations point at the org unit they are about (step 2d of the Org
-- Unit work). The unit is the plan's facility for a plan, otherwise the
-- facility, LGA or state chosen. The old state, LGA and facility columns
-- stay, and a trigger fills the unit from them, so nothing else has to change.
-- Safe to run more than once.

BEGIN;

ALTER TABLE recommendations ADD COLUMN IF NOT EXISTS org_unit_id uuid REFERENCES org_units(id);

CREATE OR REPLACE FUNCTION recommendation_org_unit(p_target text, p_state uuid, p_lga uuid, p_facility uuid)
RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT org_unit_for_place(CASE p_target WHEN 'plan' THEN 'facility' ELSE p_target END, p_state, p_lga, p_facility)
$$;

UPDATE recommendations
SET org_unit_id = recommendation_org_unit(target_type, state_id, lga_id, facility_id)
WHERE org_unit_id IS DISTINCT FROM recommendation_org_unit(target_type, state_id, lga_id, facility_id);

CREATE OR REPLACE FUNCTION org_units_fill_recommendation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.org_unit_id := recommendation_org_unit(NEW.target_type, NEW.state_id, NEW.lga_id, NEW.facility_id);
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_recommendations_org_unit ON recommendations;
CREATE TRIGGER trg_recommendations_org_unit
  BEFORE INSERT OR UPDATE OF target_type, state_id, lga_id, facility_id ON recommendations
  FOR EACH ROW EXECUTE FUNCTION org_units_fill_recommendation();

ALTER TABLE recommendations ALTER COLUMN org_unit_id SET NOT NULL;
CREATE INDEX IF NOT EXISTS idx_recommendations_org_unit ON recommendations(org_unit_id, status);

COMMIT;
