import { z } from 'zod';

export const uuid = z.string().uuid();

/**
 * Expected geographic scope for each role.
 * Sourced from backend/src/modules/admin/routes.js (roleScope / expectedScopes).
 * Roles mapped to null possess flexible geographic scopes (e.g., M&E officers).
 */
export const ROLE_SCOPE_MAP = Object.freeze({
  national_admin: 'national',
  state_coordinator: 'state',
  lga_supervisor: 'lga',
  facility_focal: 'facility',
  facility_team_member: 'facility',
  me_officer: null
});

/**
 * Validate that a given role code is consistent with the requested scope type.
 *
 * @param {string} roleCode
 * @param {string} scopeType
 * @returns {boolean}
 */
export function isValidRoleScope(roleCode, scopeType) {
  const expectedScope = ROLE_SCOPE_MAP[roleCode];
  if (!expectedScope) {
    return true;
  }
  return expectedScope === scopeType;
}

export const assignmentSchema = z.object({
  user_id: uuid,
  role_code: z.enum([
    'national_admin',
    'state_coordinator',
    'lga_supervisor',
    'facility_focal',
    'facility_team_member',
    'me_officer'
  ]),
  scope_type: z.enum(['national', 'state', 'lga', 'facility']),
  state_id: uuid.optional(),
  lga_id: uuid.optional(),
  facility_id: uuid.optional()
});
