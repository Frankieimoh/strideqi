import { z } from 'zod';

// Direct user creation by a National Administrator.
// This route bypasses the self-registration workflow.
export const createUserSchema = z.object({
  fullName: z.string().trim().min(2).max(180),
  email:    z.string().email().max(254),
  password: z.string().min(12).max(128)
});

