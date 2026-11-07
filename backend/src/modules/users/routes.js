import { Router } from 'express';
import { requireAuth, requireSuperAdmin } from '../../middleware/auth.js';
import { createUserHandler, listUsersHandler } from './controller.js';

const router = Router();

// All users routes require a valid session and National Administrator role.
router.use(requireAuth, requireSuperAdmin);

router.post('/', createUserHandler);
router.get('/',  listUsersHandler);

export default router;
