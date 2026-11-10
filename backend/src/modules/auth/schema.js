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
// People at national level (ECEWS head office) tick nationalLevel and name no
// place; everyone else names a state.
export const registrationPlace = (d, ctx) => {
  if (d.nationalLevel && (d.stateId || d.lgaId || d.facilityId)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['stateId'], message: 'National level applicants do not choose a state.' });
  }
  if (!d.nationalLevel && !d.stateId) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['stateId'], message: 'Choose your state.' });
  }
};

export const registrationSchema = z.object({
  fullName: z.string().trim().min(2).max(180),
  email: z.string().trim().email().max(254),
  password: z.string().min(12).max(128),
  nationalLevel: z.boolean().optional().default(false),
  stateId: uuid.nullish(),
  lgaId: uuid.nullish(),
  facilityId: uuid.nullish()
}).strict().superRefine(registrationPlace);
