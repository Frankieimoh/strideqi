import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../../config/db.js';
import { requireAuth } from '../../middleware/auth.js';
import { audit, notify } from '../shared/admin.js';
import { asyncRoute, canViewPlan, rolesFor } from '../shared/scope.js';

// Completing a CQI plan (agreed 10 November 2026; changed 8 December 2026 so
// that M&E verification is optional). The Facility Focal Person completes an
// approved plan once every objective has an endline recorded (and not returned
// by M&E), every activity is completed or cancelled, no progress report is
// waiting for validation, and a closing note is written. An endline still
// waiting for M&E does not hold the plan back: M&E can verify it later, and
// until then it shows as "Not verified". The plan then locks. The
// State CQI Coordinator of the plan's state (or the Super Administrator) can
// reopen it with a reason.

const router = Router();
router.use(requireAuth);

const uuid = z.string().uuid();
const completeBody = z.object({ closing_note: z.string().trim().min(20, 'Write a closing note of at least 20 characters.').max(3000) });
const reopenBody = z.object({ reason: z.string().trim().min(10, 'Give a reason of at least 10 characters.').max(1000) });

export const COMPLETED = ['completed', 'closed'];
export const isCompleted = (plan) => COMPLETED.includes(plan?.implementation_status);

async function loadPlan(client, id, lock = false) {
  return (await client.query(
    `SELECT p.*, f.lga_id, l.state_id
     FROM cqi_plans p JOIN facilities f ON f.id = p.facility_id JOIN lgas l ON l.id = f.lga_id
     WHERE p.id = $1 ${lock ? 'FOR UPDATE OF p' : ''}`,
    [id]
  )).rows[0] || null;
}

/** The checks a plan must pass before it can be completed, in plain words. */
export async function completionChecks(client, plan) {
  const objectives = (await client.query(
    `SELECT o.id, o.statement,
            (SELECT r.status FROM objective_results r WHERE r.objective_id = o.id AND r.kind = 'endline') AS endline
     FROM cqi_objectives o WHERE o.plan_id = $1 ORDER BY o.target_date ASC NULLS LAST, o.id`,
    [plan.id]
  )).rows;
  const openActivities = (await client.query(
    `SELECT reference_no, title FROM action_plans
     WHERE plan_id = $1 AND status NOT IN ('completed', 'cancelled') ORDER BY created_at, id`,
    [plan.id]
  )).rows;
  const waiting = (await client.query(
    `SELECT count(*)::int AS n FROM action_updates u JOIN action_plans a ON a.id = u.action_plan_id
     WHERE a.plan_id = $1 AND u.validation_status = 'pending'`,
    [plan.id]
  )).rows[0].n;

  const endlineIssues = objectives.flatMap((o, i) => {
    const label = `Objective ${i + 1}`;
    if (!o.endline) return [`${label}: record the endline on the Results tab`];
    if (o.endline === 'returned') return [`${label}: M&E returned the endline; correct it on the Results tab`];
    return [];
  });

  const checks = [
    {
      key: 'approved',
      label: 'The plan is approved',
      issues: plan.approval_status === 'approved' ? [] : ['Only an approved plan can be completed']
    },
    {
      key: 'endlines_recorded',
      label: 'Every objective has an endline recorded',
      issues: objectives.length ? endlineIssues : ['The plan has no objectives']
    },
    {
      key: 'activities_closed',
      label: 'Every activity is completed or cancelled',
      issues: openActivities.map((a) => `${a.reference_no} "${a.title}" is still open`)
    },
    {
      key: 'no_waiting_progress',
      label: 'No progress report is waiting for validation',
      issues: waiting ? [`${waiting} progress ${waiting === 1 ? 'report is' : 'reports are'} waiting on the Progress tab`] : []
    }
  ];
  // Board 16: a plan with photo spots needs an after photo of each spot.
  const spots = Array.isArray(plan.photo_spots) ? plan.photo_spots : [];
  if (spots.length) {
    const have = new Set((await client.query(
      `SELECT DISTINCT spot_key FROM cqi_attachments WHERE plan_id = $1 AND purpose = 'after'`, [plan.id]
    )).rows.map((r) => r.spot_key));
    checks.push({
      key: 'after_photos',
      label: 'An after photo of every photo spot',
      issues: spots.filter((s) => !have.has(s.key)).map((s) => `Add an after photo on the Results tab: ${s.label}`)
    });
  }
  const marked = checks.map((c) => ({ ...c, ok: c.issues.length === 0 }));
  return { checks: marked, ready: marked.every((c) => c.ok) };
}

