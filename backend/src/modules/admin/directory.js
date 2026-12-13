import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../../config/db.js';
import { requireAuth } from '../../middleware/auth.js';
import { canAssignRole, isAssignableRole, isSuperAdminOnlyRole, isValidRoleScope } from '../shared/permissions.js';
import { emailInUse, setPassword, temporaryPassword } from '../shared/credentials.js';
import {
  ROLE_LABELS, adminScope, isAdmin, managesState, ASSIGNMENT_STATE_SQL, ASSIGNMENT_JOINS_SQL,
  PAGE_SIZES, notify, audit, resolveGeography, startRoleHistory
} from '../shared/admin.js';

// User directory for the Super Administrator (all states) and the State CQI
// Coordinator (own state). Mounted at /api/admin.

const router = Router();
router.use(requireAuth);
const uuid = z.string().uuid();

const listQuery = z.object({
  q: z.string().trim().max(180).optional().default(''),
  stateId: uuid.optional(),
  lgaId: uuid.optional(),
  facilityId: uuid.optional(),
  role: z.string().max(60).refine((code) => code in ROLE_LABELS, 'Unknown role').optional(),
  status: z.enum(['all', 'active', 'pending', 'suspended']).optional().default('all'),
  page: z.coerce.number().int().min(1).optional().default(1),
  pageSize: z.coerce.number().int().refine((v) => PAGE_SIZES.includes(v), 'Page size must be 20, 50, 100 or 500').optional().default(20)
});

const STATUS_SQL = { active: "u.account_status = 'approved'", pending: "u.account_status = 'pending'", suspended: "u.account_status = 'suspended'", all: 'true' };

// Users this administrator can see: anyone with a role in their states, or a
// pending registration for their states. Expects $1 = national flag, $2 = state ids.
const VISIBLE_SQL = `
  u.account_status <> 'rejected' AND (
    $1::boolean
    OR EXISTS (
      SELECT 1 FROM user_role_assignments a ${ASSIGNMENT_JOINS_SQL}
      WHERE a.user_id = u.id AND ${ASSIGNMENT_STATE_SQL} = ANY($2::uuid[]))
    OR EXISTS (
      SELECT 1 FROM user_registration_requests rr
      WHERE rr.user_id = u.id AND u.account_status = 'pending' AND rr.requested_state_id = ANY($2::uuid[]))
  )`;

const ROLES_JSON_SQL = `
  COALESCE((
    SELECT json_agg(json_build_object(
      'id', a.id, 'role_code', r.code, 'scope_type', a.scope_type,
      'state_id', ${ASSIGNMENT_STATE_SQL},
      'lga_id', COALESCE(a.lga_id, af.lga_id),
      'facility_id', a.facility_id,
      'state_name', st.name, 'lga_name', COALESCE(al.name, afl.name), 'facility_name', af.name,
      'since', a.created_at) ORDER BY a.created_at)
    FROM user_role_assignments a JOIN roles r ON r.id = a.role_id ${ASSIGNMENT_JOINS_SQL}
    LEFT JOIN states st ON st.id = ${ASSIGNMENT_STATE_SQL}
    WHERE a.user_id = u.id), '[]'::json)`;

const REQUEST_JSON_SQL = `
  (SELECT json_build_object(
     'id', rr.id, 'national', rr.requested_national, 'state_id', rr.requested_state_id, 'lga_id', rr.requested_lga_id, 'facility_id', rr.requested_facility_id,
     'state_name', rs.name, 'lga_name', rl.name, 'facility_name', rf.name,
     'clarification_note', rr.clarification_note, 'clarification_requested_at', rr.clarification_requested_at,
     'created_at', rr.created_at)
   FROM user_registration_requests rr
   LEFT JOIN states rs ON rs.id = rr.requested_state_id
   LEFT JOIN lgas rl ON rl.id = rr.requested_lga_id
   LEFT JOIN facilities rf ON rf.id = rr.requested_facility_id
   WHERE rr.user_id = u.id AND rr.reviewed_at IS NULL
   ORDER BY rr.created_at DESC LIMIT 1)`;

export function scopeLabel(a) {
  if (a.scope_type === 'national') return 'National';
  if (a.scope_type === 'facility') return `${a.facility_name}, ${a.lga_name} LGA`;
  if (a.scope_type === 'lga') return `${a.lga_name} LGA, ${a.state_name}`;
  return `${a.state_name} State`;
}

