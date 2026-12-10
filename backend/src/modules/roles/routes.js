import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../../config/db.js';
import { requireAuth, requireSuperAdmin } from '../../middleware/auth.js';
import { audit } from '../shared/admin.js';
import { ROLE_SCOPES } from '../shared/permissions.js';
import { loadRoleCatalog } from '../shared/roleCatalog.js';

// System setup › Roles (design Part 2, mockup 2). Mounted at /api/roles.
// GET / is for every signed-in user (role names for the screens). The rest is
// for the Super Administrator: rename and describe any role, and add, change,
// switch off or delete roles of their own. What a built-in role can do is
// fixed in the code; the screen shows it but cannot change it.

const router = Router();
router.use(requireAuth);

const LEVELS = ['national', 'state', 'lga', 'facility'];

// What each built-in role does, in plain words, for the Roles screen.
export const BUILTIN_RULES = {
  super_admin: 'Everything, in every state. Sets up the system, adds users and decides any review step nobody holds.',
  national_admin: 'Sees every plan, report and result in the country.',
  state_admin: 'Sees the plans, reports and results of their state.',
  state_coordinator: 'Manages users and facilities in their state, reviews plans in the approval chain and reopens completed plans.',
  gon_administrator: 'Gives final approval for their state. Sees a plan once it reaches their step.',
  me_officer: 'Sees plans in their area and verifies the results facilities record.',
  lga_supervisor: 'Reviews plans from the facilities in their LGA and follows their progress.',
  facility_focal: 'Writes the facility’s CQI plans, submits them for review and validates progress.',
  facility_team_member: 'Works on the facility’s plans and reports progress on activities.'
};

router.get('/', async (_req, res, next) => {
  try {
    const rows = (await pool.query(
      'SELECT code, name, is_builtin, levels, is_active FROM roles ORDER BY is_builtin DESC, name'
    )).rows;
    res.json({
      roles: rows.map((r) => ({
        code: r.code,
        name: r.name,
        is_builtin: r.is_builtin,
        is_active: r.is_active,
        levels: r.is_builtin ? ROLE_SCOPES[r.code] || [] : r.levels
      }))
    });
  } catch (err) { next(err); }
});

router.get('/manage', requireSuperAdmin, async (_req, res, next) => {
  try {
    const rows = (await pool.query(
      `SELECT r.code, r.name, r.description, r.is_builtin, r.levels, r.can_view_plans, r.can_review, r.is_active,
              r.updated_at, u.full_name AS updated_by_name,
              (SELECT count(DISTINCT a.user_id)::int FROM user_role_assignments a WHERE a.role_id = r.id) AS people,
              (SELECT count(*)::int FROM approval_workflow_steps s JOIN approval_workflows w ON w.id = s.workflow_id
                WHERE s.reviewer_role_id = r.id AND w.is_active) AS chain_steps
       FROM roles r LEFT JOIN users u ON u.id = r.updated_by
       ORDER BY r.is_builtin DESC, r.name`
    )).rows;
    res.json({
      levels: LEVELS,
      roles: rows.map((r) => ({
        ...r,
        levels: r.is_builtin ? ROLE_SCOPES[r.code] || [] : r.levels,
        fixed_rules: r.is_builtin ? BUILTIN_RULES[r.code] || null : null
      }))
    });
  } catch (err) { next(err); }
});

const name = z.string().trim().min(3, 'Give the role a name of at least 3 characters.').max(120);
const description = z.string().trim().max(500).optional().default('');
const customBody = z.object({
  name,
  description,
  levels: z.array(z.enum(LEVELS)).min(1, 'Choose at least one level.').max(4),
  can_view_plans: z.boolean(),
  can_review: z.boolean()
}).strict();
const builtinBody = z.object({ name, description }).strict();
const changeBody = customBody.extend({ is_active: z.boolean() }).partial().strict();

/** A code made from the name, e.g. "Clinical Mentor" -> clinical_mentor. */
export function codeFromName(text, taken) {
  const base = (text.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 50)) || 'role';
  let code = base;
  for (let n = 2; taken.has(code) || code in ROLE_SCOPES; n += 1) code = `${base}_${n}`;
  return code;
}

/** Problems with an added role's rules, in plain words. */
export function customRoleProblems({ levels, can_view_plans, can_review }) {
  const problems = [];
  if (levels && new Set(levels).size !== levels.length) problems.push('Choose each level once.');
  if (can_review && can_view_plans === false) problems.push('A role that reviews plans must also see the plans in its area.');
  if (can_review && levels && levels.every((l) => l === 'facility')) {
    problems.push('Plans are reviewed above the facility, so a reviewing role needs a level above facility.');
  }
  return problems;
}

const nameTaken = async (client, text, exceptCode = null) =>
  (await client.query('SELECT 1 FROM roles WHERE lower(name) = lower($1) AND code IS DISTINCT FROM $2', [text, exceptCode])).rowCount > 0;

