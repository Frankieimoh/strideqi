import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../../middleware/auth.js';
import { asyncRoute, rolesFor } from '../shared/scope.js';
import { dashboardSummary, gonOverview } from './service.js';

const router = Router();
router.use(requireAuth);

const optionalUuid = z.string().uuid().optional();

const filtersSchema = z.object({
  state_id: optionalUuid,
  lga_id: optionalUuid,
  facility_id: optionalUuid,
  year: z.coerce.number().int().min(2020).max(2100).optional(),
  quarter: z.coerce.number().int().min(1).max(4).optional()
});

// GET /api/dashboard/summary?state_id=&lga_id=&facility_id=&year=&quarter=
// All figures are limited to what the signed-in user may see; the optional
// filters narrow that further and never widen it.
router.get('/summary', asyncRoute(async (req, res) => {
  const parsed = filtersSchema.safeParse({
    state_id: req.query.state_id || undefined,
    lga_id: req.query.lga_id || undefined,
    facility_id: req.query.facility_id || undefined,
    year: req.query.year || undefined,
    quarter: req.query.quarter || undefined
  });

  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid dashboard filter' });
  }

  const roles = await rolesFor(req.user.id);
  const summary = await dashboardSummary(req.user.id, roles, {
    stateId: parsed.data.state_id,
    lgaId: parsed.data.lga_id,
    facilityId: parsed.data.facility_id,
    year: parsed.data.year,
    quarter: parsed.data.year ? parsed.data.quarter : undefined
  });

  return res.json(summary);
}));

// GET /api/dashboard/gon: the GON Administrator's section, same filters.
router.get('/gon', asyncRoute(async (req, res) => {
  const parsed = filtersSchema.safeParse({
    state_id: req.query.state_id || undefined,
    lga_id: req.query.lga_id || undefined,
    facility_id: req.query.facility_id || undefined,
    year: req.query.year || undefined,
    quarter: req.query.quarter || undefined
  });
  if (!parsed.success) return res.status(400).json({ error: 'Invalid dashboard filter' });
  const roles = await rolesFor(req.user.id);
  if (!roles.some((r) => r.code === 'gon_administrator')) return res.sendStatus(403);
  return res.json(await gonOverview(req.user.id, {
    stateId: parsed.data.state_id,
    lgaId: parsed.data.lga_id,
    facilityId: parsed.data.facility_id,
    year: parsed.data.year,
    quarter: parsed.data.year ? parsed.data.quarter : undefined
  }));
}));

export default router;