/** Whether this administrator may change this user (roles, suspension). */
export function canManageUser(scope, viewerId, user) {
  if (user.id === viewerId) return false;
  if (user.roles.some((a) => a.role_code === 'super_admin')) return false;
  if (scope.national) return true;
  if (user.account_status === 'pending') return Boolean(user.request && scope.states.has(user.request.state_id));
  return user.roles.length > 0 && user.roles.every((a) => !isSuperAdminOnlyRole(a.role_code) && scope.states.has(a.state_id));
}

const shape = (scope, viewerId) => (row) => {
  const user = { ...row, roles: row.roles || [] };
  return {
    ...user,
    roles: user.roles.map((a) => ({ ...a, role_label: ROLE_LABELS[a.role_code] || a.role_code, scope_label: scopeLabel(a) })),
    can_manage: canManageUser(scope, viewerId, user)
  };
};

async function requireAdmin(req, res) {
  const scope = await adminScope(pool, req.user.id);
  if (!isAdmin(scope)) {
    res.status(403).json({ error: 'Only the Super Administrator and State CQI Coordinators manage users.' });
    return null;
  }
  return scope;
}

router.get('/users', async (req, res, next) => {
  try {
    const scope = await requireAdmin(req, res);
    if (!scope) return;
    const p = listQuery.safeParse(req.query);
    if (!p.success) return res.status(400).json({ error: 'Invalid filters', details: p.error.flatten() });
    const f = p.data;
    const params = [scope.national, [...scope.states], `%${f.q}%`, f.stateId || null, f.lgaId || null, f.facilityId || null, f.role || null];
    const where = `${VISIBLE_SQL}
      AND ${STATUS_SQL[f.status]}
      AND ($3 = '%%' OR u.full_name ILIKE $3 OR u.email ILIKE $3)
      AND ($7::text IS NULL OR EXISTS (SELECT 1 FROM user_role_assignments a JOIN roles r ON r.id = a.role_id WHERE a.user_id = u.id AND r.code = $7))
      AND ($4::uuid IS NULL AND $5::uuid IS NULL AND $6::uuid IS NULL OR EXISTS (
            SELECT 1 FROM user_role_assignments a ${ASSIGNMENT_JOINS_SQL}
            WHERE a.user_id = u.id
              AND ($4::uuid IS NULL OR ${ASSIGNMENT_STATE_SQL} = $4)
              AND ($5::uuid IS NULL OR COALESCE(a.lga_id, af.lga_id) = $5)
              AND ($6::uuid IS NULL OR a.facility_id = $6))
          OR EXISTS (
            SELECT 1 FROM user_registration_requests rr
            WHERE rr.user_id = u.id AND u.account_status = 'pending'
              AND ($4::uuid IS NULL OR rr.requested_state_id = $4)
              AND ($5::uuid IS NULL OR rr.requested_lga_id = $5)
              AND ($6::uuid IS NULL OR rr.requested_facility_id = $6)))`;
    const total = await pool.query(`SELECT count(*)::int AS n FROM users u WHERE ${where}`, params);
    const rows = await pool.query(
      `SELECT u.id, u.full_name, u.email, u.phone, u.account_status, u.created_at,
         ${ROLES_JSON_SQL} AS roles, ${REQUEST_JSON_SQL} AS request
       FROM users u WHERE ${where}
       ORDER BY (u.account_status = 'pending') DESC, u.full_name, u.id
       LIMIT $8 OFFSET $9`,
      [...params, f.pageSize, (f.page - 1) * f.pageSize]
    );
    res.json({ users: rows.rows.map(shape(scope, req.user.id)), total: total.rows[0].n, page: f.page, pageSize: f.pageSize });
  } catch (err) {
    next(err);
  }
});

