import { Router } from 'express';
import { requireAuth, requireSuperAdmin } from '../../middleware/auth.js';
import { listUsersHandler } from './controller.js';

const router = Router();

// All users routes require a valid session and National Administrator role.
router.use(requireAuth, requireSuperAdmin);

// Adding a user is POST /api/admin/users (admin/directory.js): it also gives
// the role and a temporary password. The old route here made accounts that
// could not sign in, so it was removed on 8 December 2026.
router.get('/',  listUsersHandler);

export default router;
