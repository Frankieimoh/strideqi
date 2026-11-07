-- 010_facility_coordinates.sql
-- Optional facility locations for the facility map, plus the Nigeria Health
-- Facility Registry (NHFR) code. All columns may stay empty until a
-- facility's location or code has been confirmed.
BEGIN;

ALTER TABLE facilities
  ADD COLUMN IF NOT EXISTS latitude numeric(9,6),
  ADD COLUMN IF NOT EXISTS longitude numeric(9,6),
  ADD COLUMN IF NOT EXISTS coordinate_source varchar(50),
  ADD COLUMN IF NOT EXISTS nhfr_code varchar(30);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_facilities_coordinates_valid') THEN
    ALTER TABLE facilities ADD CONSTRAINT ck_facilities_coordinates_valid CHECK (
      -- both coordinates or neither
      (latitude IS NULL) = (longitude IS NULL)
      AND (latitude IS NULL OR latitude BETWEEN -90 AND 90)
      AND (longitude IS NULL OR longitude BETWEEN -180 AND 180)
      -- every location records where it came from
      AND (latitude IS NULL OR coordinate_source IS NOT NULL)
    );
  END IF;
END $$;

COMMIT;
