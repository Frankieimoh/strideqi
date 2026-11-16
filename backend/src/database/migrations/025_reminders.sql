-- 025: deadline reminders (agreed 16 November 2026).
-- Remembers which reminders were sent, so the hourly check sends each one
-- once, even after a restart. kind is 'activity.due_soon', 'activity.overdue'
-- or 'review.overdue'; period_key says which one ('soon', 'overdue-0' for the
-- first week late, 'step-2-late-0' for the first reminder at stage 2).
-- Safe to run more than once.

BEGIN;

CREATE TABLE IF NOT EXISTS reminder_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind varchar(40) NOT NULL,
  entity_id uuid NOT NULL,
  period_key varchar(40) NOT NULL,
  sent_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (kind, entity_id, period_key)
);

COMMIT;
