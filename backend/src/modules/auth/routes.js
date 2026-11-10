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
  replaceTemporaryPassword,
  refreshSession,
  logout
} from './controller.js';
import { CSRF_HEADER } from './sessions.js';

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

// Refresh and sign-out read the session cookie, so they also need the header
// our own page sends; a request forged by another site cannot carry it.
function requirePageHeader(req, res, next) {
  if (req.get(CSRF_HEADER) !== '1') return res.status(403).json({ error: 'Request refused.' });
  return next();
}

// NEW ACCESS TOKEN FROM THE SESSION COOKIE
router.post(
  '/refresh',
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 300,
    standardHeaders: 'draft-7',
    legacyHeaders: false
  }),
  requirePageHeader,
  refreshSession
);

// SIGN OUT
router.post('/logout', requirePageHeader, logout);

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
