import { Router } from 'express';

import {
  getStates,
  postState,
  getLgas,
  postLga,
  postBulkLgas,
  getFacilities,
  postFacility
} from './controller.js';

import { requireAuth } from '../../middleware/auth.js';
import { asyncRoute } from '../shared/scope.js';

const router = Router();

router.use(requireAuth);

// ============================================
// STATES
// ============================================

router.get('/states', asyncRoute(getStates));

router.post('/states', asyncRoute(postState));

// ============================================
// LGAS
// ============================================

router.get('/lgas', asyncRoute(getLgas));

router.post('/lgas', asyncRoute(postLga));

// ============================================
// BULK LGA IMPORT
// ============================================

router.post('/lgas/bulk', asyncRoute(postBulkLgas));

// ============================================
// FACILITIES
// ============================================

router.get('/facilities', asyncRoute(getFacilities));

router.post('/facilities', asyncRoute(postFacility));

export default router;
