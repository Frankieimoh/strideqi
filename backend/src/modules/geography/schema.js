
import { z } from 'zod';

export const uuid = z.string().uuid();

export const stateSchema = z.object({
  code: z.string().trim().min(2).max(8),
  name: z.string().trim().min(2).max(120)
});

export const lgaSchema = z.object({
  state_id: uuid,
  name: z.string().trim().min(2).max(120)
});

export const bulkLgaSchema = z.object({
  state_id: uuid,
  lgas: z.array(
    z.object({
      name: z.string().trim().min(2).max(120)
    }).strict()
  ).min(1).max(100)
}).strict();

export const facilitySchema = z.object({
  lga_id: uuid,
  name: z.string().trim().min(2).max(220),
  code: z.string().max(80).optional(),
  facility_type: z.string().max(100).optional()
});