// Tiles, By LGA and By role, for the administrator's states.
router.get('/users/overview', async (req, res, next) => {
  try {
    const scope = await requireAdmin(req, res);
    if (!scope) return;
    const stateFilter = req.query.stateId && uuid.safeParse(req.query.stateId).success ? req.query.stateId : null;
    const states = await pool.query(
      `SELECT id, name FROM states WHERE is_active = true AND ($1::boolean OR id = ANY($2::uuid[])) AND ($3::uuid IS NULL OR id = $3) ORDER BY name`,
      [scope.national, [...scope.states], stateFilter]
    );
    const stateIds = states.rows.map((s) => s.id);
    // With a state chosen, every count (tiles, By LGA, By role) covers that state only.
    const vis = stateFilter ? [false, stateIds] : [scope.national, [...scope.states]];
    const allStates = stateFilter
      ? (await pool.query(`SELECT id, name FROM states WHERE is_active = true AND ($1::boolean OR id = ANY($2::uuid[])) ORDER BY name`, [scope.national, [...scope.states]])).rows
      : states.rows;
    const counts = await pool.query(
      `SELECT u.account_status, count(*)::int AS n FROM users u WHERE ${VISIBLE_SQL} GROUP BY 1`, vis);
    const count = (s) => counts.rows.find((r) => r.account_status === s)?.n || 0;

    const lgas = await pool.query(
      `SELECT l.id, l.name, s.name AS state_name,
         (SELECT count(*)::int FROM facilities f WHERE f.lga_id = l.id AND f.is_active) AS facilities_total,
         (SELECT count(DISTINCT f.id)::int FROM facilities f
            JOIN user_role_assignments a ON a.facility_id = f.id JOIN roles r ON r.id = a.role_id JOIN users u ON u.id = a.user_id
            WHERE f.lga_id = l.id AND r.code = 'facility_focal' AND u.account_status = 'approved') AS facilities_with_focal,
         COALESCE((SELECT json_agg(u.full_name ORDER BY u.full_name) FROM user_role_assignments a JOIN roles r ON r.id = a.role_id
            JOIN users u ON u.id = a.user_id
            WHERE a.lga_id = l.id AND r.code = 'lga_supervisor' AND u.account_status = 'approved'), '[]'::json) AS supervisors,
         COALESCE((SELECT json_agg(json_build_object('facility', f.name, 'name', u.full_name) ORDER BY f.name)
            FROM user_role_assignments a JOIN roles r ON r.id = a.role_id JOIN users u ON u.id = a.user_id JOIN facilities f ON f.id = a.facility_id
            WHERE f.lga_id = l.id AND r.code = 'facility_focal' AND u.account_status = 'approved'), '[]'::json) AS focal_persons,
         (SELECT count(DISTINCT a.user_id)::int FROM user_role_assignments a ${ASSIGNMENT_JOINS_SQL} JOIN users u ON u.id = a.user_id
            WHERE COALESCE(a.lga_id, af.lga_id) = l.id AND u.account_status = 'approved') AS active_users
       FROM lgas l JOIN states s ON s.id = l.state_id
       WHERE l.state_id = ANY($1::uuid[])
       ORDER BY s.name, l.name`,
      [stateIds]
    );

    const roles = await pool.query(
      `SELECT r.code, u.full_name FROM user_role_assignments a JOIN roles r ON r.id = a.role_id
       JOIN users u ON u.id = a.user_id ${ASSIGNMENT_JOINS_SQL}
       WHERE u.account_status = 'approved' AND ($1::boolean OR ${ASSIGNMENT_STATE_SQL} = ANY($2::uuid[]))
       ORDER BY u.full_name`, vis);
    const byRole = Object.keys(ROLE_LABELS)
      .filter((code) => (scope.national && !stateFilter) || !['super_admin', 'national_admin'].includes(code))
      .map((code) => {
        const names = [...new Set(roles.rows.filter((r) => r.code === code).map((r) => r.full_name))];
        return { code, label: ROLE_LABELS[code], count: names.length, names: names.slice(0, 8), more: Math.max(0, names.length - 8) };
      });

    const withoutSupervisor = lgas.rows.filter((l) => !l.supervisors.length).length;
    res.json({
      states: allStates,
      selectedStateId: stateFilter,
      tiles: { active: count('approved'), pending: count('pending'), suspended: count('suspended'), lgas_without_supervisor: withoutSupervisor, lgas_total: lgas.rows.length },
      byLga: lgas.rows,
      byRole
    });
  } catch (err) {
    next(err);
  }
});

async function loadUser(client, scope, viewerId, userId) {
  const r = await client.query(
    `SELECT u.id, u.full_name, u.email, u.phone, u.account_status, u.created_at,
       ${ROLES_JSON_SQL} AS roles, ${REQUEST_JSON_SQL} AS request
     FROM users u WHERE u.id = $3 AND ${VISIBLE_SQL}`,
    [scope.national, [...scope.states], userId]
  );
  return r.rowCount ? shape(scope, viewerId)(r.rows[0]) : null;
}

