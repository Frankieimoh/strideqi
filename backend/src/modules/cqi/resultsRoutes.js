import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../../config/db.js';
import { requireAuth } from '../../middleware/auth.js';
import { audit, notify } from '../shared/admin.js';
import { asyncRoute, canViewPlan, rolesFor } from '../shared/scope.js';
import {
  ME_COVERS_SQL,
  ME_TO_TELL_SQL,
  isPercentUnit,
  localToday,
  monthRange,
  recordableKinds,
  resultProblems,
  resultValue
} from './resultsRules.js';

// Results against each SMART objective (requirements section 13). The
// Facility Focal Person records the baseline, monthly results and the
// endline as numbers with their source. An M&E Officer whose area covers the
// facility verifies or returns each result. Numbers only, never files.

const router = Router();
router.use(requireAuth);

const uuid = z.string().uuid();
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const amount = z.number().finite().min(0).max(100000000).nullable().optional();

const resultFields = z.object({
  kind: z.enum(['baseline', 'monthly', 'endline']).optional(),
  month: z.string().optional(),
  period_start: day.nullable().optional(),
  period_end: day.nullable().optional(),
  numerator: amount,
  denominator: amount,
  value: z.number().finite().min(-100000000).max(100000000).nullable().optional(),
  source_note: z.string().trim().max(300).optional().default(''),
  note: z.string().trim().max(1000).nullable().optional()
});

const reviewFields = z.object({ comments: z.string().trim().max(1000).optional().default('') });

const RESULT_SELECT = `
  SELECT r.id, r.plan_id, r.objective_id, r.kind,
         to_char(r.period_start, 'YYYY-MM-DD') AS period_start,
         to_char(r.period_end, 'YYYY-MM-DD') AS period_end,
         r.numerator::float8 AS numerator, r.denominator::float8 AS denominator, r.value::float8 AS value,
         r.source_note, r.note, r.status, r.recorded_at, r.updated_at, r.reviewed_at, r.review_comment,
         ru.full_name AS recorded_by_name, vu.full_name AS reviewed_by_name
  FROM objective_results r
  LEFT JOIN users ru ON ru.id = r.recorded_by
  LEFT JOIN users vu ON vu.id = r.reviewed_by`;

const ORDER = `ORDER BY CASE r.kind WHEN 'baseline' THEN 0 WHEN 'monthly' THEN 1 ELSE 2 END, r.period_start`;

async function isFocalFor(userId, facilityId) {
  const roles = await rolesFor(userId);
  return roles.some((r) => r.code === 'facility_focal' && r.scope_type === 'facility' && String(r.facility_id) === String(facilityId));
}

async function meCovers(client, userId, facilityId) {
  const r = await client.query(`SELECT ${ME_COVERS_SQL} AS ok FROM facilities f WHERE f.id = $2`, [userId, facilityId]);
  return Boolean(r.rows[0]?.ok);
}

async function loadPlan(client, planId) {
  return (await client.query('SELECT * FROM cqi_plans WHERE id = $1', [planId])).rows[0] || null;
}

function recordRefusal(plan, kind) {
  if (plan.is_example) return 'This is the training example plan. It cannot be changed.';
  if (['completed', 'closed'].includes(plan.implementation_status)) return 'This plan is completed. Its results can no longer be changed.';
  if (kind === 'baseline') return 'Baseline numbers can be recorded while the plan is a draft, returned, or approved, not while it is being reviewed.';
  return 'Monthly results and the endline are recorded once the plan is approved.';
}

/** Turns the request into period, numbers and value, with the problems found. */
function prepare(body, objective, kind) {
  let periodStart = body.period_start ?? null;
  let periodEnd = body.period_end ?? null;
  if (kind === 'monthly') {
    const range = monthRange(body.month);
    [periodStart, periodEnd] = range || [null, null];
  }
  const input = {
    kind,
    period_start: periodStart,
    period_end: periodEnd,
    numerator: body.numerator ?? null,
    denominator: body.denominator ?? null,
    value: body.value ?? null,
    source_note: body.source_note || ''
  };
  const problems = resultProblems(input, objective);
  const value = resultValue(input, objective.unit);
  return { input, value, problems };
}

