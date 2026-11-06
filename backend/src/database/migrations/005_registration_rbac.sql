-- 005_registration_rbac.sql. Apply once in pgAdmin after a backup.
BEGIN;
INSERT INTO roles(code,name) VALUES ('state_admin','State Administrator') ON CONFLICT (code) DO NOTHING;
ALTER TABLE users ADD COLUMN IF NOT EXISTS account_status varchar(20);
UPDATE users SET account_status=CASE WHEN is_active THEN 'approved' ELSE 'suspended' END WHERE account_status IS NULL;
ALTER TABLE users ALTER COLUMN account_status SET DEFAULT 'pending';
ALTER TABLE users ALTER COLUMN account_status SET NOT NULL;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='users_account_status_check') THEN
    ALTER TABLE users ADD CONSTRAINT users_account_status_check CHECK(account_status IN ('pending','approved','rejected','suspended'));
  END IF;
END $$;
CREATE TABLE IF NOT EXISTS user_registration_requests (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL UNIQUE REFERENCES users(id),
 requested_state_id uuid NOT NULL REFERENCES states(id),
 requested_lga_id uuid REFERENCES lgas(id),
 requested_facility_id uuid REFERENCES facilities(id),
 created_at timestamptz NOT NULL DEFAULT now(),
 reviewed_at timestamptz,
 reviewed_by uuid REFERENCES users(id),
 review_notes text
);
CREATE INDEX IF NOT EXISTS idx_registration_state ON user_registration_requests(requested_state_id,created_at DESC);
COMMIT;
