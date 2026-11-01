import { z } from 'zod';

export const uuid = z.string().uuid();

export const assignmentSchema = z.object({
  user_id: uuid,
  role_code: z.enum([
    'national_admin',
    'state_coordinator',
    'lga_supervisor',
    'facility_focal',
    'me_officer'
  ]),
  scope_type: z.enum(['national', 'state', 'lga', 'facility']),
  state_id: uuid.optional(),
  lga_id: uuid.optional(),
  facility_id: uuid.optional()
});

