import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../../config/db.js';
import { requireAuth } from '../../middleware/auth.js';
import { asyncRoute, canViewPlan, rolesFor } from '../shared/scope.js';
import { STEPS, stepProblems } from './pdsaRules.js';

// PDSA cycles (requirements section 10.3). A change idea (activity) on an
// approved plan can be tested in cycles: Plan, Do, Study, Act. The Facility
// Focal Person and the activity's responsible person write the cycles;
// everyone who can see the plan reads them. PDSA never changes the
// activity's status or progress by itself.

const router = Router();
router.use(requireAuth);

const uuid = z.string().uuid();
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const text = (max) => z.string().trim().max(max).nullable().optional();

const cycleFields = z.object({
  plan_text: text(2000),
  prediction: text(500),
  measure: text(500),
  started_on: day.nullable().optional(),
  ended_on: day.nullable().optional(),
  do_text: text(2000),
  result_numerator: z.number().int().min(0).max(1000000).nullable().optional(),
  result_denominator: z.number().int().min(1).max(1000000).nullable().optional(),
  expectation: z.enum(['better', 'as', 'worse']).nullable().optional(),
  study_text: text(2000),
  decision: z.enum(['adopt', 'adapt', 'abandon']).nullable().optional(),
  act_text: text(2000),
  move: z.enum(['next', 'back']).optional()
});

async function loadAction(actionId, client = pool) {
  const r = await client.query(
    `SELECT a.id, a.plan_id, a.assigned_to, a.title, a.status,
            p.facility_id, p.approval_status, p.implementation_status, p.is_example
     FROM action_plans a
     JOIN cqi_plans p ON p.id = a.plan_id
     WHERE a.id = $1`,
    [actionId]
  );
  return r.rows[0] || null;
}

/** The Facility Focal Person of the plan's facility, or the activity's responsible person. */
async function canWrite(userId, action) {
  if (action.is_example || action.approval_status !== 'approved') return false;
  if (['completed', 'closed'].includes(action.implementation_status)) return false;
  if (action.assigned_to && String(action.assigned_to) === String(userId)) return true;
  const roles = await rolesFor(userId);
  return roles.some((r) => r.code === 'facility_focal' && r.scope_type === 'facility' && String(r.facility_id) === String(action.facility_id));
}

function refusal(action) {
  if (action.is_example) return 'This is the training example plan. It cannot be changed.';
  if (action.approval_status !== 'approved') return 'PDSA tests start once the plan is approved.';
  if (['completed', 'closed'].includes(action.implementation_status)) return 'This plan is completed. PDSA cycles can no longer be changed.';
  return 'Only the Facility Focal Person and the activity\'s responsible person can record PDSA cycles.';
}

const CYCLE_SELECT = `
  SELECT c.id, c.plan_id, c.action_plan_id, c.cycle_no, c.status,
         c.plan_text, c.prediction, c.measure,
         to_char(c.started_on, 'YYYY-MM-DD') AS started_on,
         to_char(c.ended_on, 'YYYY-MM-DD') AS ended_on,
         c.do_text, c.result_numerator, c.result_denominator, c.expectation, c.study_text,
         c.decision, c.act_text, c.created_at, c.updated_at, c.completed_at,
         cu.full_name AS created_by_name, uu.full_name AS updated_by_name
  FROM pdsa_cycles c
  LEFT JOIN users cu ON cu.id = c.created_by
  LEFT JOIN users uu ON uu.id = c.updated_by`;

// All cycles on a plan, for the Action Plans and Progress tabs.
router.get('/plans/:id/pdsa', asyncRoute(async (req, res) => {
  if (!uuid.safeParse(req.params.id).success) return res.sendStatus(400);
  const plan = (await pool.query('SELECT * FROM cqi_plans WHERE id = $1', [req.params.id])).rows[0];
  if (!plan) return res.sendStatus(404);
  if (!await canViewPlan(req.user.id, plan)) return res.sendStatus(403);

  const cycles = await pool.query(
    `${CYCLE_SELECT}
     WHERE c.plan_id = $1 AND c.action_plan_id IS NOT NULL
     ORDER BY c.action_plan_id, c.cycle_no`,
    [plan.id]
  );

  // Which activities this user may write cycles on.
  const actions = await pool.query('SELECT id, assigned_to FROM action_plans WHERE plan_id = $1', [plan.id]);
  const writable = [];
  for (const a of actions.rows) {
    if (await canWrite(req.user.id, { ...a, facility_id: plan.facility_id, approval_status: plan.approval_status, implementation_status: plan.implementation_status, is_example: plan.is_example })) {
      writable.push(a.id);
    }
  }

  return res.json({ cycles: cycles.rows, writable_action_ids: writable });
}));