async function isFocalFor(userId, facilityId) {
  const roles = await rolesFor(userId);
  return roles.some((r) => r.code === 'facility_focal' && r.scope_type === 'facility' && String(r.facility_id) === String(facilityId));
}

async function canReopen(userId, plan) {
  const roles = await rolesFor(userId);
  return roles.some((r) =>
    (r.code === 'state_coordinator' && r.scope_type === 'state' && String(r.state_id) === String(plan.state_id))
    || (r.code === 'super_admin' && r.scope_type === 'national'));
}

router.get('/plans/:id/completion', asyncRoute(async (req, res) => {
  if (!uuid.safeParse(req.params.id).success) return res.sendStatus(400);
  const plan = await loadPlan(pool, req.params.id);
  if (!plan) return res.sendStatus(404);
  if (!await canViewPlan(req.user.id, plan)) return res.sendStatus(403);

  const completed = isCompleted(plan);
  const focal = !plan.is_example && await isFocalFor(req.user.id, plan.facility_id);
  const { checks, ready } = completed ? { checks: [], ready: false } : await completionChecks(pool, plan);
  let completedBy = null;
  if (completed && plan.completed_by) {
    completedBy = (await pool.query('SELECT full_name FROM users WHERE id = $1', [plan.completed_by])).rows[0]?.full_name || null;
  }
  res.json({
    completed,
    completed_at: plan.completed_at,
    completed_by_name: completedBy,
    closing_note: plan.closing_note,
    // After a reopen: the earlier note's date and why the plan was reopened.
    reopened: plan.reopened_at ? {
      at: plan.reopened_at,
      by_name: plan.reopened_by ? (await pool.query('SELECT full_name FROM users WHERE id = $1', [plan.reopened_by])).rows[0]?.full_name || null : null,
      reason: plan.reopen_reason,
      previous_completed_at: plan.previous_completed_at
    } : null,
    checks,
    ready,
    can_complete: focal && !completed && plan.approval_status === 'approved',
    can_reopen: completed && !plan.is_example && await canReopen(req.user.id, plan)
  });
}));

