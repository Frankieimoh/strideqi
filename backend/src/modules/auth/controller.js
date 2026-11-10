import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { audit, notifyCoordinatorsOf } from '../shared/admin.js';
import { DUMMY_HASH, PASSWORD_MAX, passwordProblem, setPassword } from '../shared/credentials.js';
import { pool } from '../../config/db.js';
import {
  ACCESS_TOKEN_SECONDS,
  clearSessionCookie,
  createSession,
  hashToken,
  issueAccessToken,
  readCookie,
  sessionProblem,
  setSessionCookie
} from './sessions.js';

import {
  loginSchema,
  uuid,
  registrationSchema,
  registrationPlace
} from './schema.js';

import {
  getUserAssignments,
  getRegistrationStates,
  getRegistrationLgas,
  getRegistrationFacilities,
  createRegistration
} from './service.js';

// Return only safe user information.
// Password hashes must never be included in API responses.
function publicUser(user, assignments) {
  return {
    id: user.id,
    fullName: user.full_name,
    email: user.email,
    accountStatus: user.account_status,
    roles: assignments
  };
}

// Why a correct password still cannot sign in. Only reached after the
// password has been checked, so it never reveals anything to a stranger.
async function accessRefusal(user) {
  if (user.account_status === 'suspended') {
    return { error: 'Your account is suspended. Contact your State CQI Coordinator.', code: 'suspended' };
  }
  if (user.account_status === 'pending') {
    const r = await pool.query(
      `SELECT rr.clarification_note, rr.requested_state_id, rr.requested_lga_id, rr.requested_facility_id,
         rr.requested_national, s.name AS state_name, l.name AS lga_name, f.name AS facility_name,
         EXISTS (SELECT 1 FROM user_role_assignments a JOIN roles ro ON ro.id = a.role_id
                 WHERE ro.code = 'state_coordinator' AND a.scope_type = 'state' AND a.state_id = rr.requested_state_id) AS has_coordinator
       FROM user_registration_requests rr LEFT JOIN states s ON s.id = rr.requested_state_id
       LEFT JOIN lgas l ON l.id = rr.requested_lga_id LEFT JOIN facilities f ON f.id = rr.requested_facility_id
       WHERE rr.user_id = $1 AND rr.reviewed_at IS NULL ORDER BY rr.created_at DESC LIMIT 1`,
      [user.id]
    );
    const request = r.rows[0];
    if (request?.clarification_note) {
      return {
        error: 'Your registration was returned for clarification.',
        code: 'clarification_requested',
        note: request.clarification_note,
        request: {
          nationalLevel: request.requested_national,
          stateId: request.requested_state_id, lgaId: request.requested_lga_id, facilityId: request.requested_facility_id,
          stateName: request.state_name, lgaName: request.lga_name, facilityName: request.facility_name
        }
      };
    }
    // National level requests, and states with no coordinator yet, go to the
    // Super Administrator.
    const approver = request && !request.requested_national && request.has_coordinator
      ? 'your State CQI Coordinator' : 'the Super Administrator';
    return { error: `Your registration is waiting for approval by ${approver}.`, code: 'pending' };
  }
  return { error: 'Account is not approved for access', code: 'not_approved' };
}

// Authenticate an existing approved user.
export async function login(req, res, next) {
  try {
    const parsed = loginSchema.safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({
        error: 'Valid email and password required'
      });
    }

    const { email, password } = parsed.data;

    const result = await pool.query(
      `
      SELECT
        id,
        full_name,
        email,
        password_hash,
        is_active,
        account_status,
        must_change_password
      FROM users
      WHERE lower(email) = lower($1)
      `,
      [email]
    );

    const user = result.rows[0];

    const valid = await bcrypt.compare(
      password,
      user?.password_hash ||
        '$2a$12$eImiTXuWVxfM37uY4JANjQe6N.nF0bTY1uV8YtL3rm0P6C1WbQ2Hu'
    );

    if (!user || !valid) {
      return res.status(401).json({
        error: 'Invalid credentials'
      });
    }

    if (!user.is_active || user.account_status !== 'approved') {
      return res.status(403).json(await accessRefusal(user));
    }

    // Signed in with a temporary password from an administrator: choose a new one first.
    if (user.must_change_password) {
      return res.status(403).json({
        error: 'You signed in with a temporary password. Choose a new password to continue.',
        code: 'password_change_required'
      });
    }

    const assignments = await getUserAssignments(user.id);

    // The session key goes into an HttpOnly cookie; the access token is
    // returned for the page to keep in memory only.
    const { token: sessionToken, session } = await createSession(pool, user.id, req.headers['user-agent']);
    setSessionCookie(res, sessionToken, session.expires_at);

    return res.json({
      accessToken: issueAccessToken(user.id, session.id),
      tokenType: 'Bearer',
      expiresIn: ACCESS_TOKEN_SECONDS,
      user: publicUser(user, assignments)
    });
  } catch (error) {
    next(error);
  }
}

