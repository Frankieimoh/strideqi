import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../../config/db.js';
import { requireAuth } from '../../middleware/auth.js';
import { ASSIGNMENT_STATE_SQL, audit } from '../shared/admin.js';
import { FIXED_JOB_ROLES, canSetChainRole } from '../shared/permissions.js';
import { MAX_STEPS, NOT_REVIEWERS, chainFor, chainProblems } from './chains.js';

// System setup › Approval chains (mockup 8). Every state has its own chain,
// set by the Super Administrator or by the state's own chain setters (031);
// there is no default (migration 030). The Super Administrator sees each
// state with its chain and sets or changes it, starting from a copy of another
// state's chain if they like (the screen does the copy). Saving makes a new
// chain row and switches the old one off, so plans already under review keep
// the chain they started with. Mounted at /api/approval-chains.

const router = Router();
router.use(requireAuth);

// Who sets which state's chain: the Super Administrator every state; holders,
// at state level, of a role that sets chains (the State CQI Coordinator unless
// changed on the Roles screen) their own state (migration 031).
export async function chainSetter(client, userId) {
  const rows = (await client.query(
    `SELECT r.code, a.scope_type, a.state_id FROM user_role_assignments a JOIN roles r ON r.id = a.role_id
     WHERE a.user_id = $1`, [userId]
  )).rows;
  return {
    all: rows.some((x) => x.code === 'super_admin' && x.scope_type === 'national'),
    states: new Set(rows.filter((x) => x.scope_type === 'state' && x.state_id && canSetChainRole(x.code)).map((x) => x.state_id))
  };
}
const setsChains = (who) => who.all || who.states.size > 0;
const uuid = z.string().uuid();

const stepBody = z.object({
  role_code: z.string().min(1).max(60),
  level_code: z.string().min(1).max(30),
  name: z.string().trim().min(3, 'Give each step a name of at least 3 characters.').max(80),
  due_days: z.coerce.number().int().min(1).max(30)
});
const chainBody = z.object({ steps: z.array(stepBody).min(1).max(MAX_STEPS) }).strict();

async function stepsOf(client, workflowId) {
  return (await client.query(
    `SELECT s.step_order, r.code AS role_code, r.name AS role_name, s.name, s.due_days, lv.code AS level_code, lv.name AS level_name
     FROM approval_workflow_steps s JOIN roles r ON r.id = s.reviewer_role_id JOIN org_unit_levels lv ON lv.id = s.level_id
     WHERE s.workflow_id = $1 ORDER BY s.step_order`, [workflowId]
  )).rows;
}

// Which roles can be a step, and at which levels: every active role that
// sees plans (all in its area, or those at its step), at its levels. A step at
// facility level is skipped where nobody at the facility holds the role. The
// Focal Person and Team Member (who write the plan) and the Super
// Administrator are never a step.
// Putting a role in a step is what makes it a reviewer.
export async function reviewerRoles(client) {
  const roles = (await client.query(
    'SELECT code, name, is_builtin, levels, plan_access, is_active FROM roles ORDER BY name'
  )).rows;
  return roles
    .filter((r) => r.is_active && !NOT_REVIEWERS.has(r.code) && (FIXED_JOB_ROLES.has(r.code) || r.plan_access !== 'none'))
    .map((r) => ({ code: r.code, name: r.name, levels: r.levels || [] }))
    .filter((r) => r.levels.length > 0);
}

// GET /mine: the review steps of the signed-in person's own state, for the
// plan guide. Anyone signed in may read it. Someone who works in no state or
// in several gets only the number of states, and the guide stays general.
router.get('/mine', async (req, res, next) => {
  try {
    const states = (await pool.query(
      `SELECT DISTINCT st.id, st.name FROM user_role_assignments a
       JOIN states st ON st.id = ${ASSIGNMENT_STATE_SQL}
       WHERE a.user_id = $1`, [req.user.id])).rows;
    if (states.length !== 1) return res.json({ states: states.length, state: null, steps: null });
    const chain = await chainFor(pool, states[0].id);
    res.json({
      states: 1,
      state: states[0],
      steps: chain ? chain.steps.map((s) => ({ step_order: s.step_order, name: s.name, role_name: s.role_name, level_code: s.level_code, level_name: s.level_name, due_days: s.due_days })) : null
    });
  } catch (err) { next(err); }
});

