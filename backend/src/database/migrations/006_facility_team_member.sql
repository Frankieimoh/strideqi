BEGIN;

INSERT INTO roles (code, name)
VALUES ('facility_team_member', 'Facility CQI Team Member')
ON CONFLICT (code) DO NOTHING;

COMMIT;
