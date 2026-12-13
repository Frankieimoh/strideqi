-- 033: Who verifies results (agreed with Frank, 13 December 2026, mockup board 13).
--
-- Verification used to be fixed to the M&E Officer (and the Super
-- Administrator). Now any role with can_verify_results verifies results from
-- the facilities its org unit covers, at national, state or LGA level. The
-- M&E Officer always has it (its job is fixed); the Super Administrator can
-- give it to other roles on System setup › Roles. Facility-level holders
-- never verify, so a facility does not check its own numbers.
-- Safe to run more than once.

BEGIN;

ALTER TABLE roles ADD COLUMN IF NOT EXISTS can_verify_results boolean NOT NULL DEFAULT false;
UPDATE roles SET can_verify_results = true WHERE code = 'me_officer' AND NOT can_verify_results;

COMMIT;
