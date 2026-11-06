BEGIN;
CREATE UNIQUE INDEX IF NOT EXISTS uq_user_role_scope ON user_role_assignments(user_id,role_id,scope_type,COALESCE(state_id,'00000000-0000-0000-0000-000000000000'::uuid),COALESCE(lga_id,'00000000-0000-0000-0000-000000000000'::uuid),COALESCE(facility_id,'00000000-0000-0000-0000-000000000000'::uuid));
CREATE INDEX IF NOT EXISTS idx_facilities_lga ON facilities(lga_id);
CREATE INDEX IF NOT EXISTS idx_lgas_state ON lgas(state_id);
CREATE INDEX IF NOT EXISTS idx_plans_creator ON cqi_plans(created_by);
COMMIT;