router.post('/plans/:id/complete', asyncRoute(async (req, res) => {
  if (!uuid.safeParse(req.params.id).success) return res.sendStatus(400);
  const body = completeBody.safeParse(req.body || {});
  if (!body.success) return res.status(400).json({ error: body.error.issues[0].message });

  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const plan = await loadPlan(c, req.params.id, true);
    if (!plan) { await c.query('ROLLBACK'); return res.sendStatus(404); }
    if (plan.is_example || !await isFocalFor(req.user.id, plan.facility_id)) {
      await c.query('ROLLBACK');
      return res.status(403).json({ error: 'Only the Facility Focal Person completes a plan.' });
    }
    if (isCompleted(plan)) { await c.query('ROLLBACK'); return res.status(409).json({ error: 'This plan is already completed.' }); }
    const { checks, ready } = await completionChecks(c, plan);
    if (!ready) {
      await c.query('ROLLBACK');
      return res.status(409).json({ error: 'This plan is not ready to complete. Fix the items listed first.', checks });
    }
    // A new closing note replaces the earlier one, and the reopen details go with it.
    await c.query(
      `UPDATE cqi_plans SET implementation_status = 'completed', completed_at = now(), completed_by = $2,
              closing_note = $3, reopened_at = NULL, reopened_by = NULL, reopen_reason = NULL,
              previous_completed_at = NULL, updated_at = now() WHERE id = $1`,
      [plan.id, req.user.id, body.data.closing_note]
    );
    await audit(c, req.user.id, 'cqi.plan.completed', 'cqi_plan', plan.id, { reference_no: plan.reference_no });

    // Everyone who reviewed, worked on or checked the plan hears it is done:
    // the LGA Supervisor, State CQI Coordinator and GON Administrator of the
    // plan's area, the team members with activities in it, and the M&E
    // Officers who verified its results. Not the Focal Person who completed it.
    const recipients = (await c.query(
      `SELECT DISTINCT x.user_id FROM (
         SELECT a.user_id FROM user_role_assignments a JOIN roles r ON r.id = a.role_id
          WHERE (r.code = 'lga_supervisor' AND a.lga_id = $1)
             OR (r.code IN ('state_coordinator', 'gon_administrator') AND a.state_id = $2)
         UNION SELECT assigned_to FROM action_plans WHERE plan_id = $3 AND assigned_to IS NOT NULL
         UNION SELECT reviewed_by FROM objective_results WHERE plan_id = $3 AND status = 'verified' AND reviewed_by IS NOT NULL
       ) x JOIN users u ON u.id = x.user_id AND u.is_active = true
       WHERE x.user_id <> $4`,
      [plan.lga_id, plan.state_id, plan.id, req.user.id]
    )).rows;
    for (const r of recipients) {
      await notify(c, r.user_id, 'cqi.plan.completed', `Plan completed: ${plan.reference_no}`,
        `${plan.title} was completed by the facility.`, `/plans/${encodeURIComponent(plan.reference_no)}/overview`);
    }
    await c.query('COMMIT');
    res.json({ message: 'The plan is completed. It is now locked.' });
  } catch (err) {
    await c.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    c.release();
  }
}));

router.post('/plans/:id/reopen', asyncRoute(async (req, res) => {
  if (!uuid.safeParse(req.params.id).success) return res.sendStatus(400);
  const body = reopenBody.safeParse(req.body || {});
  if (!body.success) return res.status(400).json({ error: body.error.issues[0].message });

  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const plan = await loadPlan(c, req.params.id, true);
    if (!plan) { await c.query('ROLLBACK'); return res.sendStatus(404); }
    if (plan.is_example || !await canReopen(req.user.id, plan)) {
      await c.query('ROLLBACK');
      return res.status(403).json({ error: 'Only the State CQI Coordinator of this state or the Super Administrator can reopen a plan.' });
    }
    if (!isCompleted(plan)) { await c.query('ROLLBACK'); return res.status(409).json({ error: 'This plan is not completed.' }); }
    await c.query(
      `UPDATE cqi_plans SET implementation_status = 'in_progress', previous_completed_at = completed_at,
              completed_at = NULL, completed_by = NULL, reopened_at = now(), reopened_by = $2, reopen_reason = $3,
              updated_at = now()
       WHERE id = $1`,
      [plan.id, req.user.id, body.data.reason]
    );
    await audit(c, req.user.id, 'cqi.plan.reopened', 'cqi_plan', plan.id,
      { reference_no: plan.reference_no, reason: body.data.reason });
    const focals = (await c.query(
      `SELECT DISTINCT a.user_id FROM user_role_assignments a JOIN roles r ON r.id = a.role_id
       WHERE r.code = 'facility_focal' AND a.facility_id = $1`,
      [plan.facility_id]
    )).rows;
    for (const f of focals) {
      await notify(c, f.user_id, 'cqi.plan.reopened', `Plan reopened: ${plan.reference_no}`,
        `${req.user.full_name || 'The State CQI Coordinator'} reopened the plan: ${body.data.reason}`, `/plans/${encodeURIComponent(plan.reference_no)}/overview`);
    }
    await c.query('COMMIT');
    res.json({ message: 'The plan is reopened. The facility has been told.' });
  } catch (err) {
    await c.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    c.release();
  }
}));

export default router;
