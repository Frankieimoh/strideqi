-- 031: Who sets a state's approval chain (agreed with Frank, 11 December 2026).
--
-- Besides the Super Administrator, holders of a role with can_set_chain, at
-- state level, set the approval chain of their own state. The State CQI
-- Coordinator gets it; the Super Administrator can give it to another role on
-- System setup › Roles. Roles themselves stay with the Super Administrator,
-- because a role is shared by every state.
-- Safe to run more than once.

BEGIN;

ALTER TABLE roles ADD COLUMN IF NOT EXISTS can_set_chain boolean NOT NULL DEFAULT false;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM roles WHERE can_set_chain) THEN
    UPDATE roles SET can_set_chain = true WHERE code = 'state_coordinator';
  END IF;
END $$;

COMMIT;
