import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../../config/db.js';
import { requireAuth, requireSuperAdmin } from '../../middleware/auth.js';
import { audit } from '../shared/admin.js';
import { ROLE_SCOPES } from '../shared/permissions.js';
import { MAX_STEPS, NOT_REVIEWERS, chainProblems } from './chains.js';

// System setup › Approval chains (mockup 3). The Super Administrator sees the
// default chain and each state's chain, and can give a state its own chain or
// send it back to the default. Saving makes a new chain row and switches the
// old one off, so plans already under review keep the chain they started with.
// Mounted at /api/approval-chains.

const router = Router();
router.use(requireAuth, requireSuperAdmin);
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

// Which roles can be a step, and at which levels: built-in roles by the role
// rules, added roles when the Super Administrator allowed them to review.
async function reviewerRoles(client) {
  const roles = (await client.query(
    'SELECT code, name, is_builtin, levels, can_review, is_active FROM roles ORDER BY name'
  )).rows;
  return roles
    .filter((r) => r.is_active && !NOT_REVIEWERS.has(r.code) && (r.is_builtin || r.can_review))
    .map((r) => ({
      code: r.code,
      name: r.name,
      levels: (r.is_builtin ? ROLE_SCOPES[r.code] || [] : r.levels || []).filter((l) => l !== 'facility')
    }))
    .filter((r) => r.levels.length > 0);
}

router.get('/', async (req, res, next) => {
  try {
    const chains = (await pool.query(
      `SELECT w.id, w.name, w.state_id, w.updated_at, u.full_name AS updated_by_name
       FROM approval_workflows w LEFT JOIN users u ON u.id = w.updated_by
       WHERE w.is_active AND w.program_id IS NULL`
    )).rows;
    for (const ch of chains) ch.steps = await stepsOf(pool, ch.id);
    const states = (await pool.query('SELECT id, name, is_active FROM states ORDER BY name')).rows;
    const levels = (await pool.query(`SELECT code, name, depth FROM org_unit_levels WHERE code <> 'facility' ORDER BY depth`)).rows;
    // Plans under review now, by state, so the screen can say what a change does not touch.
    const underReview = Object.fromEntries((await pool.query(
      `SELECT l.state_id, count(DISTINCT p.id)::int AS n
       FROM plan_approval_instances i JOIN cqi_plan_versions v ON v.id = i.plan_version_id
       JOIN cqi_plans p ON p.id = v.plan_id JOIN facilities f ON f.id = p.facility_id JOIN lgas l ON l.id = f.lga_id
       WHERE i.status = 'pending' GROUP BY l.state_id`
    )).rows.map((r) => [r.state_id, r.n]));
    res.json({
      default_chain: chains.find((c) => !c.state_id) || null,
      states: states.map((s) => ({ ...s, chain: chains.find((c) => c.state_id === s.id) || null, under_review: underReview[s.id] || 0 })),
      roles: await reviewerRoles(pool),
      levels,
      max_steps: MAX_STEPS
    });
  } catch (err) { next(err); }
});

// PUT /default or /:stateId with { steps }.
router.put('/:scope', async (req, res, next) => {
  const isDefault = req.params.scope === 'default';
  if (!isDefault && !uuid.safeParse(req.params.scope).success) return res.status(400).json({ error: 'Invalid state' });
  const p = chainBody.safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: p.error.issues[0]?.message || 'Check the steps' });
  const steps = p.data.steps;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const roles = await reviewerRoles(client);
    const problems = chainProblems(steps, (code) => roles.find((r) => r.code === code)?.levels || []);
    if (problems.length) { await client.query('ROLLBACK'); return res.status(400).json({ error: problems[0], problems }); }
    let stateName = null;
    if (!isDefault) {
      const st = (await client.query('SELECT name FROM states WHERE id = $1', [req.params.scope])).rows[0];
      if (!st) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'State not found' }); }
      stateName = st.name;
    }
    const stateId = isDefault ? null : req.params.scope;
    await client.query(
      `UPDATE approval_workflows SET is_active = false, updated_at = now(), updated_by = $2
       WHERE is_active AND program_id IS NULL AND state_id IS NOT DISTINCT FROM $1`, [stateId, req.user.id]);
    const w = (await client.query(
      `INSERT INTO approval_workflows (name, state_id, program_id, is_active, updated_by)
       VALUES ($1, $2, NULL, true, $3) RETURNING id`,
      [isDefault ? 'Default approval chain' : `${stateName} approval chain`, stateId, req.user.id]
    )).rows[0];
    for (const [i, s] of steps.entries()) {
      await client.query(
        `INSERT INTO approval_workflow_steps (workflow_id, step_order, reviewer_role_id, due_days, level_id, name)
         VALUES ($1, $2, (SELECT id FROM roles WHERE code = $3), $4, (SELECT id FROM org_unit_levels WHERE code = $5), $6)`,
        [w.id, i + 1, s.role_code, s.due_days, s.level_code, s.name]
      );
    }
    await audit(client, req.user.id, 'approval_chain.saved', 'approval_workflow', w.id,
      { state: stateName || 'default', steps: steps.map((s) => `${s.role_code}@${s.level_code}`) });
    await client.query('COMMIT');
    res.json({ message: `${isDefault ? 'The default chain' : `The ${stateName} chain`} is saved. Plans submitted from now on follow it; plans already under review keep their chain.` });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally {
    client.release();
  }
});

// A state goes back to the default chain.
router.delete('/:stateId', async (req, res, next) => {
  if (!uuid.safeParse(req.params.stateId).success) return res.status(400).json({ error: 'Invalid state' });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const r = await client.query(
      `UPDATE approval_workflows SET is_active = false, updated_at = now(), updated_by = $2
       WHERE is_active AND program_id IS NULL AND state_id = $1 RETURNING id`, [req.params.stateId, req.user.id]);
    if (!r.rowCount) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'This state already uses the default chain.' }); }
    await audit(client, req.user.id, 'approval_chain.removed', 'approval_workflow', r.rows[0].id, { state_id: req.params.stateId });
    await client.query('COMMIT');
    res.json({ message: 'The state now uses the default chain for new submissions.' });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally {
    client.release();
  }
});

export default router;
