import { z } from 'zod';
import {
  ROLE_SCOPES,
  UNASSIGNABLE_ROLES,
  isValidRoleScope
} from '../shared/permissions.js';

export const uuid = z.string().uuid();

// Role scopes come from the shared role table in permissions.js.
export const ROLE_SCOPE_MAP = ROLE_SCOPES;
export { isValidRoleScope };

const ASSIGNABLE_ROLE_CODES = Object.keys(ROLE_SCOPES)
  .filter(code => !UNASSIGNABLE_ROLES.has(code));

export const assignmentSchema = z.object({
  user_id: uuid,
  role_code: z.enum(ASSIGNABLE_ROLE_CODES),
  scope_type: z.enum(['national', 'state', 'lga', 'facility']),
  state_id: uuid.optional(),
  lga_id: uuid.optional(),
  facility_id: uuid.optional()
});
