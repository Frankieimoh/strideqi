-- 009_role_model_v2.sql
-- Role model agreed on 7 November 2026.
-- 1. The existing top-level role becomes Super Administrator. Assignments point at
--    the role id, so every current holder keeps the same access.
-- 2. A new National Administrator role is added for read-only national oversight.
-- 3. Display names are aligned with the agreed role table.
-- GON scope (state) and who may assign which role are enforced in
-- backend/src/modules/shared/permissions.js.
BEGIN;

UPDATE roles
SET code = 'super_admin', name = 'Super Administrator'
WHERE code = 'national_admin'
  AND NOT EXISTS (SELECT 1 FROM roles WHERE code = 'super_admin');

INSERT INTO roles (code, name)
VALUES ('national_admin', 'National Administrator')
ON CONFLICT (code) DO NOTHING;

UPDATE roles SET name = 'State Administrator' WHERE code = 'state_admin';
UPDATE roles SET name = 'State CQI Coordinator' WHERE code = 'state_coordinator';
UPDATE roles SET name = 'GON Administrator' WHERE code = 'gon_administrator';
UPDATE roles SET name = 'M&E Officer' WHERE code = 'me_officer';

COMMIT;