router.get('/users/:id', async (req, res, next) => {
  try {
    if (!uuid.safeParse(req.params.id).success) return res.status(400).json({ error: 'Invalid user ID' });
    const scope = await requireAdmin(req, res);
    if (!scope) return;
    const user = await loadUser(pool, scope, req.user.id, req.params.id);
    if (!user) return res.status(404).json({ error: 'User not found in your scope' });
    const history = await pool.query(
      `SELECT h.role_code, h.scope_type, h.started_at, h.ended_at, h.start_reason, h.end_reason,
         s.name AS state_name, COALESCE(l.name, fl.name) AS lga_name, f.name AS facility_name, cb.full_name AS changed_by_name
       FROM role_assignment_history h
       LEFT JOIN lgas l ON l.id = h.lga_id LEFT JOIN facilities f ON f.id = h.facility_id LEFT JOIN lgas fl ON fl.id = f.lga_id
       LEFT JOIN states s ON s.id = COALESCE(h.state_id, l.state_id, fl.state_id)
       LEFT JOIN users cb ON cb.id = h.changed_by
       WHERE h.user_id = $1 ORDER BY h.started_at DESC, h.id`,
      [req.params.id]
    );
    res.json({
      user,
      history: history.rows.map((h) => ({ ...h, role_label: ROLE_LABELS[h.role_code] || h.role_code, scope_label: scopeLabel(h) }))
    });
  } catch (err) {
    next(err);
  }
});

const reasonBody = z.object({ reason: z.string().trim().min(5, 'Give a reason of at least 5 characters').max(2000) }).strict();

async function setSuspended(req, res, next, suspend) {
  if (!uuid.safeParse(req.params.id).success) return res.status(400).json({ error: 'Invalid user ID' });
  const p = reasonBody.safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: p.error.issues[0]?.message || 'A reason is required' });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const scope = await adminScope(client, req.user.id);
    if (!isAdmin(scope)) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'Only the Super Administrator and State CQI Coordinators manage users.' });
    }
    await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [req.params.id]);
    const user = await loadUser(client, scope, req.user.id, req.params.id);
    if (!user) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'User not found in your scope' });
    }
    if (!user.can_manage) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: user.id === req.user.id ? 'You cannot suspend your own account.' : 'Only the Super Administrator can change this account.' });
    }
    const from = suspend ? 'approved' : 'suspended';
    if (user.account_status !== from) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: suspend ? 'Only an active account can be suspended.' : 'Only a suspended account can be reactivated.' });
    }
    await client.query(
      `UPDATE users SET account_status = $2, is_active = $3, updated_at = now() WHERE id = $1`,
      [user.id, suspend ? 'suspended' : 'approved', !suspend]
    );
    // A suspended person is signed out everywhere at once.
    if (suspend) await client.query('UPDATE user_sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [user.id]);
    await audit(client, req.user.id, suspend ? 'user_suspended' : 'user_reactivated', 'user', user.id, { reason: p.data.reason });
    if (!suspend) await notify(client, user.id, 'user_reactivated', 'Account reactivated', 'Your account is active again.', '/');
    await client.query('COMMIT');
    res.json({ message: suspend ? `${user.full_name} is suspended. Their history is kept.` : `${user.full_name} is active again.` });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
}

router.post('/users/:id/suspend', (req, res, next) => setSuspended(req, res, next, true));
router.post('/users/:id/reactivate', (req, res, next) => setSuspended(req, res, next, false));

// Return a registration for clarification (for example the wrong facility).
// The applicant sees the note when they next try to sign in and can correct it.
const clarifyBody = z.object({ note: z.string().trim().min(5, 'Say what needs correcting (at least 5 characters)').max(2000) }).strict();

router.post('/registrations/:id/clarify', async (req, res, next) => {
  if (!uuid.safeParse(req.params.id).success) return res.status(400).json({ error: 'Invalid registration ID' });
  const p = clarifyBody.safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: p.error.issues[0]?.message || 'A note is required' });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const r = await client.query(
      `SELECT rr.*, u.account_status FROM user_registration_requests rr JOIN users u ON u.id = rr.user_id
       WHERE rr.id = $1 FOR UPDATE OF rr`, [req.params.id]);
    const record = r.rows[0];
    if (!record) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Registration not found' });
    }
    const scope = await adminScope(client, req.user.id);
    if (!managesState(scope, record.requested_state_id)) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'Outside your assigned state' });
    }
    if (record.account_status !== 'pending' || record.reviewed_at) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Registration already reviewed' });
    }
    await client.query(
      `UPDATE user_registration_requests SET clarification_note = $2, clarification_requested_at = now(), clarification_requested_by = $3 WHERE id = $1`,
      [record.id, p.data.note, req.user.id]
    );
    await audit(client, req.user.id, 'registration_returned', 'user_registration_request', record.id, { userId: record.user_id, note: p.data.note });
    await client.query('COMMIT');
    res.json({ message: 'Returned for clarification. The applicant sees your note when they next sign in.' });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
});

