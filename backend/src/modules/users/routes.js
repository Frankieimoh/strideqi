import { Router } from 'express';
import { requireAuth, requireNationalAdmin } from '../../middleware/auth.js';
import { createUserHandler, listUsersHandler } from './controller.js';

const router = Router();

// All users routes require a valid session and National Administrator role.
router.use(requireAuth, requireNationalAdmin);

router.post('/', createUserHandler);
router.get('/',  listUsersHandler);

export default router;
