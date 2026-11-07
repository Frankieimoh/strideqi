import { Router } from 'express';
import rateLimit from 'express-rate-limit';

import { requireAuth } from '../../middleware/auth.js';

import {
  login,
  getCurrentUser,
  listRegistrationStates,
  listRegistrationLgas,
  listRegistrationFacilities,
  registerUser,
  answerClarification,
  replaceTemporaryPassword
} from './controller.js';

const router = Router();

// LOGIN
// Limit login attempts to 10 requests per 15 minutes.
router.post(
  '/login',
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: 'draft-7',
    legacyHeaders: false
  }),
  login
);

// CORRECT A REGISTRATION RETURNED FOR CLARIFICATION
router.post(
  '/registration/clarify',
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: 'draft-7',
    legacyHeaders: false
  }),
  answerClarification
);

// REPLACE A TEMPORARY PASSWORD FROM AN ADMINISTRATOR
router.post(
  '/password/replace-temporary',
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: 'draft-7',
    legacyHeaders: false
  }),
  replaceTemporaryPassword
);

// CURRENT AUTHENTICATED USER
// Requires a valid authentication token.
router.get(
  '/me',
  requireAuth,
  getCurrentUser
);

// PUBLIC REGISTRATION GEOGRAPHY
// Requested geography does not grant access permissions.
router.get(
  '/registration/states',
  listRegistrationStates
);

router.get(
  '/registration/lgas',
  listRegistrationLgas
);

router.get(
  '/registration/facilities',
  listRegistrationFacilities
);

// NEW USER REGISTRATION
// Limit registrations to 5 requests per 15 minutes.
// New accounts require administrator approval.
router.post(
  '/register',
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 5,
    standardHeaders: 'draft-7',
    legacyHeaders: false
  }),
  registerUser
);

export default router;