// Start a new cycle on an activity. The previous cycle must be finished.
router.post('/actions/:id/pdsa', asyncRoute(async (req, res) => {
  if (!uuid.safeParse(req.params.id).success) return res.sendStatus(400);
  const p = cycleFields.safeParse(req.body || {});
  if (!p.success) return res.status(400).json(p.error.flatten());

  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const action = await loadAction(req.params.id, c);
    if (!action) {
      await c.query('ROLLBACK');
      return res.sendStatus(404);
    }
    if (!await canWrite(req.user.id, action)) {
      await c.query('ROLLBACK');
      return res.status(403).json({ error: refusal(action) });
    }
    if (['completed', 'cancelled'].includes(action.status)) {
      await c.query('ROLLBACK');
      return res.status(409).json({ error: `This activity is ${action.status}. Reopen it before testing it again.` });
    }

    await c.query('SELECT id FROM action_plans WHERE id = $1 FOR UPDATE', [action.id]);
    const last = await c.query(
      'SELECT cycle_no, status FROM pdsa_cycles WHERE action_plan_id = $1 ORDER BY cycle_no DESC LIMIT 1',
      [action.id]
    );
    if (last.rowCount && last.rows[0].status !== 'completed') {
      await c.query('ROLLBACK');
      return res.status(409).json({ error: `Finish cycle ${last.rows[0].cycle_no} before starting a new one.` });
    }

    const d = p.data;
    const r = await c.query(
      `INSERT INTO pdsa_cycles (plan_id, action_plan_id, cycle_no, status, plan_text, prediction, measure,
         started_on, ended_on, created_by, updated_by)
       VALUES ($1, $2, $3, 'plan', $4, $5, $6, $7, $8, $9, $9)
       RETURNING id`,
      [
        action.plan_id, action.id, (last.rows[0]?.cycle_no ?? 0) + 1,
        d.plan_text || null, d.prediction || null, d.measure || null,
        d.started_on || null, d.ended_on || null, req.user.id
      ]
    );
    await c.query(
      `INSERT INTO audit_logs (actor_id, event_code, entity_type, entity_id, metadata)
       VALUES ($1, 'cqi.pdsa.started', 'action_plan', $2, $3::jsonb)`,
      [req.user.id, action.id, JSON.stringify({ cycle_no: (last.rows[0]?.cycle_no ?? 0) + 1 })]
    );
    await c.query('COMMIT');
    const cycle = (await pool.query(`${CYCLE_SELECT} WHERE c.id = $1`, [r.rows[0].id])).rows[0];
    return res.status(201).json({ message: `Cycle ${cycle.cycle_no} started.`, cycle });
  } catch (err) {
    await c.query('ROLLBACK');
    throw err;
  } finally {
    c.release();
  }
}));

