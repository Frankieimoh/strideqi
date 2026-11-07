-- 014: User management (agreed 7 November 2026).
-- user_role_assignments keeps holding CURRENT roles only, so every existing
-- permission check stays as it is. History of roles, with start and end dates
-- and reasons, goes in role_assignment_history. Redeployment (move) requests
-- go in redeployment_requests: within a state the State CQI Coordinator
-- approves; between states the current state's coordinator releases and the
-- new state's coordinator accepts. The Super Administrator can act at any step.

BEGIN;

ALTER TABLE users ADD COLUMN IF NOT EXISTS phone varchar(40);

-- "Return for clarification" on a registration (for example the wrong facility).
ALTER TABLE user_registration_requests
  ADD COLUMN IF NOT EXISTS clarification_note text,
  ADD COLUMN IF NOT EXISTS clarification_requested_at timestamptz,
  ADD COLUMN IF NOT EXISTS clarification_requested_by uuid REFERENCES users(id);

CREATE TABLE IF NOT EXISTS role_assignment_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  assignment_id uuid,
  user_id uuid NOT NULL REFERENCES users(id),
  role_code varchar(60) NOT NULL,
  scope_type varchar(12) NOT NULL,
  state_id uuid REFERENCES states(id),
  lga_id uuid REFERENCES lgas(id),
  facility_id uuid REFERENCES facilities(id),
  started_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  start_reason text,
  end_reason text,
  changed_by uuid REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS idx_role_history_user ON role_assignment_history(user_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_role_history_open ON role_assignment_history(assignment_id) WHERE ended_at IS NULL;

-- Every current assignment starts its history on the day it was created.
INSERT INTO role_assignment_history (assignment_id, user_id, role_code, scope_type, state_id, lga_id, facility_id, started_at, start_reason)
SELECT a.id, a.user_id, r.code, a.scope_type, a.state_id, a.lga_id, a.facility_id, a.created_at, 'Assigned before history was recorded'
FROM user_role_assignments a
JOIN roles r ON r.id = a.role_id
WHERE NOT EXISTS (SELECT 1 FROM role_assignment_history h WHERE h.assignment_id = a.id);

CREATE TABLE IF NOT EXISTS redeployment_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id),
  from_assignment_id uuid,
  from_role_code varchar(60) NOT NULL,
  from_scope_type varchar(12) NOT NULL,
  from_state_id uuid NOT NULL REFERENCES states(id),
  from_lga_id uuid REFERENCES lgas(id),
  from_facility_id uuid REFERENCES facilities(id),
  to_role_code varchar(60) NOT NULL,
  to_scope_type varchar(12) NOT NULL,
  to_state_id uuid NOT NULL REFERENCES states(id),
  to_lga_id uuid REFERENCES lgas(id),
  to_facility_id uuid REFERENCES facilities(id),
  effective_date date NOT NULL,
  reason text NOT NULL,
  status varchar(20) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'released', 'approved', 'applied', 'returned', 'rejected', 'withdrawn')),
  requested_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  released_by uuid REFERENCES users(id),
  released_at timestamptz,
  decided_by uuid REFERENCES users(id),
  decided_at timestamptz,
  decision_note text,
  handover jsonb NOT NULL DEFAULT '{}'::jsonb,
  applied_at timestamptz
);
CREATE INDEX IF NOT EXISTS idx_redeploy_from_state ON redeployment_requests(from_state_id, status);
CREATE INDEX IF NOT EXISTS idx_redeploy_to_state ON redeployment_requests(to_state_id, status);
CREATE INDEX IF NOT EXISTS idx_redeploy_user ON redeployment_requests(user_id, created_at DESC);
-- One open request per person at a time.
CREATE UNIQUE INDEX IF NOT EXISTS uq_redeploy_open_per_user ON redeployment_requests(user_id)
  WHERE status IN ('pending', 'released', 'approved');

COMMIT;
