import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../../config/db.js';
import { requireAuth } from '../../middleware/auth.js';
import { ROLE_LABELS, ASSIGNMENT_STATE_SQL, ASSIGNMENT_JOINS_SQL } from '../shared/admin.js';
import { scopeLabel } from '../admin/directory.js';

// The signed-in person's own profile and, for LGA and facility roles, a
// read-only list of their team. Mounted at /api/me.
const router = Router();
router.use(requireAuth);

const ROLES_SQL = `
  SELECT a.id, r.code AS role_code, a.scope_type, a.lga_id, a.facility_id,
    ${ASSIGNMENT_STATE_SQL} AS state_id, COALESCE(a.lga_id, af.lga_id) AS resolved_lga_id,
    st.name AS state_name, COALESCE(al.name, afl.name) AS lga_name, af.name AS facility_name
  FROM user_role_assignments a JOIN roles r ON r.id = a.role_id ${ASSIGNMENT_JOINS_SQL}
  LEFT JOIN states st ON st.id = ${ASSIGNMENT_STATE_SQL}
  WHERE a.user_id = $1 ORDER BY a.created_at`;

router.get('/profile', async (req, res, next) => {
  try {
    const u = await pool.query('SELECT id, full_name, email, phone, created_at FROM users WHERE id = $1', [req.user.id]);
    const roles = await pool.query(ROLES_SQL, [req.user.id]);
    const move = await pool.query(
      `SELECT id FROM redeployment_requests WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1`, [req.user.id]);
    res.json({
      user: u.rows[0],
      roles: roles.rows.map((a) => ({ ...a, role_label: ROLE_LABELS[a.role_code], scope_label: scopeLabel(a) })),
      last_move_id: move.rows[0]?.id || null
    });
  } catch (err) {
    next(err);
  }
});

const profileBody = z.object({
  phone: z.string().trim().max(40).regex(/^[0-9+()\-\s]*$/, 'Use digits, spaces, + ( ) and - only').nullable()
}).strict();

router.put('/profile', async (req, res, next) => {
  try {
    const p = profileBody.safeParse(req.body);
    if (!p.success) return res.status(400).json({ error: p.error.issues[0]?.message || 'Check the phone number' });
    await pool.query('UPDATE users SET phone = $2, updated_at = now() WHERE id = $1', [req.user.id, p.data.phone || null]);
    res.json({ message: 'Profile saved.' });
  } catch (err) {
    next(err);
  }
});

// LGA CQI Supervisor: everyone with a role in their LGA. Facility roles: everyone at their facility.
router.get('/team', async (req, res, next) => {
  try {
    const mine = (await pool.query(ROLES_SQL, [req.user.id])).rows;
    const lgaIds = mine.filter((a) => a.role_code === 'lga_supervisor').map((a) => a.lga_id);
    const facilityIds = mine.filter((a) => ['facility_focal', 'facility_team_member'].includes(a.role_code)).map((a) => a.facility_id);
    if (!lgaIds.length && !facilityIds.length) return res.status(403).json({ error: 'The team list is for LGA and facility roles.' });
    const r = await pool.query(
      `SELECT DISTINCT ON (u.id, a.id) u.id, u.full_name, u.email, r.code AS role_code, a.scope_type,
         st.name AS state_name, COALESCE(al.name, afl.name) AS lga_name, af.name AS facility_name, u.created_at
       FROM user_role_assignments a JOIN roles r ON r.id = a.role_id JOIN users u ON u.id = a.user_id ${ASSIGNMENT_JOINS_SQL}
       LEFT JOIN states st ON st.id = ${ASSIGNMENT_STATE_SQL}
       WHERE u.account_status = 'approved'
         AND (COALESCE(a.lga_id, af.lga_id) = ANY($1::uuid[]) OR a.facility_id = ANY($2::uuid[]))
       ORDER BY u.id, a.id`,
      [lgaIds, facilityIds]
    );
    // One row per person, listing every role they hold here.
    const people = new Map();
    for (const row of r.rows) {
      const person = people.get(row.id) || { id: row.id, full_name: row.full_name, email: lgaIds.length ? row.email : null, roles: [] };
      const role = { role_label: ROLE_LABELS[row.role_code], scope_label: scopeLabel(row) };
      if (!person.roles.some((x) => x.role_label === role.role_label && x.scope_label === role.scope_label)) person.roles.push(role);
      people.set(row.id, person);
    }
    const team = [...people.values()].sort((a, b) => a.full_name.localeCompare(b.full_name));
    // Name the place when the viewer works in more than one, so two identical role names are told apart.
    const multiPlace = new Set([...lgaIds, ...facilityIds]).size > 1;
    res.json({ team, scope: lgaIds.length ? 'lga' : 'facility', multi_place: multiPlace });
  } catch (err) {
    next(err);
  }
});

export default router;