// Save a cycle's fields, and optionally move it to the next or previous step.
router.put('/pdsa/:id', asyncRoute(async (req, res) => {
  if (!uuid.safeParse(req.params.id).success) return res.sendStatus(400);
  const p = cycleFields.safeParse(req.body || {});
  if (!p.success) return res.status(400).json(p.error.flatten());

  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const existing = (await c.query('SELECT * FROM pdsa_cycles WHERE id = $1 FOR UPDATE', [req.params.id])).rows[0];
    if (!existing || !existing.action_plan_id) {
      await c.query('ROLLBACK');
      return res.sendStatus(404);
    }
    const action = await loadAction(existing.action_plan_id, c);
    if (!await canWrite(req.user.id, action)) {
      await c.query('ROLLBACK');
      return res.status(403).json({ error: refusal(action) });
    }
    if (existing.status === 'completed') {
      await c.query('ROLLBACK');
      return res.status(409).json({ error: 'This cycle is finished. Start a new cycle to test again.' });
    }

    const { move, ...fields } = p.data;
    const toDay = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : v);
    const next = {
      ...existing,
      started_on: toDay(existing.started_on),
      ended_on: toDay(existing.ended_on)
    };
    for (const [key, value] of Object.entries(fields)) {
      if (value !== undefined) next[key] = typeof value === 'string' ? value.trim() || null : value;
    }
    // A count needs both numbers.
    if ((next.result_numerator === null) !== (next.result_denominator === null)) {
      await c.query('ROLLBACK');
      return res.status(400).json({ error: 'Enter both numbers of the count, or neither.', problems: ['Enter both numbers of the count, or neither.'] });
    }
    if (next.result_numerator !== null && next.result_numerator > next.result_denominator) {
      await c.query('ROLLBACK');
      return res.status(400).json({ error: 'The first number cannot be bigger than the second.', problems: ['The first number cannot be bigger than the second.'] });
    }

    let status = existing.status;
    if (move === 'next') {
      const problems = stepProblems(next);
      if (problems.length) {
        await c.query('ROLLBACK');
        return res.status(400).json({ error: problems[0], problems });
      }
      status = STEPS[STEPS.indexOf(status) + 1];
    } else if (move === 'back') {
      if (status === 'plan') {
        await c.query('ROLLBACK');
        return res.status(409).json({ error: 'This cycle is already at Plan.' });
      }
      status = STEPS[STEPS.indexOf(status) - 1];
    }

    await c.query(
      `UPDATE pdsa_cycles SET
         plan_text = $2, prediction = $3, measure = $4, started_on = $5, ended_on = $6,
         do_text = $7, result_numerator = $8, result_denominator = $9, expectation = $10,
         study_text = $11, decision = $12, act_text = $13, status = $14::varchar,
         updated_by = $15, updated_at = now(),
         completed_at = CASE WHEN $14::varchar = 'completed' THEN now() ELSE NULL END
       WHERE id = $1`,
      [
        existing.id, next.plan_text, next.prediction, next.measure, next.started_on, next.ended_on,
        next.do_text, next.result_numerator, next.result_denominator, next.expectation,
        next.study_text, next.decision, next.act_text, status, req.user.id
      ]
    );
    if (status === 'completed') {
      await c.query(
        `INSERT INTO audit_logs (actor_id, event_code, entity_type, entity_id, metadata)
         VALUES ($1, 'cqi.pdsa.completed', 'action_plan', $2, $3::jsonb)`,
        [req.user.id, action.id, JSON.stringify({ cycle_no: existing.cycle_no, decision: next.decision })]
      );
    }
    await c.query('COMMIT');
    const cycle = (await pool.query(`${CYCLE_SELECT} WHERE c.id = $1`, [existing.id])).rows[0];
    return res.json({ message: status === 'completed' ? `Cycle ${cycle.cycle_no} finished.` : 'Saved.', cycle });
  } catch (err) {
    await c.query('ROLLBACK');
    throw err;
  } finally {
    c.release();
  }
}));

// A cycle still at Plan can be removed (for example, started by mistake).
router.delete('/pdsa/:id', asyncRoute(async (req, res) => {
  if (!uuid.safeParse(req.params.id).success) return res.sendStatus(400);
  const existing = (await pool.query('SELECT * FROM pdsa_cycles WHERE id = $1', [req.params.id])).rows[0];
  if (!existing || !existing.action_plan_id) return res.sendStatus(404);
  const action = await loadAction(existing.action_plan_id);
  if (!await canWrite(req.user.id, action)) return res.status(403).json({ error: refusal(action) });
  if (existing.status !== 'plan') {
    return res.status(409).json({ error: 'Only a cycle that has not started (still at Plan) can be deleted.' });
  }
  await pool.query('DELETE FROM pdsa_cycles WHERE id = $1', [existing.id]);
  return res.json({ message: `Cycle ${existing.cycle_no} deleted.` });
}));

export default router;
