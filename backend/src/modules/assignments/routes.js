import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { asyncRoute } from '../shared/scope.js';
import { createAssignmentHandler } from './controller.js';

const router = Router();

router.use(requireAuth);

router.post('/', asyncRoute(createAssignmentHandler));

export default router;
