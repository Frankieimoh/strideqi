import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../../config/db.js';
import { requireAuth, requireSuperAdmin } from '../../middleware/auth.js';
import { audit } from '../shared/admin.js';
import { FIXED_JOB_ROLES, ROLE_SCOPES } from '../shared/permissions.js';
import { loadRoleCatalog } from '../shared/roleCatalog.js';
import { chainSetter } from '../approvals/chainRoutes.js';

// System setup › Roles (mockup 9, agreed 10 December 2026). Mounted at
// /api/roles. GET / is for every signed-in user (role names and levels for
// the screens). The rest is for the Super Administrator.
//
// A role says where its holders work (levels) and what they can do: which
// plans they see (plan_access), whether they edit facilities and whether they
// give roles in their state. Whether a role reviews plans is not set here: a
// role reviews because it is a step in a state's approval chain. Four roles
// keep a fixed job (FIXED_JOB_ROLES): only their name and description change.

const router = Router();
router.use(requireAuth);

const LEVELS = ['national', 'state', 'lga', 'facility'];
const PLAN_ACCESS = ['area', 'at_step', 'none'];

// What the built-in roles always do, whatever the Roles screen says, in plain words.
export const BUILTIN_RULES = {
  super_admin: 'Everything, in every state. Sets up the system, adds users and decides any review step nobody holds.',
  national_admin: null,
  state_admin: null,
  state_coordinator: 'Also, always: reopens completed plans in their state, is told about new users and requests there, and receives recommendations sent to the state, and those sent to an LGA there that has no CQI Supervisor.',
  gon_administrator: 'Also, always: has the GON dashboard for their state.',
  me_officer: 'Sees plans in their area and verifies the results facilities record.',
  lga_supervisor: 'Also, always: receives recommendations sent to the LGA.',
  facility_focal: 'Writes the facility’s CQI plans, submits them for review and validates progress.',
  facility_team_member: 'Works on the facility’s plans and reports progress on activities.'
};

router.get('/', async (_req, res, next) => {
  try {
    const rows = (await pool.query(
      'SELECT code, name, is_builtin, levels, is_active, can_edit_facilities, can_assign_roles, can_set_chain, can_verify_results FROM roles ORDER BY is_builtin DESC, name'
    )).rows;
    res.json({
      roles: rows.map((r) => ({
        code: r.code,
        name: r.name,
        is_builtin: r.is_builtin,
        is_active: r.is_active,
        fixed: FIXED_JOB_ROLES.has(r.code),
        levels: FIXED_JOB_ROLES.has(r.code) ? ROLE_SCOPES[r.code] || [] : r.levels,
        can_edit_facilities: !FIXED_JOB_ROLES.has(r.code) && r.can_edit_facilities,
        can_assign_roles: !FIXED_JOB_ROLES.has(r.code) && r.can_assign_roles,
        can_set_chain: !FIXED_JOB_ROLES.has(r.code) && r.can_set_chain,
        can_verify_results: r.code === 'me_officer' || (!FIXED_JOB_ROLES.has(r.code) && r.can_verify_results)
      }))
    });
  } catch (err) { next(err); }
});