// A new access token from the session cookie. Used when the page opens, and
// before the current access token runs out.
export async function refreshSession(req, res, next) {
  try {
    const token = readCookie(req);
    if (!token) return res.status(401).json({ error: 'Not signed in', code: 'no_session' });

    const row = (await pool.query(
      `SELECT s.id, s.user_id, s.expires_at, s.revoked_at, s.last_used_at, s.created_at,
              u.full_name, u.email, u.is_active, u.account_status, u.password_changed_at, u.must_change_password
       FROM user_sessions s JOIN users u ON u.id = s.user_id
       WHERE s.refresh_token_hash = $1`,
      [hashToken(token)]
    )).rows[0];

    const problem = sessionProblem(row, row);
    if (problem || row.must_change_password) {
      if (row && !row.revoked_at) await pool.query('UPDATE user_sessions SET revoked_at = now() WHERE id = $1', [row.id]);
      clearSessionCookie(res);
      return res.status(401).json({
        error: problem === 'Password changed' ? 'Your password was changed. Please sign in again.' : 'Your session has ended. Please sign in again.',
        code: 'session_ended'
      });
    }

    await pool.query('UPDATE user_sessions SET last_used_at = now() WHERE id = $1', [row.id]);
    const assignments = await getUserAssignments(row.user_id);
    return res.json({
      accessToken: issueAccessToken(row.user_id, row.id),
      tokenType: 'Bearer',
      expiresIn: ACCESS_TOKEN_SECONDS,
      user: publicUser({ id: row.user_id, full_name: row.full_name, email: row.email, account_status: row.account_status }, assignments)
    });
  } catch (error) {
    next(error);
  }
}

// Sign out: end the session on the server and remove the cookie.
export async function logout(req, res, next) {
  try {
    const token = readCookie(req);
    if (token) {
      await pool.query(
        'UPDATE user_sessions SET revoked_at = now() WHERE refresh_token_hash = $1 AND revoked_at IS NULL',
        [hashToken(token)]
      );
    }
    clearSessionCookie(res);
    return res.json({ message: 'Signed out.' });
  } catch (error) {
    next(error);
  }
}

// Retrieve the currently authenticated user.
export async function getCurrentUser(req, res, next) {
  try {
    const result = await pool.query(
      `
      SELECT
        id,
        full_name,
        email,
        is_active,
        account_status
      FROM users
      WHERE id = $1
      `,
      [req.user.id]
    );

    const user = result.rows[0];

    if (
      !user ||
      !user.is_active ||
      user.account_status !== 'approved'
    ) {
      return res.status(403).json({
        error: 'Account is not approved for access'
      });
    }

    const assignments = await getUserAssignments(user.id);

    return res.json({
      user: publicUser(user, assignments),
      assignments
    });
  } catch (error) {
    next(error);
  }
}

// List active states available for registration.
export async function listRegistrationStates(_req, res, next) {
  try {
    const states = await getRegistrationStates();

    return res.json(states);
  } catch (error) {
    next(error);
  }
}

// List LGAs belonging to the selected state.
export async function listRegistrationLgas(req, res, next) {
  try {
    if (!uuid.safeParse(req.query.state_id).success) {
      return res.status(400).json({
        error: 'Valid state_id required'
      });
    }

    const lgas = await getRegistrationLgas(req.query.state_id);

    return res.json(lgas);
  } catch (error) {
    next(error);
  }
}

// List active facilities belonging to the selected LGA.
export async function listRegistrationFacilities(req, res, next) {
  try {
    if (!uuid.safeParse(req.query.lga_id).success) {
      return res.status(400).json({
        error: 'Valid lga_id required'
      });
    }

    const facilities = await getRegistrationFacilities(req.query.lga_id);

    return res.json(facilities);
  } catch (error) {
    next(error);
  }
}

// Register a new user for administrator review.
// Requested geography does not grant access permissions.
export async function registerUser(req, res, next) {
  try {
    const parsed = registrationSchema.safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({
        error: 'Invalid registration details',
        details: parsed.error.flatten()
      });
    }

    const result = await createRegistration(parsed.data);

    if (result.error) {
      return res.status(result.status).json({
        error: result.error
      });
    }

    return res.status(201).json({
      message: 'Registration received. Await administrator review.'
    });
  } catch (error) {
    next(error);
  }
}

// A pending applicant whose registration was returned corrects their state,
// LGA or facility. They prove who they are with their email and password.
const clarifySchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
  nationalLevel: z.boolean().optional().default(false),
  stateId: uuid.nullish(),
  lgaId: uuid.nullish(),
  facilityId: uuid.nullish()
}).strict().superRefine(registrationPlace);

