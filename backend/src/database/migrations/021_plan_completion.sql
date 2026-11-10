-- 021: completing a CQI plan (agreed 10 November 2026).
-- The Facility Focal Person completes an approved plan once every objective
-- has an endline verified by M&E, every activity is completed or cancelled,
-- and a closing note is written. The plan then locks. The State CQI
-- Coordinator can reopen it with a reason. Safe to run more than once.

BEGIN;

ALTER TABLE cqi_plans ADD COLUMN IF NOT EXISTS completed_at timestamptz;
ALTER TABLE cqi_plans ADD COLUMN IF NOT EXISTS completed_by uuid REFERENCES users(id);
ALTER TABLE cqi_plans ADD COLUMN IF NOT EXISTS closing_note text;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'cqi_plans_closing_note_length') THEN
    ALTER TABLE cqi_plans ADD CONSTRAINT cqi_plans_closing_note_length
      CHECK (closing_note IS NULL OR char_length(closing_note) <= 3000);
  END IF;
END $$;

COMMIT;