// Locks the user row and checks this administrator may change the account.
// Sends the refusal and returns null when not.
async function managedUser(client, req, res) {
  const scope = await adminScope(client, req.user.id);
  if (!isAdmin(scope)) {
    res.status(403).json({ error: 'Only the Super Administrator and State CQI Coordinators manage users.' });
    return null;
  }
  await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [req.params.id]);
  const user = await loadUser(client, scope, req.user.id, req.params.id);
  if (!user) {
    res.status(404).json({ error: 'User not found in your scope' });
    return null;
  }
  if (!user.can_manage) {
    res.status(403).json({ error: user.id === req.user.id ? 'Change your own sign-in details from your account menu.' : 'Only the Super Administrator can change this account.' });
    return null;
  }
  return user;
}

async function inTransaction(req, res, next, work) {
  if (!uuid.safeParse(req.params.id).success) return res.status(400).json({ error: 'Invalid user ID' });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const done = await work(client);
    await client.query(done ? 'COMMIT' : 'ROLLBACK');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally {
    client.release();
  }
}

// Correct a user's email address (a typo at registration, a new work address).
const emailBody = z.object({
  email: z.string().trim().email('Enter a valid email address').max(254),
  reason: z.string().trim().min(5, 'Give a reason of at least 5 characters').max(2000)
}).strict();

router.put('/users/:id/email', (req, res, next) => inTransaction(req, res, next, async (client) => {
  const p = emailBody.safeParse(req.body);
  if (!p.success) { res.status(400).json({ error: p.error.issues[0]?.message || 'Check the email address' }); return false; }
  const user = await managedUser(client, req, res);
  if (!user) return false;
  if (user.email.toLowerCase() === p.data.email.toLowerCase()) { res.status(400).json({ error: 'That is already their email address.' }); return false; }
  if (await emailInUse(client, p.data.email, user.id)) { res.status(409).json({ error: 'Another account already uses that email address.' }); return false; }
  await client.query('UPDATE users SET email = $2, email_verified_at = NULL, updated_at = now() WHERE id = $1', [user.id, p.data.email]);
  await audit(client, req.user.id, 'email_changed', 'user', user.id, { via: 'administrator', from: user.email, to: p.data.email, reason: p.data.reason });
  await notify(client, user.id, 'email_changed', 'Email address changed', `Your sign-in email is now ${p.data.email}.`, '/account');
  res.json({ message: `${user.full_name} now signs in with ${p.data.email}.` });
  return true;
}));

// Issue a one-time temporary password, for someone who forgot theirs.
// The administrator passes it on; the user must replace it at the next sign-in.
// Their open sessions end. The temporary password is shown once and never stored in plain text.
router.post('/users/:id/reset-password', (req, res, next) => inTransaction(req, res, next, async (client) => {
  const p = reasonBody.safeParse(req.body);
  if (!p.success) { res.status(400).json({ error: p.error.issues[0]?.message || 'A reason is required' }); return false; }
  const user = await managedUser(client, req, res);
  if (!user) return false;
  if (user.account_status === 'suspended') { res.status(409).json({ error: 'Reactivate the account before resetting its password.' }); return false; }
  const temporary = temporaryPassword();
  await setPassword(client, user.id, temporary, { mustChange: true });
  await audit(client, req.user.id, 'password_reset', 'user', user.id, { reason: p.data.reason });
  res.json({
    message: `Temporary password issued for ${user.full_name}. Give it to them directly. They must choose a new password when they sign in.`,
    temporaryPassword: temporary,
    email: user.email
  });
  return true;
}));