router.post('/', requireSuperAdmin, async (req, res, next) => {
  const p = customBody.safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: p.error.issues[0]?.message || 'Check the role details' });
  const d = p.data;
  const problems = customRoleProblems(d);
  if (problems.length) return res.status(400).json({ error: problems[0], problems });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    if (await nameTaken(client, d.name)) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: `There is already a role called ${d.name}.` });
    }
    const taken = new Set((await client.query('SELECT code FROM roles')).rows.map((r) => r.code));
    const code = codeFromName(d.name, taken);
    await client.query(
      `INSERT INTO roles (code, name, description, is_builtin, levels, can_view_plans, can_review, is_active, updated_by)
       VALUES ($1, $2, $3, false, $4, $5, $6, true, $7)`,
      [code, d.name, d.description || null, d.levels, d.can_view_plans, d.can_review, req.user.id]
    );
    await audit(client, req.user.id, 'role.created', 'role', null,
      { code, name: d.name, levels: d.levels, can_view_plans: d.can_view_plans, can_review: d.can_review });
    await client.query('COMMIT');
    await loadRoleCatalog(pool);
    res.status(201).json({ code, message: `${d.name} is added. You can now give it to people on the Users screen.` });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally {
    client.release();
  }
});

router.patch('/:code', requireSuperAdmin, async (req, res, next) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const role = (await client.query('SELECT * FROM roles WHERE code = $1 FOR UPDATE', [req.params.code])).rows[0];
    if (!role) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Role not found' }); }
    const p = (role.is_builtin ? builtinBody.partial() : changeBody).safeParse(req.body);
    if (!p.success) {
      await client.query('ROLLBACK');
      const extra = role.is_builtin && p.error.issues.some((i) => i.code === 'unrecognized_keys');
      return res.status(400).json({
        error: extra ? 'What a built-in role can do is fixed. You can change its name and description.' : p.error.issues[0]?.message || 'Check the role details'
      });
    }
    const d = p.data;
    const next_ = { ...role, ...d };
    if (!role.is_builtin) {
      const problems = customRoleProblems(next_);
      if (problems.length) { await client.query('ROLLBACK'); return res.status(400).json({ error: problems[0], problems }); }
    }
    if (d.name && await nameTaken(client, d.name, role.code)) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: `There is already a role called ${d.name}.` });
    }
    if (!role.is_builtin) {
      // People keep the role at their level, so a level in use cannot be taken away.
      const dropped = role.levels.filter((l) => !(next_.levels || []).includes(l));
      if (dropped.length) {
        const used = (await client.query(
          'SELECT DISTINCT scope_type FROM user_role_assignments WHERE role_id = $1 AND scope_type = ANY($2)', [role.id, dropped]
        )).rows.map((r) => r.scope_type);
        if (used.length) {
          await client.query('ROLLBACK');
          return res.status(409).json({ error: `People hold this role at ${used.join(', ')} level. Change their roles first.` });
        }
      }
      const leavingChains = (d.can_review === false && role.can_review) || (d.is_active === false && role.is_active) ||
        (dropped.length > 0);
      if (leavingChains) {
        const steps = (await client.query(
          `SELECT DISTINCT w.name, lv.code AS level_code FROM approval_workflow_steps s
           JOIN approval_workflows w ON w.id = s.workflow_id JOIN org_unit_levels lv ON lv.id = s.level_id
           WHERE s.reviewer_role_id = $1 AND w.is_active`, [role.id]
        )).rows.filter((s) => d.can_review === false || d.is_active === false || dropped.includes(s.level_code));
        if (steps.length) {
          await client.query('ROLLBACK');
          return res.status(409).json({ error: `This role is a step in ${steps.map((s) => s.name).join(', ')}. Change the approval chain first.` });
        }
      }
      if (d.is_active === false && role.is_active) {
        const people = (await client.query('SELECT count(*)::int AS n FROM user_role_assignments WHERE role_id = $1', [role.id])).rows[0].n;
        if (people) {
          await client.query('ROLLBACK');
          return res.status(409).json({ error: `${people} ${people === 1 ? 'person holds' : 'people hold'} this role. Give them another role before switching it off.` });
        }
      }
    }
    await client.query(
      `UPDATE roles SET name = $2, description = $3, levels = $4, can_view_plans = $5, can_review = $6, is_active = $7,
         updated_at = now(), updated_by = $8 WHERE id = $1`,
      [role.id, next_.name, d.description !== undefined ? (d.description || null) : role.description,
        next_.levels, next_.can_view_plans, next_.can_review, next_.is_active, req.user.id]
    );
    await audit(client, req.user.id, 'role.changed', 'role', null, { code: role.code, changes: d });
    await client.query('COMMIT');
    await loadRoleCatalog(pool);
    res.json({ message: `${next_.name} is saved.` });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally {
    client.release();
  }
});

// An added role that nobody has ever held and no chain has used can be deleted.
router.delete('/:code', requireSuperAdmin, async (req, res, next) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const role = (await client.query('SELECT id, name, is_builtin FROM roles WHERE code = $1 FOR UPDATE', [req.params.code])).rows[0];
    if (!role) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Role not found' }); }
    if (role.is_builtin) { await client.query('ROLLBACK'); return res.status(409).json({ error: 'Built-in roles cannot be deleted.' }); }
    await client.query('SAVEPOINT del');
    try {
      await client.query('DELETE FROM roles WHERE id = $1', [role.id]);
    } catch (err) {
      if (err.code !== '23503') throw err;
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'This role has been used, so it is kept for the records. Switch it off instead.' });
    }
    await audit(client, req.user.id, 'role.deleted', 'role', null, { code: req.params.code, name: role.name });
    await client.query('COMMIT');
    await loadRoleCatalog(pool);
    res.json({ message: `${role.name} is deleted.` });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally {
    client.release();
  }
});

export default router;