async function checkOrder(client, objectiveId, kind, input, excludeId = null) {
  const others = (await client.query(
    `SELECT kind, to_char(period_start,'YYYY-MM-DD') AS s, to_char(period_end,'YYYY-MM-DD') AS e
     FROM objective_results WHERE objective_id = $1 AND ($2::uuid IS NULL OR id <> $2)`,
    [objectiveId, excludeId]
  )).rows;
  const baseline = others.find((o) => o.kind === 'baseline');
  const endline = others.find((o) => o.kind === 'endline');
  const problems = [];
  if (kind !== 'baseline' && baseline && input.period_start && input.period_start <= baseline.e) {
    problems.push(`This period must come after the baseline period (which ends ${baseline.e}).`);
  }
  if (kind === 'baseline' && endline && input.period_end && input.period_end >= endline.s) {
    problems.push('The baseline period must come before the endline period.');
  }
  if (kind === 'endline' && input.period_start && others.some((o) => o.kind === 'monthly' && o.s > input.period_end)) {
    problems.push('There are monthly results after this endline period. Check the dates.');
  }
  return problems;
}

// Every objective of a plan with its results, for the Results tab.
router.get('/plans/:id/results', asyncRoute(async (req, res) => {
  if (!uuid.safeParse(req.params.id).success) return res.sendStatus(400);
  const plan = await loadPlan(pool, req.params.id);
  if (!plan) return res.sendStatus(404);
  if (!await canViewPlan(req.user.id, plan)) return res.sendStatus(403);

  const objectives = (await pool.query(
    `SELECT id, statement, baseline::float8 AS baseline, target::float8 AS target, unit,
            to_char(target_date, 'YYYY-MM-DD') AS target_date
     FROM cqi_objectives WHERE plan_id = $1 ORDER BY target_date ASC NULLS LAST, id`,
    [plan.id]
  )).rows;
  const results = (await pool.query(`${RESULT_SELECT} WHERE r.plan_id = $1 ${ORDER}`, [plan.id])).rows;

  const focal = await isFocalFor(req.user.id, plan.facility_id);
  const canVerify = !plan.is_example && await meCovers(pool, req.user.id, plan.facility_id);
  res.json({
    objectives: objectives.map((o) => ({
      ...o,
      is_percent: isPercentUnit(o.unit),
      results: results.filter((r) => String(r.objective_id) === String(o.id))
    })),
    recordable_kinds: focal ? recordableKinds(plan) : [],
    can_verify: canVerify,
    today: localToday()
  });
}));

// Record a result on an objective.
router.post('/objectives/:id/results', asyncRoute(async (req, res) => {
  if (!uuid.safeParse(req.params.id).success) return res.sendStatus(400);
  const parsed = resultFields.safeParse(req.body);
  if (!parsed.success || !parsed.data.kind) return res.status(400).json({ error: 'Check the numbers and try again.' });
  const body = parsed.data;

  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const objective = (await c.query(
      `SELECT o.*, p.facility_id, p.approval_status, p.implementation_status, p.is_example, p.reference_no
       FROM cqi_objectives o JOIN cqi_plans p ON p.id = o.plan_id WHERE o.id = $1 FOR UPDATE OF p`,
      [req.params.id]
    )).rows[0];
    if (!objective) { await c.query('ROLLBACK'); return res.sendStatus(404); }
    const plan = { id: objective.plan_id, facility_id: objective.facility_id, approval_status: objective.approval_status, implementation_status: objective.implementation_status, is_example: objective.is_example };
    if (!await isFocalFor(req.user.id, plan.facility_id)) {
      await c.query('ROLLBACK');
      return res.status(403).json({ error: 'Only the Facility Focal Person records results.' });
    }
    if (!recordableKinds(plan).includes(body.kind)) {
      await c.query('ROLLBACK');
      return res.status(409).json({ error: recordRefusal(plan, body.kind) });
    }
    const { input, value, problems } = prepare(body, objective, body.kind);
    if (!problems.length) problems.push(...await checkOrder(c, objective.id, body.kind, input));
    if (problems.length) {
      await c.query('ROLLBACK');
      return res.status(400).json({ error: problems[0], problems });
    }

    let row;
    try {
      row = (await c.query(
        `INSERT INTO objective_results (plan_id, objective_id, kind, period_start, period_end, numerator, denominator,
                                        value, source_note, note, recorded_by, updated_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$11) RETURNING id`,
        [plan.id, objective.id, body.kind, input.period_start, input.period_end, input.numerator, input.denominator,
          value, input.source_note.trim(), body.note || null, req.user.id]
      )).rows[0];
    } catch (err) {
      if (err.code === '23505') {
        await c.query('ROLLBACK');
        const msg = body.kind === 'monthly'
          ? 'A result for this month is already recorded. Edit that one instead.'
          : `The ${body.kind} is already recorded. Edit it instead.`;
        return res.status(409).json({ error: msg, problems: [msg] });
      }
      throw err;
    }

    // While the plan is still being written, the recorded baseline is the
    // objective's baseline, so the SMART checks use the real number.
    if (body.kind === 'baseline' && ['draft', 'revision_required'].includes(plan.approval_status)) {
      await c.query('UPDATE cqi_objectives SET baseline = $2 WHERE id = $1', [objective.id, value]);
    }
    await audit(c, req.user.id, 'cqi.result.recorded', 'objective_result', row.id,
      { plan_id: plan.id, objective_id: objective.id, kind: body.kind });
    await tellMe(c, plan.facility_id, objective.reference_no, body.kind, false);
    await c.query('COMMIT');
    const result = (await pool.query(`${RESULT_SELECT} WHERE r.id = $1`, [row.id])).rows[0];
    res.status(201).json({ result, message: 'Saved. An M&E Officer will verify it.' });
  } catch (err) {
    await c.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    c.release();
  }
}));

