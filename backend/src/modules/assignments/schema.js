import { z } from 'zod';
import {
  ROLE_SCOPES,
  isAssignableRole,
  isValidRoleScope
} from '../shared/permissions.js';

export const uuid = z.string().uuid();

// Role scopes come from the shared role table in permissions.js.
export const ROLE_SCOPE_MAP = ROLE_SCOPES;
export { isValidRoleScope };


export const assignmentSchema = z.object({
  user_id: uuid,
  role_code: z.string().max(60).refine(isAssignableRole, 'Unknown role'),
  scope_type: z.enum(['national', 'state', 'lga', 'facility']),
  state_id: uuid.optional(),
  lga_id: uuid.optional(),
  facility_id: uuid.optional()
});
