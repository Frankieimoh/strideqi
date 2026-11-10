-- 023: people at national level (ECEWS head office) can register without
-- choosing a state (agreed 10 November 2026). Their request goes to the
-- Super Administrator, the only role that assigns national roles.
BEGIN;

ALTER TABLE user_registration_requests
  ADD COLUMN IF NOT EXISTS requested_national boolean NOT NULL DEFAULT false;

ALTER TABLE user_registration_requests
  ALTER COLUMN requested_state_id DROP NOT NULL;

-- A national request names no place; any other request names a state.
ALTER TABLE user_registration_requests
  DROP CONSTRAINT IF EXISTS chk_registration_place;
ALTER TABLE user_registration_requests
  ADD CONSTRAINT chk_registration_place CHECK (
    (requested_national AND requested_state_id IS NULL AND requested_lga_id IS NULL AND requested_facility_id IS NULL)
    OR (NOT requested_national AND requested_state_id IS NOT NULL)
  );

COMMIT;