// Tell the M&E Officers who cover the facility that a result waits for them.
// The closest level answers (see ME_TO_TELL_SQL): LGA M&E if the LGA has one,
// otherwise state, otherwise national.
async function tellMe(client, facilityId, referenceNo, kind, resent) {
  const officers = (await client.query(ME_TO_TELL_SQL, [facilityId])).rows;
  for (const o of officers) {
    await notify(client, o.user_id, 'cqi.result.waiting', `Result to verify: ${referenceNo}`,
      resent ? `A returned ${kind} result was corrected and sent back.` : `A new ${kind} result is waiting for verification.`,
      '/verification');
  }
}

/** A problem with the baseline sent with an objective, answered as 400 or 409. */
export class BaselineError extends Error {
  constructor(problems, status = 400) {
    super(problems[0]);
    this.problems = problems;
    this.status = status;
  }
}

export const baselineFields = resultFields.omit({ kind: true, month: true });

/** The baseline records of a plan's objectives, keyed by objective id, for the objective form. */
export async function baselineRecords(client, planId) {
  const rows = (await client.query(`${RESULT_SELECT} WHERE r.plan_id = $1 AND r.kind = 'baseline'`, [planId])).rows;
  return new Map(rows.map((r) => [String(r.objective_id), r]));
}

const same = (a, b) => (a == null && b == null) || (a != null && b != null && Number(a) === Number(b));

/**
 * Records or corrects an objective's baseline from the objective form, while
 * the plan is being written. Returns the baseline value for the objective.
 * The baseline is entered once, with the count and source it came from, so the
 * objective's baseline and the one M&E verifies can never disagree.
 */