// The Super Administrator manages roles. People who set a state's approval
// chain see the same list read only, so they know what each role does.
router.get('/manage', async (req, res, next) => {
  try {
    const who = await chainSetter(pool, req.user.id);
    if (!who.all && who.states.size === 0) return res.status(403).json({ error: 'Insufficient permissions' });
    const rows = (await pool.query(
      `SELECT r.code, r.name, r.description, r.is_builtin, r.levels, r.plan_access, r.can_edit_facilities,
              r.can_assign_roles, r.can_set_chain, r.can_verify_results, r.is_active, r.updated_at, u.full_name AS updated_by_name,
              (SELECT count(DISTINCT a.user_id)::int FROM user_role_assignments a WHERE a.role_id = r.id) AS people
       FROM roles r LEFT JOIN users u ON u.id = r.updated_by
       ORDER BY r.is_builtin DESC, r.name`
    )).rows;
    const steps = (await pool.query(
      `SELECT r.code, s.step_order, s.name, st.name AS state_name, lv.code AS level_code
       FROM approval_workflow_steps s JOIN approval_workflows w ON w.id = s.workflow_id
       JOIN roles r ON r.id = s.reviewer_role_id JOIN states st ON st.id = w.state_id
       JOIN org_unit_levels lv ON lv.id = s.level_id
       WHERE w.is_active AND w.program_id IS NULL
       ORDER BY st.name, s.step_order`
    )).rows;
    res.json({
      levels: LEVELS,
      can_manage: who.all,
      roles: rows.map((r) => {
        const fixed = FIXED_JOB_ROLES.has(r.code);
        return {
          ...r,
          fixed,
          levels: fixed ? ROLE_SCOPES[r.code] || [] : r.levels,
          plan_access: fixed ? null : r.plan_access,
          always: r.is_builtin ? BUILTIN_RULES[r.code] || null : null,
          chain_steps: steps.filter((s) => s.code === r.code).map(({ code, ...s }) => s)
        };
      })
    });
  } catch (err) { next(err); }
});

const name = z.string().trim().min(3, 'Give the role a name of at least 3 characters.').max(120);
const description = z.string().trim().max(500).optional().default('');
const rulesShape = {
  levels: z.array(z.enum(LEVELS)).min(1, 'Choose at least one level.').max(4),
  plan_access: z.enum(PLAN_ACCESS),
  can_edit_facilities: z.boolean(),
  can_assign_roles: z.boolean(),
  can_set_chain: z.boolean().optional().default(false),
  can_verify_results: z.boolean().optional().default(false)
};
const newBody = z.object({ name, description, ...rulesShape }).strict();
const fixedBody = z.object({ name, description }).partial().strict();
const shapedBody = z.object({ name, description, ...rulesShape }).partial().strict();
const addedBody = shapedBody.extend({ is_active: z.boolean() }).partial().strict();

/** A code made from the name, e.g. "Clinical Mentor" -> clinical_mentor. */
export function codeFromName(text, taken) {
  const base = (text.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 50)) || 'role';
  let code = base;
  for (let n = 2; taken.has(code) || code in ROLE_SCOPES; n += 1) code = `${base}_${n}`;
  return code;
}

/** Problems with a role's rules, in plain words. */
export function roleRuleProblems({ levels, can_edit_facilities, can_assign_roles, can_set_chain, can_verify_results }) {
  const problems = [];
  if (levels && new Set(levels).size !== levels.length) problems.push('Choose each level once.');
  if ((can_edit_facilities || can_assign_roles || can_set_chain) && levels && !levels.includes('state')) {
    problems.push('Editing facilities, giving roles and setting the approval chain are done by state-level holders, so this role needs the State level.');
  }
  if (can_verify_results && levels && !levels.some((l) => l !== 'facility')) {
    problems.push('Results are verified above the facility, so a role that verifies results needs the National, State or LGA level.');
  }
  return problems;
}

const nameTaken = async (client, text, exceptCode = null) =>
  (await client.query('SELECT 1 FROM roles WHERE lower(name) = lower($1) AND code IS DISTINCT FROM $2', [text, exceptCode])).rowCount > 0;

