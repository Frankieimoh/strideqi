import { z } from 'zod';

// Login validation
export const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1)
});

// UUID validation
export const uuid = z.string().uuid();

// Public registration validation
// Requested geography does not grant access permissions.
export const registrationSchema = z.object({
  fullName: z.string().trim().min(2).max(180),
  email: z.string().trim().email().max(254),
  password: z.string().min(12).max(128),
  stateId: uuid,
  lgaId: uuid.nullish(),
  facilityId: uuid.nullish()
}).strict();