export async function saveObjectiveBaseline(client, userId, objective, plan, record) {
  const { input, value, problems } = prepare(record, { unit: objective.unit }, 'baseline');
  if (!problems.length) problems.push(...await checkOrder(client, objective.id, 'baseline', input));
  if (problems.length) throw new BaselineError(problems);

  const current = (await client.query(
    `SELECT id, status, to_char(period_start,'YYYY-MM-DD') AS s, to_char(period_end,'YYYY-MM-DD') AS e,
            numerator, denominator, value, source_note, note
     FROM objective_results WHERE objective_id = $1 AND kind = 'baseline' FOR UPDATE`,
    [objective.id]
  )).rows[0];
  const note = (record.note || '').trim() || null;
  const unchanged = current && current.s === input.period_start && current.e === input.period_end
    && same(current.numerator, input.numerator) && same(current.denominator, input.denominator)
    && same(current.value, value) && current.source_note === input.source_note.trim() && (current.note || null) === note;
  if (unchanged) return value;
  if (current?.status === 'verified') {
    throw new BaselineError(['M&E has verified this baseline, so it can no longer be changed.'], 409);
  }

  if (current) {
    await client.query(
      `UPDATE objective_results SET period_start = $2, period_end = $3, numerator = $4, denominator = $5, value = $6,
              source_note = $7, note = $8, status = 'submitted', updated_by = $9, updated_at = now()
       WHERE id = $1`,
      [current.id, input.period_start, input.period_end, input.numerator, input.denominator, value,
        input.source_note.trim(), note, userId]
    );
    await audit(client, userId, 'cqi.result.corrected', 'objective_result', current.id,
      { plan_id: plan.id, kind: 'baseline', was: current.status });
    if (current.status === 'returned') await tellMe(client, plan.facility_id, plan.reference_no, 'baseline', true);
  } else {
    const row = (await client.query(
      `INSERT INTO objective_results (plan_id, objective_id, kind, period_start, period_end, numerator, denominator,
                                      value, source_note, note, recorded_by, updated_by)
       VALUES ($1,$2,'baseline',$3,$4,$5,$6,$7,$8,$9,$10,$10) RETURNING id`,
      [plan.id, objective.id, input.period_start, input.period_end, input.numerator, input.denominator,
        value, input.source_note.trim(), note, userId]
    )).rows[0];
    await audit(client, userId, 'cqi.result.recorded', 'objective_result', row.id,
      { plan_id: plan.id, objective_id: objective.id, kind: 'baseline' });
    await tellMe(client, plan.facility_id, plan.reference_no, 'baseline', false);
  }
  return value;
}

async function loadResult(client, id, lock = false) {
  return (await client.query(
    `SELECT r.*, o.unit, o.statement, p.facility_id, p.approval_status, p.implementation_status, p.is_example, p.reference_no, p.id AS plan_id
     FROM objective_results r
     JOIN cqi_objectives o ON o.id = r.objective_id
     JOIN cqi_plans p ON p.id = r.plan_id
     WHERE r.id = $1 ${lock ? 'FOR UPDATE OF r' : ''}`,
    [id]
  )).rows[0] || null;
}

// Correct a result that has not been verified. A returned result goes back to
// the M&E Officer once it is saved again.
router.put('/results/:id', asyncRoute(async (req, res) => {
  if (!uuid.safeParse(req.params.id).success) return res.sendStatus(400);
  const parsed = resultFields.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Check the numbers and try again.' });

  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const current = await loadResult(c, req.params.id, true);
    if (!current) { await c.query('ROLLBACK'); return res.sendStatus(404); }
    const plan = { id: current.plan_id, facility_id: current.facility_id, approval_status: current.approval_status, implementation_status: current.implementation_status, is_example: current.is_example };
    if (!await isFocalFor(req.user.id, plan.facility_id)) {
      await c.query('ROLLBACK');
      return res.status(403).json({ error: 'Only the Facility Focal Person records results.' });
    }
    if (!recordableKinds(plan).includes(current.kind)) {
      await c.query('ROLLBACK');
      return res.status(409).json({ error: recordRefusal(plan, current.kind) });
    }
    if (current.status === 'verified') {
      await c.query('ROLLBACK');
      return res.status(409).json({ error: 'This result is verified and can no longer be changed.' });
    }
    const { input, value, problems } = prepare(parsed.data, { unit: current.unit }, current.kind);
    if (!problems.length) problems.push(...await checkOrder(c, current.objective_id, current.kind, input, current.id));
    if (problems.length) {
      await c.query('ROLLBACK');
      return res.status(400).json({ error: problems[0], problems });
    }
    try {
      await c.query(
        `UPDATE objective_results SET period_start = $2, period_end = $3, numerator = $4, denominator = $5, value = $6,
                source_note = $7, note = $8, status = 'submitted', updated_by = $9, updated_at = now()
         WHERE id = $1`,
        [current.id, input.period_start, input.period_end, input.numerator, input.denominator, value,
          input.source_note.trim(), parsed.data.note || null, req.user.id]
      );
    } catch (err) {
      if (err.code === '23505') {
        await c.query('ROLLBACK');
        return res.status(409).json({ error: 'A result for this month is already recorded.', problems: ['A result for this month is already recorded.'] });
      }
      throw err;
    }
    if (current.kind === 'baseline' && ['draft', 'revision_required'].includes(plan.approval_status)) {
      await c.query('UPDATE cqi_objectives SET baseline = $2 WHERE id = $1', [current.objective_id, value]);
    }
    await audit(c, req.user.id, 'cqi.result.corrected', 'objective_result', current.id,
      { plan_id: plan.id, kind: current.kind, was: current.status });
    if (current.status === 'returned') await tellMe(c, plan.facility_id, current.reference_no, current.kind, true);
    await c.query('COMMIT');
    const result = (await pool.query(`${RESULT_SELECT} WHERE r.id = $1`, [current.id])).rows[0];
    res.json({ result, message: current.status === 'returned' ? 'Corrected and sent back for verification.' : 'Saved.' });
  } catch (err) {
    await c.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    c.release();
  }
}));

