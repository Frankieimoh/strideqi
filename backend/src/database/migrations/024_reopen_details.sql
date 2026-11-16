-- 024: why and when a completed plan was reopened (corrections list, 16 November 2026).
-- After a reopen the old closing note stays on screen, labelled with the date
-- of the earlier completion and the reason for reopening. Completing the plan
-- again replaces the note and clears these. Safe to run more than once.

BEGIN;

ALTER TABLE cqi_plans ADD COLUMN IF NOT EXISTS reopened_at timestamptz;
ALTER TABLE cqi_plans ADD COLUMN IF NOT EXISTS reopened_by uuid REFERENCES users(id);
ALTER TABLE cqi_plans ADD COLUMN IF NOT EXISTS reopen_reason text;
ALTER TABLE cqi_plans ADD COLUMN IF NOT EXISTS previous_completed_at timestamptz;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'cqi_plans_reopen_reason_length') THEN
    ALTER TABLE cqi_plans ADD CONSTRAINT cqi_plans_reopen_reason_length
      CHECK (reopen_reason IS NULL OR char_length(reopen_reason) <= 1000);
  END IF;
END $$;

COMMIT;