router.get('/', async (req, res, next) => {
  try {
    const who = await chainSetter(pool, req.user.id);
    if (!setsChains(who)) return res.status(403).json({ error: 'Only the Super Administrator and the people who set a state’s approval chain can open this.' });
    const chains = (await pool.query(
      `SELECT w.id, w.name, w.state_id, w.updated_at, u.full_name AS updated_by_name
       FROM approval_workflows w LEFT JOIN users u ON u.id = w.updated_by
       WHERE w.is_active AND w.program_id IS NULL AND w.state_id IS NOT NULL`
    )).rows;
    for (const ch of chains) ch.steps = await stepsOf(pool, ch.id);
    const states = (await pool.query('SELECT id, name, is_active FROM states ORDER BY name')).rows;
    const levels = (await pool.query('SELECT code, name, depth FROM org_unit_levels ORDER BY depth')).rows;
    // Plans under review now, by state, so the screen can say what a change does not touch.
    const underReview = Object.fromEntries((await pool.query(
      `SELECT l.state_id, count(DISTINCT p.id)::int AS n
       FROM plan_approval_instances i JOIN cqi_plan_versions v ON v.id = i.plan_version_id
       JOIN cqi_plans p ON p.id = v.plan_id JOIN facilities f ON f.id = p.facility_id JOIN lgas l ON l.id = f.lga_id
       WHERE i.status = 'pending' GROUP BY l.state_id`
    )).rows.map((r) => [r.state_id, r.n]));
    res.json({
      all_states: who.all,
      states: states.filter((s) => who.all || who.states.has(s.id)).map((s) => ({ ...s, chain: chains.find((c) => c.state_id === s.id) || null, under_review: underReview[s.id] || 0 })),
      roles: await reviewerRoles(pool),
      levels,
      max_steps: MAX_STEPS
    });
  } catch (err) { next(err); }
});

// PUT /:stateId with { steps }.
router.put('/:stateId', async (req, res, next) => {
  if (!uuid.safeParse(req.params.stateId).success) return res.status(400).json({ error: 'Invalid state' });
  const p = chainBody.safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: p.error.issues[0]?.message || 'Check the steps' });
  const steps = p.data.steps;
  const client = await pool.connect();
  try {
    const who = await chainSetter(client, req.user.id);
    if (!who.all && !who.states.has(req.params.stateId)) {
      return res.status(403).json({ error: 'You can set the approval chain of your own state only.' });
    }
    await client.query('BEGIN');
    const roles = await reviewerRoles(client);
    const problems = chainProblems(steps, (code) => roles.find((r) => r.code === code)?.levels || []);
    if (problems.length) { await client.query('ROLLBACK'); return res.status(400).json({ error: problems[0], problems }); }
    const st = (await client.query('SELECT name FROM states WHERE id = $1', [req.params.stateId])).rows[0];
    if (!st) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'State not found' }); }
    const stateId = req.params.stateId;
    await client.query(
      `UPDATE approval_workflows SET is_active = false, updated_at = now(), updated_by = $2
       WHERE is_active AND program_id IS NULL AND state_id = $1`, [stateId, req.user.id]);
    const w = (await client.query(
      `INSERT INTO approval_workflows (name, state_id, program_id, is_active, updated_by)
       VALUES ($1, $2, NULL, true, $3) RETURNING id`,
      [`${st.name} approval chain`, stateId, req.user.id]
    )).rows[0];
    for (const [i, s] of steps.entries()) {
      await client.query(
        `INSERT INTO approval_workflow_steps (workflow_id, step_order, reviewer_role_id, due_days, level_id, name)
         VALUES ($1, $2, (SELECT id FROM roles WHERE code = $3), $4, (SELECT id FROM org_unit_levels WHERE code = $5), $6)`,
        [w.id, i + 1, s.role_code, s.due_days, s.level_code, s.name]
      );
    }
    await audit(client, req.user.id, 'approval_chain.saved', 'approval_workflow', w.id,
      { state: st.name, steps: steps.map((s) => `${s.role_code}@${s.level_code}`) });
    await client.query('COMMIT');
    res.json({ message: `The ${st.name} chain is saved. Plans submitted from now on follow it; plans already under review keep their chain.` });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally {
    client.release();
  }
});

export default router;