router.delete('/results/:id', asyncRoute(async (req, res) => {
  if (!uuid.safeParse(req.params.id).success) return res.sendStatus(400);
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const current = await loadResult(c, req.params.id, true);
    if (!current) { await c.query('ROLLBACK'); return res.sendStatus(404); }
    const plan = { facility_id: current.facility_id, approval_status: current.approval_status, implementation_status: current.implementation_status, is_example: current.is_example };
    if (!await isFocalFor(req.user.id, plan.facility_id) || !recordableKinds(plan).includes(current.kind)) {
      await c.query('ROLLBACK');
      return res.status(403).json({ error: 'You cannot remove this result.' });
    }
    if (current.status === 'verified') {
      await c.query('ROLLBACK');
      return res.status(409).json({ error: 'A verified result cannot be removed.' });
    }
    await c.query('DELETE FROM objective_results WHERE id = $1', [current.id]);
    await audit(c, req.user.id, 'cqi.result.removed', 'objective_result', current.id,
      { plan_id: current.plan_id, kind: current.kind });
    await c.query('COMMIT');
    res.json({ message: 'Removed.' });
  } catch (err) {
    await c.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    c.release();
  }
}));

// M&E verification: verify, or return with a reason.
for (const [action, status] of [['verify', 'verified'], ['return', 'returned']]) {
  router.post(`/results/:id/${action}`, asyncRoute(async (req, res) => {
    if (!uuid.safeParse(req.params.id).success) return res.sendStatus(400);
    const parsed = reviewFields.safeParse(req.body || {});
    if (!parsed.success) return res.status(400).json({ error: 'The comment is too long.' });
    const comments = parsed.data.comments;
    if (action === 'return' && comments.length < 5) {
      return res.status(400).json({ error: 'Say what needs to be checked or corrected (at least 5 characters).' });
    }

    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      const current = await loadResult(c, req.params.id, true);
      if (!current) { await c.query('ROLLBACK'); return res.sendStatus(404); }
      if (current.is_example || !await meCovers(c, req.user.id, current.facility_id)) {
        await c.query('ROLLBACK');
        return res.status(403).json({ error: 'Only an M&E Officer whose area covers this facility verifies its results.' });
      }
      if (current.status !== 'submitted') {
        await c.query('ROLLBACK');
        return res.status(409).json({
          error: current.status === 'verified' ? 'This result is already verified.' : 'This result was returned and is waiting for the facility to correct it.'
        });
      }
      // M&E can still verify a result after the plan is completed, because
      // verification is optional for completion. Returning it is refused then:
      // the facility can no longer correct a completed plan.
      if (action === 'return' && ['completed', 'closed'].includes(current.implementation_status)) {
        await c.query('ROLLBACK');
        return res.status(409).json({ error: 'This plan is completed, so the facility cannot correct it. Verify the result, or ask the State CQI Coordinator to reopen the plan.' });
      }
      await c.query(
        `UPDATE objective_results SET status = $2, reviewed_by = $3, reviewed_at = now(), review_comment = $4 WHERE id = $1`,
        [current.id, status, req.user.id, comments || null]
      );
      await audit(c, req.user.id, `cqi.result.${status}`, 'objective_result', current.id,
        { plan_id: current.plan_id, kind: current.kind });
      // Board 16: verifying the endline also verifies the plan's after photos.
      if (action === 'verify' && current.kind === 'endline') {
        await c.query(
          `UPDATE cqi_attachments SET verified_by = $2, verified_at = now()
           WHERE plan_id = $1 AND purpose = 'after' AND verified_at IS NULL`,
          [current.plan_id, req.user.id]
        );
      }

      if (action === 'return') {
        const focals = (await c.query(
          `SELECT DISTINCT a.user_id FROM user_role_assignments a JOIN roles r ON r.id = a.role_id
           WHERE r.code = 'facility_focal' AND a.facility_id = $1`,
          [current.facility_id]
        )).rows;
        for (const f of focals) {
          await notify(c, f.user_id, 'cqi.result.returned', `Result returned on ${current.reference_no}`,
            `An M&E Officer returned a ${current.kind} result: ${comments}`,
            `/plans/${encodeURIComponent(current.reference_no)}/results`);
        }
      }
      await c.query('COMMIT');
      const result = (await pool.query(`${RESULT_SELECT} WHERE r.id = $1`, [current.id])).rows[0];
      res.json({ result, message: action === 'verify' ? 'Verified.' : 'Returned to the facility with your comment.' });
    } catch (err) {
      await c.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      c.release();
    }
  }));
}