router.post('/', requireSuperAdmin, async (req, res, next) => {
  const p = newBody.safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: p.error.issues[0]?.message || 'Check the role details' });
  const d = p.data;
  const problems = roleRuleProblems(d);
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
      `INSERT INTO roles (code, name, description, is_builtin, levels, plan_access, can_edit_facilities, can_assign_roles,
                          can_set_chain, can_verify_results, can_view_plans, can_review, is_active, updated_by)
       VALUES ($1, $2, $3, false, $4, $5, $6, $7, $8, $9, $10, false, true, $11)`,
      [code, d.name, d.description || null, d.levels, d.plan_access, d.can_edit_facilities, d.can_assign_roles,
        d.can_set_chain, d.can_verify_results, d.plan_access !== 'none', req.user.id]
    );
    await audit(client, req.user.id, 'role.created', 'role', null,
      { code, name: d.name, levels: d.levels, plan_access: d.plan_access,
        can_edit_facilities: d.can_edit_facilities, can_assign_roles: d.can_assign_roles, can_set_chain: d.can_set_chain,
        can_verify_results: d.can_verify_results });
    await client.query('COMMIT');
    await loadRoleCatalog(pool);
    res.status(201).json({ code, message: `${d.name} is added. You can now give it to people on the Users screen, or make it a step in a state's approval chain.` });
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
    const fixed = FIXED_JOB_ROLES.has(role.code);
    const p = (fixed ? fixedBody : role.is_builtin ? shapedBody : addedBody).safeParse(req.body);
    if (!p.success) {
      await client.query('ROLLBACK');
      const extra = p.error.issues.some((i) => i.code === 'unrecognized_keys');
      return res.status(400).json({
        error: extra && fixed ? 'This role has a fixed job. You can change its name and description.'
          : extra ? 'Built-in roles cannot be switched off.'
          : p.error.issues[0]?.message || 'Check the role details'
      });
    }
    const d = p.data;
    const next_ = { ...role, ...d };
    if (!fixed) {
      const problems = roleRuleProblems(next_);
      if (problems.length) { await client.query('ROLLBACK'); return res.status(400).json({ error: problems[0], problems }); }
    }
    if (d.name && await nameTaken(client, d.name, role.code)) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: `There is already a role called ${d.name}.` });
    }
    if (!fixed) {
      // People keep the role at their level, so a level in use cannot be taken away.
      const dropped = (role.levels || []).filter((l) => !(next_.levels || []).includes(l));
      if (dropped.length) {
        const used = (await client.query(
          'SELECT DISTINCT scope_type FROM user_role_assignments WHERE role_id = $1 AND scope_type = ANY($2)', [role.id, dropped]
        )).rows.map((r) => r.scope_type);
        if (used.length) {
          await client.query('ROLLBACK');
          return res.status(409).json({ error: `People hold this role at ${used.join(', ')} level. Change their roles first.` });
        }
      }
      // A role that is a step must stay able to do it.
      const leavesSteps = d.plan_access === 'none' || (d.is_active === false && role.is_active) || dropped.length > 0;
      if (leavesSteps) {
        const steps = (await client.query(
          `SELECT DISTINCT st.name AS state_name, lv.code AS level_code FROM approval_workflow_steps s
           JOIN approval_workflows w ON w.id = s.workflow_id JOIN org_unit_levels lv ON lv.id = s.level_id
           JOIN states st ON st.id = w.state_id
           WHERE s.reviewer_role_id = $1 AND w.is_active`, [role.id]
        )).rows.filter((s) => d.plan_access === 'none' || d.is_active === false || dropped.includes(s.level_code));
        if (steps.length) {
          await client.query('ROLLBACK');
          const where = [...new Set(steps.map((s) => s.state_name))].join(', ');
          return res.status(409).json({ error: `This role is a review step in the approval chain of ${where}. Change the chain first.` });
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
      `UPDATE roles SET name = $2, description = $3, levels = $4, plan_access = $5, can_edit_facilities = $6,
         can_assign_roles = $7, can_view_plans = $8, is_active = $9, can_set_chain = $10, can_verify_results = $12, updated_at = now(), updated_by = $11 WHERE id = $1`,
      [role.id, next_.name, d.description !== undefined ? (d.description || null) : role.description,
        next_.levels, next_.plan_access, next_.can_edit_facilities, next_.can_assign_roles,
        next_.plan_access !== 'none', next_.is_active, next_.can_set_chain, req.user.id, next_.can_verify_results]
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
