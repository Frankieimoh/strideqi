BEGIN;

-- Email and password changes (User Management v1.4).
-- must_change_password: set when an administrator issues a temporary password;
--   the user must choose their own at the next sign-in.
-- password_changed_at: sessions signed before this moment stop working.
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS must_change_password boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS password_changed_at timestamptz;

COMMIT;
