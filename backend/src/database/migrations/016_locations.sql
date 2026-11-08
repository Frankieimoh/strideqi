BEGIN;

-- Locations page (requirements v1.5): facility closing, who last changed a
-- location, NHFR codes kept unique, and a local copy of the GRID3 Nigeria
-- health facilities data for looking up coordinates.

-- A closed facility keeps its plans, people and history (is_active = false).
ALTER TABLE facilities
  ADD COLUMN IF NOT EXISTS closed_at timestamptz,
  ADD COLUMN IF NOT EXISTS closed_reason text,
  ADD COLUMN IF NOT EXISTS closed_by uuid REFERENCES users(id),
  ADD COLUMN IF NOT EXISTS location_updated_at timestamptz,
  ADD COLUMN IF NOT EXISTS location_updated_by uuid REFERENCES users(id),
  ADD COLUMN IF NOT EXISTS grid3_ref varchar(80),
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

-- One facility per NHFR code. Skipped (with a notice) if existing data already
-- shares a code, so the migration never fails on old data; the app still
-- refuses a duplicate on every save.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM facilities WHERE nhfr_code IS NOT NULL
    GROUP BY upper(trim(nhfr_code)) HAVING count(*) > 1
  ) THEN
    RAISE NOTICE 'Some facilities share an NHFR code; unique index not created. Fix them on the Locations page.';
  ELSE
    CREATE UNIQUE INDEX IF NOT EXISTS ux_facilities_nhfr_code ON facilities (upper(trim(nhfr_code))) WHERE nhfr_code IS NOT NULL;
  END IF;
END $$;

-- GRID3 health facilities, loaded by the Super Administrator from the public
-- GRID3 file. Only the states in this system are kept. state_id and lga_id
-- are filled when the GRID3 names match ours.
CREATE TABLE IF NOT EXISTS grid3_facilities (
  id bigserial PRIMARY KEY,
  ref varchar(80) NOT NULL UNIQUE,
  name varchar(300) NOT NULL,
  name_key varchar(300) NOT NULL,
  state_name varchar(120),
  lga_name varchar(120),
  state_id uuid REFERENCES states(id),
  lga_id uuid REFERENCES lgas(id),
  latitude numeric(9,6) NOT NULL,
  longitude numeric(9,6) NOT NULL,
  nhfr_code varchar(30),
  facility_type varchar(120),
  load_id bigint
);
CREATE INDEX IF NOT EXISTS idx_grid3_lga ON grid3_facilities (lga_id);
CREATE INDEX IF NOT EXISTS idx_grid3_state ON grid3_facilities (state_id);

CREATE TABLE IF NOT EXISTS grid3_loads (
  id bigserial PRIMARY KEY,
  file_name varchar(255) NOT NULL,
  rows_loaded integer NOT NULL DEFAULT 0,
  loaded_by uuid REFERENCES users(id),
  loaded_at timestamptz NOT NULL DEFAULT now()
);

-- "Not this one": a GRID3 record rejected for a facility is not suggested again.
CREATE TABLE IF NOT EXISTS grid3_rejections (
  facility_id uuid NOT NULL REFERENCES facilities(id),
  grid3_ref varchar(80) NOT NULL,
  rejected_by uuid REFERENCES users(id),
  rejected_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (facility_id, grid3_ref)
);

COMMIT;