// Since 11 December 2026 a State CQI Coordinator can add users too, with the
// roles they may give and only in their own state.
// The Super Administrator adds a user directly (agreed 8 December 2026,
// mockup 5). The account is approved at once with one role at one place.
// StrideQI makes a temporary password, shown once to the Super Administrator
// and never stored in plain text; the user must replace it at first sign-in.
const addUserBody = z.object({
  fullName: z.string().trim().min(2, 'Enter the full name').max(180),
  email: z.string().trim().email('Enter a valid email address').max(254),
  phone: z.string().trim().max(40).regex(/^[0-9+()\-\s]*$/, 'Use digits, spaces, + ( ) and - only in the phone number').nullish(),
  roleCode: z.string().max(60).refine(isAssignableRole, 'Choose a role'),
  scopeType: z.enum(['national', 'state', 'lga', 'facility']),
  stateId: uuid.nullish(),
  lgaId: uuid.nullish(),
  facilityId: uuid.nullish(),
  note: z.string().trim().max(2000).optional().default('')
}).strict();

router.post('/users', async (req, res, next) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const scope = await adminScope(client, req.user.id);
    // The Super Administrator adds anyone; a role that gives roles in its
    // state (the State CQI Coordinator) adds the roles it may give, in its state.
    if (!isAdmin(scope)) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'Only the Super Administrator or a State CQI Coordinator adds users.' });
    }
    const p = addUserBody.safeParse(req.body);
    if (!p.success) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: p.error.issues[0]?.message || 'Check the details' });
    }
    const d = p.data;
    if (!isValidRoleScope(d.roleCode, d.scopeType)) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: `${ROLE_LABELS[d.roleCode]} is not given at that level.` });
    }
    if (!canAssignRole({ superAdmin: scope.national, coordinatorStates: scope.states }, d.roleCode, d.scopeType)) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: `Only the Super Administrator adds a ${ROLE_LABELS[d.roleCode]}.` });
    }
    // Only the id for the role's level is kept (a facility role stores the facility only).
    const place = await resolveGeography(client, {
      scopeType: d.scopeType,
      stateId: d.scopeType === 'state' ? d.stateId : null,
      lgaId: d.scopeType === 'lga' ? d.lgaId : null,
      facilityId: d.scopeType === 'facility' ? d.facilityId : null
    });
    if (!place) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Choose the place for this role.' });
    }
    if (!managesState(scope, place.stateId)) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'You can add users in your own state only.' });
    }
    if (await emailInUse(client, d.email, '00000000-0000-0000-0000-000000000000')) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'An account already uses that email address.' });
    }

    const addedBy = scope.national
      ? 'the Super Administrator'
      : (await client.query('SELECT full_name FROM users WHERE id = $1', [req.user.id])).rows[0]?.full_name || 'your State CQI Coordinator';
    const temporary = temporaryPassword();
    const user = (await client.query(
      `INSERT INTO users (full_name, email, phone, password_hash, is_active, account_status)
       VALUES ($1, $2, $3, 'not-set', true, 'approved') RETURNING id`,
      [d.fullName, d.email, d.phone || null]
    )).rows[0];
    await setPassword(client, user.id, temporary, { mustChange: true });

    const role = await client.query('SELECT id FROM roles WHERE code = $1', [d.roleCode]);
    const assignment = (await client.query(
      `INSERT INTO user_role_assignments (user_id, role_id, scope_type, state_id, lga_id, facility_id)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [user.id, role.rows[0].id, d.scopeType,
        d.scopeType === 'state' ? d.stateId : null, d.scopeType === 'lga' ? d.lgaId : null, d.scopeType === 'facility' ? d.facilityId : null]
    )).rows[0];
    await startRoleHistory(client, assignment, d.roleCode, { reason: d.note || `Added by ${addedBy}`, actorId: req.user.id });
    await audit(client, req.user.id, 'user_created_by_admin', 'user', user.id,
      { roleCode: d.roleCode, scopeType: d.scopeType, place: place.label, note: d.note || null });
    await notify(client, user.id, 'account_created', 'Welcome to StrideQI',
      `Your account was created by ${addedBy}. Your role: ${ROLE_LABELS[d.roleCode]}, ${place.label}.`, '/');
    await client.query('COMMIT');
    return res.status(201).json({
      message: `${d.fullName} can now sign in as ${ROLE_LABELS[d.roleCode]}, ${place.label}. Give them the temporary password directly. They must choose a new password when they sign in.`,
      userId: user.id,
      email: d.email,
      temporaryPassword: temporary
    });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    return next(err);
  } finally {
    client.release();
  }
});

export default router;
