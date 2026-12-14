-- 034: Evidence (agreed with Frank, 14 December 2026, mockup board 16).
--
-- 1. CQI meetings. The Facility Focal Person records each CQI meeting of the
--    facility: date, type, how many attended, which roles were there, typed
--    minutes (what was reviewed for each plan, the decisions, and the action
--    points with a person and a date) and, if they have it, a photo or PDF of
--    the attendance sheet. A meeting counts once attendance, what was
--    reviewed and the decisions are filled in.
-- 2. Meeting frequency per state: monthly or quarterly (quarterly unless the
--    state chooses monthly on System setup).
-- 3. Before and after photos, only on plans whose template asks for them
--    ("Numbers and photos", for example healthcare waste management or IPC),
--    or a custom plan whose Focal Person turns them on. The plan keeps its own
--    copy of the photo spots, so a later template change does not move them.
-- 4. Files go in cqi_attachments (made in 001 for this and not used until
--    now). Every view or download is written to document_access_logs.
-- Safe to run more than once.

BEGIN;

ALTER TABLE states ADD COLUMN IF NOT EXISTS meeting_frequency varchar(10) NOT NULL DEFAULT 'quarterly';
DO $$ BEGIN
  ALTER TABLE states ADD CONSTRAINT states_meeting_frequency_check CHECK (meeting_frequency IN ('monthly', 'quarterly'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS cqi_meetings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id uuid NOT NULL REFERENCES facilities(id),
  meeting_date date NOT NULL,
  meeting_type varchar(20) NOT NULL CHECK (meeting_type IN ('monthly', 'quarterly', 'extra')),
  attended_count integer CHECK (attended_count IS NULL OR attended_count BETWEEN 0 AND 500),
  roles_present text[] NOT NULL DEFAULT '{}',
  decisions text CHECK (decisions IS NULL OR char_length(decisions) <= 3000),
  recorded_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_cqi_meetings_facility ON cqi_meetings (facility_id, meeting_date DESC);

-- What the meeting reviewed for each plan.
CREATE TABLE IF NOT EXISTS cqi_meeting_plans (
  meeting_id uuid NOT NULL REFERENCES cqi_meetings(id) ON DELETE CASCADE,
  plan_id uuid NOT NULL REFERENCES cqi_plans(id),
  reviewed text NOT NULL CHECK (char_length(reviewed) BETWEEN 1 AND 2000),
  PRIMARY KEY (meeting_id, plan_id)
);
CREATE INDEX IF NOT EXISTS idx_cqi_meeting_plans_plan ON cqi_meeting_plans (plan_id);

CREATE TABLE IF NOT EXISTS cqi_meeting_action_points (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  meeting_id uuid NOT NULL REFERENCES cqi_meetings(id) ON DELETE CASCADE,
  position integer NOT NULL DEFAULT 0,
  text varchar(500) NOT NULL,
  person varchar(200),
  due_date date,
  plan_id uuid REFERENCES cqi_plans(id),
  action_plan_id uuid REFERENCES action_plans(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_cqi_meeting_points_meeting ON cqi_meeting_action_points (meeting_id, position);

-- Photo spots on the plan: null = no photos; otherwise [{ "key", "label" }].
ALTER TABLE cqi_plans ADD COLUMN IF NOT EXISTS photo_spots jsonb;

-- Files: plan photos (plan_id, purpose before/after, spot_key) and
-- attendance sheets (meeting_id, purpose attendance).
ALTER TABLE cqi_attachments ALTER COLUMN plan_id DROP NOT NULL;
ALTER TABLE cqi_attachments ADD COLUMN IF NOT EXISTS meeting_id uuid REFERENCES cqi_meetings(id) ON DELETE CASCADE;
ALTER TABLE cqi_attachments ADD COLUMN IF NOT EXISTS purpose varchar(20);
ALTER TABLE cqi_attachments ADD COLUMN IF NOT EXISTS spot_key varchar(60);
ALTER TABLE cqi_attachments ADD COLUMN IF NOT EXISTS caption varchar(300);
ALTER TABLE cqi_attachments ADD COLUMN IF NOT EXISTS verified_by uuid REFERENCES users(id);
ALTER TABLE cqi_attachments ADD COLUMN IF NOT EXISTS verified_at timestamptz;
DO $$ BEGIN
  ALTER TABLE cqi_attachments ADD CONSTRAINT cqi_attachments_purpose_check
    CHECK (purpose IS NULL OR purpose IN ('before', 'after', 'attendance'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE cqi_attachments ADD CONSTRAINT cqi_attachments_owner_check
    CHECK (plan_id IS NOT NULL OR meeting_id IS NOT NULL);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
-- A removed file keeps its access log: the log loses only the link to it.
ALTER TABLE document_access_logs ALTER COLUMN attachment_id DROP NOT NULL;
ALTER TABLE document_access_logs DROP CONSTRAINT IF EXISTS document_access_logs_attachment_id_fkey;
ALTER TABLE document_access_logs ADD CONSTRAINT document_access_logs_attachment_id_fkey
  FOREIGN KEY (attachment_id) REFERENCES cqi_attachments(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_cqi_attachments_plan ON cqi_attachments (plan_id) WHERE plan_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_cqi_attachments_meeting ON cqi_attachments (meeting_id) WHERE meeting_id IS NOT NULL;

COMMIT;