// M&E undoes a verification made by mistake (corrections list, item 8). The
// result goes back to waiting for verification, so the officer can then verify
// or return it. Only while the plan is not completed: a completed plan is
// reopened first by the State CQI Coordinator. The audit keeps the reason,
// never the numbers.
const undoFields = z.object({
  reason: z.string().trim().min(10, 'Say why the verification is being undone (at least 10 characters).').max(1000)
});

router.post('/results/:id/unverify', asyncRoute(async (req, res) => {
  if (!uuid.safeParse(req.params.id).success) return res.sendStatus(400);
  const parsed = undoFields.safeParse(req.body || {});
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0].message });
  const reason = parsed.data.reason;

  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const current = await loadResult(c, req.params.id, true);
    if (!current) { await c.query('ROLLBACK'); return res.sendStatus(404); }
    if (current.is_example || !await meCovers(c, req.user.id, current.facility_id)) {
      await c.query('ROLLBACK');
      return res.status(403).json({ error: 'Only an M&E Officer whose area covers this facility can undo a verification.' });
    }
    if (current.status !== 'verified') {
      await c.query('ROLLBACK');
      return res.status(409).json({ error: 'This result is not verified, so there is nothing to undo.' });
    }
    if (['completed', 'closed'].includes(current.implementation_status)) {
      await c.query('ROLLBACK');
      return res.status(409).json({ error: 'This plan is completed. Ask the State CQI Coordinator to reopen it first.' });
    }
    await c.query(
      `UPDATE objective_results SET status = 'submitted', reviewed_by = NULL, reviewed_at = NULL, review_comment = NULL
       WHERE id = $1`,
      [current.id]
    );
    await audit(c, req.user.id, 'cqi.result.unverified', 'objective_result', current.id,
      { plan_id: current.plan_id, kind: current.kind, reason });
    if (current.kind === 'endline') {
      // The after photos wait again too, unless another endline of the plan is still verified.
      await c.query(
        `UPDATE cqi_attachments SET verified_by = NULL, verified_at = NULL
         WHERE plan_id = $1 AND purpose = 'after'
           AND NOT EXISTS (SELECT 1 FROM objective_results r JOIN cqi_objectives o ON o.id = r.objective_id
                           WHERE o.plan_id = $1 AND r.kind = 'endline' AND r.status = 'verified' AND r.id <> $2)`,
        [current.plan_id, current.id]
      );
    }
    const focals = (await c.query(
      `SELECT DISTINCT a.user_id FROM user_role_assignments a JOIN roles r ON r.id = a.role_id
       WHERE r.code = 'facility_focal' AND a.facility_id = $1`,
      [current.facility_id]
    )).rows;
    for (const f of focals) {
      await notify(c, f.user_id, 'cqi.result.unverified', `Verification undone on ${current.reference_no}`,
        `An M&E Officer undid the verification of a ${current.kind} result: ${reason}`,
        `/plans/${encodeURIComponent(current.reference_no)}/results`);
    }
    await c.query('COMMIT');
    const result = (await pool.query(`${RESULT_SELECT} WHERE r.id = $1`, [current.id])).rows[0];
    res.json({ result, message: 'Verification undone. The result is waiting for verification again.' });
  } catch (err) {
    await c.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    c.release();
  }
}));

export default router;
