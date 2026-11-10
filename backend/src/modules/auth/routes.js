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

const FIFTEEN_MINUTES = 15 * 60 * 1000;

// Every limit answers in JSON with a plain message, like the rest of the API,
// so the page can show it instead of a parsing error.
function limiter(limit, message, extra = {}) {
  return rateLimit({
    windowMs: FIFTEEN_MINUTES,
    limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (_req, res, _next, options) =>
      res.status(options.statusCode).json({ error: message, code: 'too_many_attempts' }),
    ...extra
  });
}

const WAIT = 'Please wait 15 minutes and try again.';

// LOGIN
// Only failed sign-ins count, so staff who share one office network, or one
// person signing in to several accounts, are not locked out by successful
// sign-ins. Two limits: 10 failed tries for one email from one network, and
// 50 failed tries for any emails from one network (stops guessing across
// many accounts).
const loginPerAccount = limiter(10, `Too many failed sign-in attempts for this email. ${WAIT}`, {
  skipSuccessfulRequests: true,
  keyGenerator: (req) => `${req.ip}|${String(req.body?.email ?? '').trim().toLowerCase()}`
});
const loginPerNetwork = limiter(50, `Too many failed sign-in attempts from this network. ${WAIT}`, {
  skipSuccessfulRequests: true
});
router.post('/login', loginPerNetwork, loginPerAccount, login);

// Refresh and sign-out read the session cookie, so they also need the header
// our own page sends; a request forged by another site cannot carry it.
function requirePageHeader(req, res, next) {
  if (req.get(CSRF_HEADER) !== '1') return res.status(403).json({ error: 'Request refused.' });
  return next();
}

// NEW ACCESS TOKEN FROM THE SESSION COOKIE
router.post(
  '/refresh',
  limiter(300, `Too many requests. ${WAIT}`),
  requirePageHeader,
  refreshSession
);

// SIGN OUT
router.post('/logout', requirePageHeader, logout);

// CORRECT A REGISTRATION RETURNED FOR CLARIFICATION
router.post(
  '/registration/clarify',
  limiter(10, `Too many attempts. ${WAIT}`),
  answerClarification
);

// REPLACE A TEMPORARY PASSWORD FROM AN ADMINISTRATOR
router.post(
  '/password/replace-temporary',
  limiter(10, `Too many attempts. ${WAIT}`),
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
// Limit registrations to 20 per 15 minutes from one network (a facility's staff
// often share one internet connection).
// New accounts require administrator approval.
router.post(
  '/register',
  limiter(20, `Too many new accounts from this network. ${WAIT}`),
  registerUser
);

export default router;