export async function answerClarification(req, res, next) {
  const parsed = clarifySchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Email, password and a state (or national level) are required' });
  const d = parsed.data;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const u = await client.query(
      'SELECT id, full_name, password_hash, account_status FROM users WHERE lower(email) = lower($1)', [d.email]);
    const user = u.rows[0];
    const valid = await bcrypt.compare(d.password, user?.password_hash || '$2a$12$eImiTXuWVxfM37uY4JANjQe6N.nF0bTY1uV8YtL3rm0P6C1WbQ2Hu');
    if (!user || !valid) {
      await client.query('ROLLBACK');
      return res.status(401).json({ error: 'Invalid credentials' });
    }
    const rr = await client.query(
      `SELECT id FROM user_registration_requests WHERE user_id = $1 AND reviewed_at IS NULL AND clarification_note IS NOT NULL
       ORDER BY created_at DESC LIMIT 1 FOR UPDATE`, [user.id]);
    if (user.account_status !== 'pending' || !rr.rowCount) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'There is nothing to correct on this registration.' });
    }
    const g = d.nationalLevel ? { state_id: null, lga_id: null, facility_id: null } : (await client.query(
      `SELECT s.id AS state_id,
         (SELECT l.id FROM lgas l WHERE l.id = $2 AND l.state_id = s.id) AS lga_id,
         (SELECT f.id FROM facilities f JOIN lgas l ON l.id = f.lga_id
            WHERE f.id = $3 AND f.is_active = true AND l.state_id = s.id AND ($2::uuid IS NULL OR f.lga_id = $2)) AS facility_id
       FROM states s WHERE s.id = $1 AND s.is_active = true`,
      [d.stateId, d.lgaId || null, d.facilityId || null])).rows[0];
    if (!g || (d.lgaId && !g.lga_id) || (d.facilityId && !g.facility_id)) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'The LGA or facility does not belong to the chosen state.' });
    }
    await client.query(
      `UPDATE user_registration_requests
       SET requested_state_id = $2, requested_lga_id = $3, requested_facility_id = $4, requested_national = $5,
           clarification_note = NULL, clarification_requested_at = NULL
       WHERE id = $1`,
      [rr.rows[0].id, g.state_id, g.lga_id, g.facility_id, Boolean(d.nationalLevel)]);
    const coordinators = d.nationalLevel ? { rowCount: 0, rows: [] } : await client.query(
      `SELECT DISTINCT a.user_id FROM user_role_assignments a JOIN roles r ON r.id = a.role_id
       WHERE (r.code = 'state_coordinator' AND a.scope_type = 'state' AND a.state_id = $1)`, [d.stateId]);
    const recipients = coordinators.rowCount ? coordinators.rows : (await client.query(
      `SELECT DISTINCT a.user_id FROM user_role_assignments a JOIN roles r ON r.id = a.role_id WHERE r.code = 'super_admin'`)).rows;
    for (const c of recipients) {
      await client.query(
        `INSERT INTO notifications (user_id, event_code, title, body, link_path) VALUES ($1, 'registration_clarified', 'Registration corrected', $2, '/users?tab=pending')`,
        [c.user_id, `${user.full_name} has corrected their registration details. Please review it again.`]);
    }
    await client.query(
      `INSERT INTO audit_logs (actor_id, event_code, entity_type, entity_id, metadata) VALUES ($1, 'registration_clarified', 'user_registration_request', $2, '{}'::jsonb)`,
      [user.id, rr.rows[0].id]);
    await client.query('COMMIT');
    res.json({ message: 'Thank you. Your corrected details have been sent for approval.' });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
}

// Replace a temporary password issued by an administrator. Called from the
// sign-in page, so the person proves who they are with the temporary password.
const expiredSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
  newPassword: z.string().max(PASSWORD_MAX)
}).strict();

export async function replaceTemporaryPassword(req, res, next) {
  const parsed = expiredSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Email, temporary password and a new password are required.' });
  const d = parsed.data;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const u = await client.query(
      `SELECT id, email, password_hash, is_active, account_status, must_change_password FROM users WHERE lower(email) = lower($1) FOR UPDATE`, [d.email]);
    const user = u.rows[0];
    const valid = await bcrypt.compare(d.password, user?.password_hash || DUMMY_HASH);
    if (!user || !valid) {
      await client.query('ROLLBACK');
      return res.status(401).json({ error: 'Invalid credentials' });
    }
    if (!user.must_change_password) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'This account does not need a new password. Sign in as usual.' });
    }
    const problem = passwordProblem(d.newPassword, { email: user.email, current: d.password });
    if (problem) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: problem });
    }
    await setPassword(client, user.id, d.newPassword, { mustChange: false });
    await audit(client, user.id, 'password_changed', 'user', user.id, { via: 'temporary_password' });
    const named = await client.query('SELECT full_name FROM users WHERE id = $1', [user.id]);
    await notifyCoordinatorsOf(client, user.id, 'user_password_changed', 'Temporary password replaced',
      `${named.rows[0].full_name} signed in with their temporary password and chose a new one.`);
    await client.query('COMMIT');
    res.json({ message: 'Your new password is saved.' });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    next(error);
  } finally {
    client.release();
  }
}
