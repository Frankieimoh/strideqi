
import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../../config/db.js';
import { requireAuth } from '../../middleware/auth.js';
import { rolesFor,
  asyncRoute,
  canAccessFacility,
  canViewPlan,
  isSuperAdmin
} from '../shared/scope.js';
import { PLAN_VIEW_SQL, GON_SEEN_SQL } from '../shared/permissions.js';
import { STEP_LEVEL_SQL } from '../approvals/chains.js';
import { smartReview } from './smart.js';
import { reviewStoredObjective } from './checklist.js';
import { aiConfig, aiSmartReview, AiUnavailableError, takeAiQuota } from './smartAi.js';
import { photoSpotsFromTemplate, planRowsFromTemplate } from './templates.js';
import { linkPlanToRecommendation } from '../recommendations/routes.js';
import { audit, notify } from '../shared/admin.js';
import { progressProblem, statusAfterProgress } from './progressRules.js';
import { BaselineError, baselineFields, baselineRecords, saveObjectiveBaseline } from './resultsRoutes.js';
import {
  CAUSE_CATEGORIES,
  FREQUENCIES,
  GAP_SOURCES,
  causeCodes,
  repeatsProblem
} from './rootCauses.js';

const router = Router();
router.use(requireAuth);

const uuid = z.string().uuid();

const dateField = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const d = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) &&
      d.toISOString().slice(0, 10) === value;
  }, 'Enter a valid calendar date');

const objective = z.object({
  statement: z.string().trim().min(1),
  baseline: z.number().finite().nullable().optional(),
  target: z.number().finite().nullable().optional(),
  unit: z.string().max(60).nullable().optional(),
  target_date: dateField.nullable().optional(),
  feasibility_evidence: z.string().nullable().optional(),
  relevance_rationale: z.string().nullable().optional(),
  // How the objective is measured (copied from a template, editable). Left out = keep.
  numerator_definition: z.string().trim().max(300).nullable().optional(),
  denominator_definition: z.string().trim().max(300).nullable().optional(),
  data_source: z.string().trim().max(300).nullable().optional(),
  // The baseline numbers and where they came from, entered with the objective.
  baseline_record: baselineFields.nullable().optional()
});

// Progress is reported only while a plan is being implemented, i.e. after final approval.
const PROGRESS_REPORTING_STATUSES = ['approved'];

const actionStatuses = [
  'pending',
  'in_progress',
  'completed',
  'blocked',
  'cancelled'
];

const actionSchema = z.object({
  title: z.string().trim().min(3).max(250),
  description: z.string().nullable().optional(),
  objective_id: uuid.nullable().optional(),
  assigned_to: uuid.nullable().optional(),
  due_date: dateField.nullable().optional(),
  status: z.enum(actionStatuses).default('pending'),
  expected_output: z.string().trim().max(500).nullable().optional(),
  frequency: z.enum(FREQUENCIES).nullable().optional(),
  // The root causes this activity addresses. Left out = keep the current links.
  root_cause_ids: z.array(uuid).max(40).optional()
});

const gapSourceFields = {
  gap_source: z.enum(GAP_SOURCES).nullable().optional(),
  gap_source_note: z.string().trim().max(300).nullable().optional()
};

const rootCauseSchema = z.object({
  category: z.enum(CAUSE_CATEGORIES),
  statement: z.string().trim().min(3).max(500),
  gap_note: z.string().trim().max(1000).nullable().optional(),
  is_priority: z.boolean().optional().default(false)
});

// The Focal Person changes an activity's status with its own request, so a
// status change never saves a progress report.
const progressSchema = z.object({
  progress_percent: z.number().int().min(0).max(100),
  notes: z.string().max(5000).nullable().optional()
});

const statusSchema = z.object({ status: z.enum(actionStatuses) });

const progressReviewSchema = z.object({
  validation_status: z.enum(['validated', 'returned']),
  review_notes: z.string().trim().max(5000).nullable().optional()
}).superRefine((data, ctx) => {
  if (
    data.validation_status === 'returned' &&
    !data.review_notes
  ) {
    ctx.addIssue({
      code: 'custom',
      path: ['review_notes'],
      message: 'Feedback is required when returning progress.'
    });
  }
});

function handleDuplicate(err, res) {
  if (
    err.code === '23505' &&
    err.constraint === 'uq_cqi_objectives_plan_statement'
  ) {
    res.status(409).json({
      error: 'This SMART objective already exists in the selected CQI plan.'
    });
    return true;
  }
  return false;
}

function handleActionDatabaseError(err, res) {
  if (err.code === '23503') {
    res.status(400).json({
      error: 'The selected objective, assigned user, or related record does not exist.'
    });
    return true;
  }

  if (err.code === '23514') {
    res.status(400).json({
      error: 'A value violates an action plan database rule.'
    });
    return true;
  }

  return false;
}

// =====================================================
// SHARED HELPERS
// =====================================================

// Tell a person an activity is now theirs (not when they assign it to themselves).
// While the plan is being written nobody can report on it yet, so people are
// told about their activities when the plan gets final approval instead
// (approvals/routes.js); this notice is only for an approved plan.
async function tellAssignee(client, action, plan, actorId, previous = null) {
  const to = action.assigned_to;
  if (plan.approval_status !== 'approved') return;
  if (!to || String(to) === String(actorId) || String(to) === String(previous)) return;
  await notify(client, to, 'cqi.action.assigned', `Activity for you: ${plan.reference_no}`,
    `You are responsible for "${action.title}"${action.due_date ? `, due ${action.due_date}` : ''}.`,
    `/plans/${encodeURIComponent(plan.reference_no)}/actions`);
}

async function getPlan(planId, client = pool, lock = false) {
  const result = await client.query(
    `SELECT *
     FROM cqi_plans
     WHERE id = $1
     ${lock ? 'FOR UPDATE' : ''}`,
    [planId]
  );

  return result.rows[0] || null;
}

async function checkPlanAccess(req, res, plan, write = false) {
  if (!plan) {
    res.sendStatus(404);
    return false;
  }

  const allowed = write
    ? await canAccessFacility(req.user.id, plan.facility_id, { write: true })
    : await canViewPlan(req.user.id, plan);

  if (!allowed) {
    res.sendStatus(403);
    return false;
  }

  if (write) {
    if (plan.is_example) {
      res.status(403).json({
        error: 'This is the training example plan. It cannot be changed.'
      });
      return false;
    }

    const roles = await rolesFor(req.user.id);

    const isFacilityFocal = roles.some(
      role =>
        role.code === 'facility_focal' &&
        role.scope_type === 'facility' &&
        role.facility_id === plan.facility_id
    );

    if (!isFacilityFocal) {
      res.status(403).json({
        error: 'Only an assigned Facility CQI Focal Person can edit this plan.'
      });
      return false;
    }

    if (!['draft', 'revision_required'].includes(plan.approval_status)) {
      res.status(409).json({
        error: 'Only draft or returned CQI plans can be edited.'
      });
      return false;
    }
  }

  return true;
}

async function objectiveBelongsToPlan(
  objectiveId,
  planId,
  client = pool
) {
  if (!objectiveId) return true;

  const result = await client.query(
    `SELECT 1
     FROM cqi_objectives
     WHERE id = $1 AND plan_id = $2`,
    [objectiveId, planId]
  );

  return result.rowCount > 0;
}

async function getAction(actionId, client = pool, forUpdate = false) {
  const result = await client.query(
    `SELECT
       a.*,
       p.facility_id,
       p.approval_status,
       p.is_example
     FROM action_plans a
     JOIN cqi_plans p ON p.id = a.plan_id
     WHERE a.id = $1
     ${forUpdate ? 'FOR UPDATE OF a' : ''}`,
    [actionId]
  );

  return result.rows[0] || null;
}

// The progress already counted for an activity: the latest validated or
// self-reported figure, or null when nothing counts yet.
async function acceptedPercent(client, actionId, excludeUpdateId = null) {
  const r = await client.query(
    `SELECT progress_percent FROM action_updates
     WHERE action_plan_id = $1 AND validation_status IN ('validated', 'self_reported')
       AND ($2::uuid IS NULL OR id <> $2)
     ORDER BY created_at DESC, id DESC LIMIT 1`,
    [actionId, excludeUpdateId]
  );
  return r.rows[0]?.progress_percent ?? null;
}

// Moves an activity's status on when its progress counts (see progressRules.js).
async function followProgress(client, action, percent, actorId) {
  const next = statusAfterProgress(action.status, percent);
  if (!next) return null;
  const row = (await client.query('UPDATE action_plans SET status = $2 WHERE id = $1 RETURNING *', [action.id, next])).rows[0];
  await audit(client, actorId, 'cqi.action.status_changed', 'action_plan', action.id,
    { plan_id: action.plan_id, from: action.status, to: next, reason: 'progress' });
  return row;
}

// The plan's causes, with the given ids checked to belong to it.
async function causesBelongToPlan(ids, planId, client = pool) {
  if (!ids?.length) return true;
  const unique = [...new Set(ids)];
  const r = await client.query(
    `SELECT count(*)::int AS n FROM cqi_root_causes WHERE plan_id = $1 AND id = ANY($2::uuid[])`,
    [planId, unique]
  );
  return r.rows[0].n === unique.length;
}

async function setActionCauses(client, actionId, planId, ids) {
  await client.query('DELETE FROM action_root_causes WHERE action_plan_id = $1', [actionId]);
  const unique = [...new Set(ids || [])];
  if (!unique.length) return;
  await client.query(
    `INSERT INTO action_root_causes (action_plan_id, root_cause_id, plan_id)
     SELECT $1, unnest($2::uuid[]), $3`,
    [actionId, unique, planId]
  );
}

async function getActionUpdates(actionId) {
  const result = await pool.query(
    `SELECT
       u.id,
       u.action_plan_id,
       u.updated_by,
       author.full_name AS updated_by_name,
       u.progress_percent,
       u.notes,
       u.validation_status,
       u.reviewed_by,
       reviewer.full_name AS reviewed_by_name,
       u.reviewed_at,
       u.review_notes,
       u.created_at
     FROM action_updates u
     LEFT JOIN users author ON author.id = u.updated_by
     LEFT JOIN users reviewer ON reviewer.id = u.reviewed_by
     WHERE u.action_plan_id = $1
     ORDER BY u.created_at DESC, u.id DESC`,
    [actionId]
  );

  return result.rows;
}

// =====================================================
// SMART REVIEW
// =====================================================

router.post('/smart-review', asyncRoute(async (req, res) => {
  const p = objective.safeParse(req.body);

  if (!p.success) {
    return res.status(400).json(p.error.flatten());
  }

  return res.json(smartReview(p.data));
}));

// =====================================================
// SMART AI SUGGESTIONS (advisory, optional)
// =====================================================

router.get('/smart-ai/status', (_req, res) => {
  res.json({ enabled: aiConfig().enabled });
});

router.post('/plans/:id/smart-ai', asyncRoute(async (req, res) => {
  if (!uuid.safeParse(req.params.id).success) {
    return res.sendStatus(400);
  }

  const p = objective.safeParse(req.body);

  if (!p.success) {
    return res.status(400).json(p.error.flatten());
  }

  if (!aiConfig().enabled) {
    return res.status(503).json({ error: 'AI suggestions are switched off.' });
  }

  const plan = await getPlan(req.params.id);

  // Only the Focal Person who can edit the plan may ask, which also limits cost.
  if (!await checkPlanAccess(req, res, plan, true)) {
    return;
  }

  if (!takeAiQuota(req.user.id)) {
    return res.status(429).json({ error: 'You have reached the limit of 20 AI checks per hour. Try again later.' });
  }

  try {
    const result = await aiSmartReview(p.data, plan.title);
    await pool.query(
      `INSERT INTO audit_logs(actor_id, event_code, entity_type, entity_id, metadata)
       VALUES ($1, 'cqi.smart_ai.reviewed', 'cqi_plan', $2, $3::jsonb)`,
      [req.user.id, plan.id, JSON.stringify({ score: result.score, provider: aiConfig().provider })]
    );
    return res.json({ ...result, advisory: true });
  } catch (err) {
    if (err instanceof AiUnavailableError) {
      return res.status(502).json({ error: err.message });
    }
    throw err;
  }
}));


// =====================================================
// CQI PLANS
// =====================================================

// Scope filtering happens in SQL, before the limit, so a user's plans are
// never pushed out by newer plans elsewhere. The rules come from
// shared/permissions.js: plan viewers see their scope, and a GON
// Administrator sees plans waiting at the GON step in their state.
router.get('/plans', asyncRoute(async (req, res) => {
  // ?reference=CQI-AK-2026-00012 returns just that plan, and is how the
  // training example plan (left out of the normal list) is opened.
  const reference = typeof req.query.reference === 'string' && req.query.reference.length <= 40
    ? req.query.reference
    : null;
  // Each plan comes with what the Plans list needs to say where it is now:
  // its location, current review stage and how long it has waited there,
  // activity counts, accepted progress, reports waiting for validation and
  // the latest return comment.
  const { rows } = await pool.query(
    `SELECT p.*,
            f.name AS facility_name,
            f.lga_id,
            l.name AS lga_name,
            l.state_id,
            s.name AS state_name,
            stage.role_code AS review_role,
            stage.level_code AS review_level,
            stage.name AS review_stage_name,
            (SELECT r.name FROM roles r WHERE r.code = stage.role_code) AS review_role_name,
            stage.step_order AS review_step,
            stage.due_days AS review_due_days,
            stage.since AS review_since,
            (SELECT count(*) FROM cqi_objectives o WHERE o.plan_id = p.id)::int AS objectives_count,
            act.actions_count,
            act.overdue_actions,
            act.accepted_progress,
            act.pending_validations,
            ret.comments AS last_return_comments,
            ret.created_at AS last_returned_at
     FROM cqi_plans p
     JOIN facilities f ON f.id = p.facility_id
     JOIN lgas l ON l.id = f.lga_id
     JOIN states s ON s.id = l.state_id
     LEFT JOIN LATERAL (
       SELECT step.role_code, step.step_order, step.due_days, step.level_code, step.name,
              coalesce(
                (SELECT max(pa.created_at) FROM plan_approval_actions pa WHERE pa.instance_id = i.id),
                i.started_at
              ) AS since
       FROM cqi_plan_versions v
       JOIN plan_approval_instances i ON i.plan_version_id = v.id AND i.status = 'pending'
       CROSS JOIN LATERAL (
         SELECT st ->> 'role_code' AS role_code,
                ${STEP_LEVEL_SQL('st')} AS level_code,
                st ->> 'name' AS name,
                (st ->> 'step_order')::int AS step_order,
                coalesce((st ->> 'due_days')::int, 5) AS due_days
         FROM jsonb_array_elements(i.workflow_snapshot -> 'steps') st
         WHERE (st ->> 'step_order')::int = i.current_step
       ) step
       WHERE v.plan_id = p.id
       ORDER BY i.started_at DESC
       LIMIT 1
     ) stage ON true
     LEFT JOIN LATERAL (
       SELECT count(*)::int AS actions_count,
              count(*) FILTER (
                WHERE a.due_date < CURRENT_DATE AND a.status NOT IN ('completed', 'cancelled')
              )::int AS overdue_actions,
              round(avg(coalesce(acc.progress_percent, 0)))::int AS accepted_progress,
              coalesce(sum(pend.pending), 0)::int AS pending_validations
       FROM action_plans a
       LEFT JOIN LATERAL (
         SELECT u.progress_percent FROM action_updates u
         WHERE u.action_plan_id = a.id AND u.validation_status IN ('validated', 'self_reported')
         ORDER BY u.created_at DESC, u.id DESC LIMIT 1
       ) acc ON true
       LEFT JOIN LATERAL (
         SELECT count(*) AS pending FROM action_updates u
         WHERE u.action_plan_id = a.id AND u.validation_status = 'pending'
       ) pend ON true
       WHERE a.plan_id = p.id
     ) act ON true
     LEFT JOIN LATERAL (
       SELECT pa.comments, pa.created_at
       FROM cqi_plan_versions v
       JOIN plan_approval_instances i ON i.plan_version_id = v.id
       JOIN plan_approval_actions pa ON pa.instance_id = i.id AND pa.action = 'request_revision'
       WHERE v.plan_id = p.id AND p.approval_status = 'revision_required'
       ORDER BY pa.created_at DESC
       LIMIT 1
     ) ret ON true
     WHERE (
         $2::text IS NULL
         AND NOT p.is_example
         AND (${PLAN_VIEW_SQL} OR ${GON_SEEN_SQL})
       )
       OR (
         p.reference_no = $2::text
         AND (p.is_example OR ${PLAN_VIEW_SQL} OR ${GON_SEEN_SQL})
       )
     ORDER BY p.created_at DESC
     LIMIT 500`,
    [req.user.id, reference]
  );

  return res.json(rows);
}));

// =====================================================
// THE TRAINING EXAMPLE PLAN
// =====================================================

router.get('/example-plan', asyncRoute(async (_req, res) => {
  const r = await pool.query(
    'SELECT id, reference_no, title FROM cqi_plans WHERE is_example LIMIT 1'
  );
  if (!r.rowCount) return res.status(404).json({ error: 'The example plan is not set up yet.' });
  return res.json(r.rows[0]);
}));

// =====================================================
// GET SINGLE CQI PLAN BY ID
// =====================================================

router.get('/plans/:id', asyncRoute(async (req, res) => {
  if (!uuid.safeParse(req.params.id).success) {
    return res.status(400).json({
      error: 'Invalid CQI plan ID'
    });
  }

  const plan = await getPlan(req.params.id);

  if (!await checkPlanAccess(req, res, plan)) {
    return;
  }

  return res.status(200).json(plan);
}));

// =====================================================
// CREATE CQI PLAN
// =====================================================

router.post('/plans', asyncRoute(async (req, res) => {
  const p = z.object({
    facility_id: uuid,
    program_id: uuid.nullable().optional(),
    template_version_id: uuid.nullable().optional(),
    title: z.string().min(3).max(250),
    description: z.string().nullable().optional(),
    ...gapSourceFields,
    // Started from a "start a CQI project" recommendation.
    recommendation_id: uuid.nullable().optional(),
    // With a template: due dates and target dates are worked out from this day.
    start_date: dateField.nullable().optional()
  }).safeParse(req.body);

  if (!p.success) {
    return res.status(400).json(p.error.flatten());
  }

  // Only the facility's Facility CQI Focal Person creates plans.
  if (
    !await canAccessFacility(
      req.user.id,
      p.data.facility_id,
      { write: true }
    )
  ) {
    return res.status(403).json({
      error: 'Only the Facility CQI Focal Person for this facility can create a CQI plan.'
    });
  }

  const c = await pool.connect();

  try {
    await c.query('BEGIN');

    let template = null;

    if (p.data.template_version_id) {
      const t = await c.query(
        `SELECT v.content
         FROM cqi_template_versions v
         JOIN cqi_templates t ON t.id = v.template_id
         WHERE v.id = $1
           AND v.published_at IS NOT NULL
           AND t.is_active = true`,
        [p.data.template_version_id]
      );

      if (!t.rowCount) {
        await c.query('ROLLBACK');
        return res.status(400).json({
          error: 'That template is not published or is no longer in use. Choose another template or a custom plan.'
        });
      }

      template = planRowsFromTemplate(t.rows[0].content, { startDate: p.data.start_date ?? null });
      template.photo_spots = photoSpotsFromTemplate(t.rows[0].content);
    }

    const r = await c.query(
      `INSERT INTO cqi_plans
       (
         facility_id,
         program_id,
         template_version_id,
         title,
         description,
         created_by,
         gap_source,
         gap_source_note,
         photo_spots
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)
       RETURNING *`,
      [
        p.data.facility_id,
        p.data.program_id ?? null,
        p.data.template_version_id ?? null,
        p.data.title,
        p.data.description ?? null,
        req.user.id,
        p.data.recommendation_id ? 'recommendation' : p.data.gap_source ?? null,
        !p.data.recommendation_id && p.data.gap_source === 'other' ? (p.data.gap_source_note || null) : null,
        template?.photo_spots ? JSON.stringify(template.photo_spots) : null
      ]
    );

    const plan = r.rows[0];

    if (p.data.recommendation_id) {
      const problem = await linkPlanToRecommendation(c, {
        recommendationId: p.data.recommendation_id,
        plan,
        userId: req.user.id
      });
      if (problem) {
        await c.query('ROLLBACK');
        return res.status(400).json({ error: problem });
      }
      await c.query('UPDATE cqi_plans SET recommendation_id = $2 WHERE id = $1', [plan.id, p.data.recommendation_id]);
      plan.recommendation_id = p.data.recommendation_id;
    }
    const copied = { causes: 0, objectives: 0, activities: 0 };

    // Copy the template's suggested causes, objectives and activities as
    // editable drafts. Causes start unticked. Targets and due dates come from
    // the template and the start date; baselines and the real person in
    // charge are left for the facility.
    if (template) {
      const objectiveIds = new Map();
      const causeIds = new Map();

      for (const [index, cause] of template.causes.entries()) {
        const row = await c.query(
          `INSERT INTO cqi_root_causes (plan_id, category, statement, position, created_by)
           VALUES ($1, $2, $3, $4, $5)
           RETURNING id`,
          [plan.id, cause.category, cause.statement, index + 1, req.user.id]
        );
        causeIds.set(cause.key, row.rows[0].id);
        copied.causes += 1;
      }

      for (const o of template.objectives) {
        const row = await c.query(
          `INSERT INTO cqi_objectives (plan_id, statement, unit, relevance_rationale,
             numerator_definition, denominator_definition, data_source, target, target_date)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
           RETURNING id`,
          [plan.id, o.statement, o.unit, o.relevance_rationale,
            o.numerator_definition, o.denominator_definition, o.data_source, o.target, o.target_date]
        );
        objectiveIds.set(o.key, row.rows[0].id);
        copied.objectives += 1;
      }

      for (const a of template.activities) {
        const row = await c.query(
          `INSERT INTO action_plans (plan_id, objective_id, title, description, expected_output, frequency,
             suggested_owner, due_date)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
           RETURNING id`,
          [
            plan.id,
            a.objective_key ? objectiveIds.get(a.objective_key) ?? null : null,
            a.title,
            a.description,
            a.expected_output,
            a.frequency,
            a.suggested_owner,
            a.due_date
          ]
        );
        await setActionCauses(
          c,
          row.rows[0].id,
          plan.id,
          a.cause_keys.map((key) => causeIds.get(key)).filter(Boolean)
        );
        copied.activities += 1;
      }
    }

    await c.query('COMMIT');

    return res.status(201).json({ ...plan, copied_from_template: copied });
  } catch (err) {
    await c.query('ROLLBACK');
    throw err;
  } finally {
    c.release();
  }
}));

// =====================================================
// EDIT CQI PLAN
// =====================================================

router.put('/plans/:id', asyncRoute(async (req, res) => {
  if (!uuid.safeParse(req.params.id).success) {
    return res.sendStatus(400);
  }

  const p = z.object({
    title: z.string().min(3).max(250),
    description: z.string().nullable().optional(),
    ...gapSourceFields
  }).safeParse(req.body);

  if (!p.success) {
    return res.status(400).json(p.error.flatten());
  }

  const plan = await getPlan(req.params.id);

  if (!await checkPlanAccess(req, res, plan, true)) {
    return;
  }

  // How the gap was found is only changed when it is sent.
  const sendsGapSource = Object.hasOwn(p.data, 'gap_source');
  const gapSource = sendsGapSource ? p.data.gap_source ?? null : plan.gap_source;
  const gapNote = gapSource === 'other'
    ? (sendsGapSource ? p.data.gap_source_note || null : plan.gap_source_note)
    : null;

  const r = await pool.query(
    `UPDATE cqi_plans
     SET title = $1,
         description = $2,
         gap_source = $4,
         gap_source_note = $5,
         updated_at = now()
     WHERE id = $3
       AND approval_status IN ('draft', 'revision_required')
     RETURNING *`,
    [
      p.data.title,
      p.data.description ?? null,
      plan.id,
      gapSource,
      gapNote
    ]
  );

  if (!r.rowCount) {
    return res.status(409).json({
      error: 'Only draft or returned CQI plans can be edited.'
    });
  }

  return res.json(r.rows[0]);
}));

// =====================================================
// ROOT CAUSES (fishbone, requirements section 10.2)
// =====================================================

async function listRootCauses(planId, problem, client = pool) {
  const r = await client.query(
    `SELECT rc.id, rc.plan_id, rc.category, rc.statement, rc.gap_note,
            rc.is_priority, rc.position, rc.created_at, rc.updated_at,
            coalesce(
              (SELECT array_agg(arc.action_plan_id ORDER BY a.created_at, a.id)
               FROM action_root_causes arc
               JOIN action_plans a ON a.id = arc.action_plan_id
               WHERE arc.root_cause_id = rc.id),
              '{}'
            ) AS action_ids
     FROM cqi_root_causes rc
     WHERE rc.plan_id = $1
     ORDER BY rc.position, rc.created_at, rc.id`,
    [planId]
  );
  const codes = causeCodes(r.rows);
  return r.rows.map((row) => ({
    ...row,
    code: codes.get(String(row.id)),
    repeats_problem: repeatsProblem(row.statement, problem)
  }));
}

async function getRootCause(id, client = pool) {
  const r = await client.query('SELECT * FROM cqi_root_causes WHERE id = $1', [id]);
  return r.rows[0] || null;
}

router.get('/plans/:id/root-causes', asyncRoute(async (req, res) => {
  if (!uuid.safeParse(req.params.id).success) return res.sendStatus(400);
  const plan = await getPlan(req.params.id);
  if (!await checkPlanAccess(req, res, plan)) return;
  return res.json(await listRootCauses(plan.id, plan.description));
}));

router.post('/plans/:id/root-causes', asyncRoute(async (req, res) => {
  if (!uuid.safeParse(req.params.id).success) return res.sendStatus(400);
  const p = rootCauseSchema.safeParse(req.body);
  if (!p.success) return res.status(400).json(p.error.flatten());

  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const plan = await getPlan(req.params.id, c, true);
    if (!await checkPlanAccess(req, res, plan, true)) {
      await c.query('ROLLBACK');
      return;
    }
    const r = await c.query(
      `INSERT INTO cqi_root_causes (plan_id, category, statement, gap_note, is_priority, position, created_by)
       VALUES ($1, $2, $3, $4, $5,
         (SELECT coalesce(max(position), 0) + 1 FROM cqi_root_causes WHERE plan_id = $1), $6)
       RETURNING id`,
      [plan.id, p.data.category, p.data.statement, p.data.gap_note || null, p.data.is_priority, req.user.id]
    );
    await c.query('UPDATE cqi_plans SET updated_at = now() WHERE id = $1', [plan.id]);
    await c.query('COMMIT');
    const causes = await listRootCauses(plan.id, plan.description);
    return res.status(201).json({
      message: 'Root cause added.',
      cause: causes.find((cause) => cause.id === r.rows[0].id)
    });
  } catch (err) {
    await c.query('ROLLBACK');
    throw err;
  } finally {
    c.release();
  }
}));

router.put('/root-causes/:id', asyncRoute(async (req, res) => {
  if (!uuid.safeParse(req.params.id).success) return res.sendStatus(400);
  const p = rootCauseSchema.safeParse(req.body);
  if (!p.success) return res.status(400).json(p.error.flatten());

  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const existing = await getRootCause(req.params.id, c);
    if (!existing) {
      await c.query('ROLLBACK');
      return res.sendStatus(404);
    }
    const plan = await getPlan(existing.plan_id, c, true);
    if (!await checkPlanAccess(req, res, plan, true)) {
      await c.query('ROLLBACK');
      return;
    }
    await c.query(
      `UPDATE cqi_root_causes
       SET category = $2, statement = $3, gap_note = $4, is_priority = $5, updated_at = now()
       WHERE id = $1`,
      [existing.id, p.data.category, p.data.statement, p.data.gap_note || null, p.data.is_priority]
    );
    await c.query('UPDATE cqi_plans SET updated_at = now() WHERE id = $1', [plan.id]);
    await c.query('COMMIT');
    const causes = await listRootCauses(plan.id, plan.description);
    return res.json({ message: 'Root cause saved.', cause: causes.find((cause) => cause.id === existing.id) });
  } catch (err) {
    await c.query('ROLLBACK');
    throw err;
  } finally {
    c.release();
  }
}));

// Deleting a cause also removes its links to activities; the activities stay.
router.delete('/root-causes/:id', asyncRoute(async (req, res) => {
  if (!uuid.safeParse(req.params.id).success) return res.sendStatus(400);

  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const existing = await getRootCause(req.params.id, c);
    if (!existing) {
      await c.query('ROLLBACK');
      return res.sendStatus(404);
    }
    const plan = await getPlan(existing.plan_id, c, true);
    if (!await checkPlanAccess(req, res, plan, true)) {
      await c.query('ROLLBACK');
      return;
    }
    const links = await c.query('SELECT count(*)::int AS n FROM action_root_causes WHERE root_cause_id = $1', [existing.id]);
    await c.query('DELETE FROM cqi_root_causes WHERE id = $1', [existing.id]);
    await c.query('UPDATE cqi_plans SET updated_at = now() WHERE id = $1', [plan.id]);
    await c.query(
      `INSERT INTO audit_logs (actor_id, event_code, entity_type, entity_id, metadata)
       VALUES ($1, 'cqi.root_cause.deleted', 'cqi_plan', $2, $3::jsonb)`,
      [req.user.id, plan.id, JSON.stringify({ statement: existing.statement, linked_activities: links.rows[0].n })]
    );
    await c.query('COMMIT');
    return res.json({ message: 'Root cause deleted.' });
  } catch (err) {
    await c.query('ROLLBACK');
    throw err;
  } finally {
    c.release();
  }
}));

// =====================================================
// SAVED SMART OBJECTIVES
// =====================================================

router.get(
  '/plans/:id/objectives',
  asyncRoute(async (req, res) => {
    if (!uuid.safeParse(req.params.id).success) {
      return res.sendStatus(400);
    }

    const plan = await getPlan(req.params.id);

    if (!await checkPlanAccess(req, res, plan)) {
      return;
    }

    const r = await pool.query(
      `SELECT
         id,
         plan_id,
         statement,
         baseline,
         target,
         unit,
         to_char(target_date, 'YYYY-MM-DD')
           AS target_date,
         feasibility_evidence,
         relevance_rationale,
         numerator_definition,
         denominator_definition,
         data_source
       FROM cqi_objectives
       WHERE plan_id = $1
       ORDER BY target_date ASC NULLS LAST, id`,
      [plan.id]
    );

    const baselines = await baselineRecords(pool, plan.id);
    return res.json(r.rows.map((row) => ({
      ...row,
      smart_review: reviewStoredObjective(row),
      baseline_record: baselines.get(String(row.id)) || null
    })));
  })
);

// Saves the baseline sent with an objective and makes the objective's
// baseline the value worked out from it. Returns the response body.
async function withBaseline(client, userId, row, plan, o) {
  let objective = row;
  if (o.baseline_record) {
    const value = await saveObjectiveBaseline(client, userId, row, plan, o.baseline_record);
    objective = (await client.query(
      `UPDATE cqi_objectives SET baseline = $2 WHERE id = $1
       RETURNING *, to_char(target_date, 'YYYY-MM-DD') AS target_date`,
      [row.id, value]
    )).rows[0];
  }
  const record = (await baselineRecords(client, plan.id)).get(String(row.id)) || null;
  return { objective: { ...objective, baseline_record: record }, smart_review: reviewStoredObjective(objective) };
}

// =====================================================
// CREATE SMART OBJECTIVE
// =====================================================

router.post(
  '/plans/:id/objectives',
  asyncRoute(async (req, res) => {
    if (!uuid.safeParse(req.params.id).success) {
      return res.sendStatus(400);
    }

    const p = objective.safeParse(req.body);

    if (!p.success) {
      return res.status(400).json(p.error.flatten());
    }

    const c = await pool.connect();

    try {
      await c.query('BEGIN');

      const plan = await getPlan(req.params.id, c, true);

      if (!await checkPlanAccess(req, res, plan, true)) {
        await c.query('ROLLBACK');
        return;
      }

      const o = p.data;

      const r = await c.query(
        `INSERT INTO cqi_objectives
         (
           plan_id,
           statement,
           baseline,
           target,
           unit,
           target_date,
           feasibility_evidence,
           relevance_rationale,
           numerator_definition,
           denominator_definition,
           data_source
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         RETURNING *,
           to_char(target_date, 'YYYY-MM-DD')
             AS target_date`,
        [
          plan.id,
          o.statement,
          o.baseline ?? null,
          o.target ?? null,
          o.unit ?? null,
          o.target_date ?? null,
          o.feasibility_evidence ?? null,
          o.relevance_rationale ?? null,
          o.numerator_definition || null,
          o.denominator_definition || null,
          o.data_source || null
        ]
      );

      const saved = await withBaseline(c, req.user.id, r.rows[0], plan, o);
      await c.query('COMMIT');

      return res.status(201).json(saved);
    } catch (err) {
      await c.query('ROLLBACK');

      if (err instanceof BaselineError) return res.status(err.status).json({ error: err.message, problems: err.problems });
      if (handleDuplicate(err, res)) return;

      throw err;
    } finally {
      c.release();
    }
  })
);

// =====================================================
// EDIT SMART OBJECTIVE
// =====================================================

router.put(
  '/objectives/:id',
  asyncRoute(async (req, res) => {
    if (!uuid.safeParse(req.params.id).success) {
      return res.sendStatus(400);
    }

    const p = objective.safeParse(req.body);

    if (!p.success) {
      return res.status(400).json(p.error.flatten());
    }

    const c = await pool.connect();

    try {
      await c.query('BEGIN');

      const found = await c.query(
        `SELECT plan_id
         FROM cqi_objectives
         WHERE id = $1`,
        [req.params.id]
      );

      if (!found.rowCount) {
        await c.query('ROLLBACK');
        return res.sendStatus(404);
      }

      const plan = await getPlan(
        found.rows[0].plan_id,
        c,
        true
      );

      if (!await checkPlanAccess(req, res, plan, true)) {
        await c.query('ROLLBACK');
        return;
      }

      const o = p.data;

      const r = await c.query(
        `UPDATE cqi_objectives
         SET statement = $1,
             baseline = $2,
             target = $3,
             unit = $4,
             target_date = $5,
             feasibility_evidence = $6,
             relevance_rationale = $7,
             numerator_definition = CASE WHEN $10 THEN $11 ELSE numerator_definition END,
             denominator_definition = CASE WHEN $12 THEN $13 ELSE denominator_definition END,
             data_source = CASE WHEN $14 THEN $15 ELSE data_source END
         WHERE id = $8
           AND plan_id = $9
         RETURNING *,
           to_char(target_date, 'YYYY-MM-DD')
             AS target_date`,
        [
          o.statement,
          o.baseline ?? null,
          o.target ?? null,
          o.unit ?? null,
          o.target_date ?? null,
          o.feasibility_evidence ?? null,
          o.relevance_rationale ?? null,
          req.params.id,
          plan.id,
          o.numerator_definition !== undefined, o.numerator_definition || null,
          o.denominator_definition !== undefined, o.denominator_definition || null,
          o.data_source !== undefined, o.data_source || null
        ]
      );

      if (!r.rowCount) {
        await c.query('ROLLBACK');
        return res.sendStatus(404);
      }

      const saved = await withBaseline(c, req.user.id, r.rows[0], plan, o);
      await c.query('COMMIT');

      return res.json(saved);
    } catch (err) {
      await c.query('ROLLBACK');

      if (err instanceof BaselineError) return res.status(err.status).json({ error: err.message, problems: err.problems });
      if (handleDuplicate(err, res)) return;

      throw err;
    } finally {
      c.release();
    }
  })
);

// =====================================================
// ELIGIBLE ACTIVITY ASSIGNEES
// =====================================================

async function eligibleAssignees(planId, client = pool) {
  const result = await client.query(`
    SELECT DISTINCT u.id, u.full_name
    FROM cqi_plans p
    JOIN user_role_assignments ura
      ON ura.scope_type = 'facility'
      AND ura.facility_id = p.facility_id
    JOIN roles r ON r.id = ura.role_id
    JOIN users u ON u.id = ura.user_id
    WHERE p.id = $1
      AND u.is_active = true
      AND r.code IN ('facility_focal', 'facility_team_member')
    ORDER BY u.full_name, u.id
  `, [planId]);

  return result.rows;
}
router.get('/plans/:id/assignees', asyncRoute(async (req, res) => {
  if (!uuid.safeParse(req.params.id).success) {
    return res.sendStatus(400);
  }

  const plan = await getPlan(req.params.id);

  if (!await checkPlanAccess(req, res, plan)) {
    return;
  }

  return res.json(await eligibleAssignees(plan.id));
}));

async function assigneeIsEligible(assignedTo, planId, client) {
  if (!assignedTo) return true;

  const users = await eligibleAssignees(planId, client);

  return users.some(user => user.id === assignedTo);
}

// =====================================================
// ACTION PLANS: GET ACTIVITIES FOR A CQI PLAN
// =====================================================

router.get(
  '/plans/:id/actions',
  asyncRoute(async (req, res) => {
    if (!uuid.safeParse(req.params.id).success) {
      return res.sendStatus(400);
    }

    const plan = await getPlan(req.params.id);

    if (!await checkPlanAccess(req, res, plan)) {
      return;
    }

    const r = await pool.query(
      `SELECT
         a.id,
         a.reference_no,
         a.plan_id,
         a.objective_id,
         a.title,
         a.description,
         a.assigned_to,
         to_char(a.due_date, 'YYYY-MM-DD')
           AS due_date,
         a.status,
         a.created_at,
         a.expected_output,
         a.frequency,
         a.suggested_owner,
         coalesce(
           (SELECT array_agg(arc.root_cause_id ORDER BY rc.position, rc.created_at)
            FROM action_root_causes arc
            JOIN cqi_root_causes rc ON rc.id = arc.root_cause_id
            WHERE arc.action_plan_id = a.id),
           '{}'
         ) AS root_cause_ids,
         o.statement AS objective_statement,
         latest.progress_percent,
         latest.notes AS latest_progress_notes,
         latest.created_at AS last_progress_at,
         latest.validation_status AS latest_progress_validation_status,
         accepted.progress_percent AS validated_progress_percent,
         accepted.validation_status AS accepted_validation_status,
         pending.progress_percent AS pending_progress_percent,
         pending.id AS pending_update_id,
         pending.notes AS pending_notes,
         pending.created_at AS pending_at,
         pending.reported_by_name AS pending_reported_by_name,
         pending.updated_by AS pending_reported_by,
         owner.full_name AS assigned_to_name
       FROM action_plans a
       LEFT JOIN users owner
         ON owner.id = a.assigned_to
       LEFT JOIN cqi_objectives o
         ON o.id = a.objective_id
       LEFT JOIN LATERAL (
         SELECT
           u.progress_percent,
            u.notes,
            u.created_at,
            u.validation_status
         FROM action_updates u
         WHERE u.action_plan_id = a.id
         ORDER BY u.created_at DESC, u.id DESC
         LIMIT 1
       ) latest ON true
       LEFT JOIN LATERAL (
         SELECT u.progress_percent, u.validation_status
         FROM action_updates u
         WHERE u.action_plan_id = a.id
           AND u.validation_status IN ('validated', 'self_reported')
         ORDER BY u.created_at DESC, u.id DESC
         LIMIT 1
       ) accepted ON true
       LEFT JOIN LATERAL (
         SELECT u.id, u.progress_percent, u.notes, u.created_at, u.updated_by, reporter.full_name AS reported_by_name
         FROM action_updates u
         LEFT JOIN users reporter ON reporter.id = u.updated_by
         WHERE u.action_plan_id = a.id
           AND u.validation_status = 'pending'
         ORDER BY u.created_at DESC, u.id DESC
         LIMIT 1
       ) pending ON true
       WHERE a.plan_id = $1
       ORDER BY
         a.due_date ASC NULLS LAST,
         a.created_at DESC`,
      [plan.id]
    );

    return res.json(r.rows);
  })
);

// =====================================================
// ACTION PLANS: CREATE ACTIVITY
// =====================================================

router.post(
  '/plans/:id/actions',
  asyncRoute(async (req, res) => {
    if (!uuid.safeParse(req.params.id).success) {
      return res.sendStatus(400);
    }

    const p = actionSchema.safeParse(req.body);

    if (!p.success) {
      return res.status(400).json(p.error.flatten());
    }

    const c = await pool.connect();

    try {
      await c.query('BEGIN');

      const plan = await getPlan(req.params.id, c, true);

      if (!await checkPlanAccess(req, res, plan, true)) {
        await c.query('ROLLBACK');
        return;
      }

      const a = p.data;

      if (
        !await objectiveBelongsToPlan(
          a.objective_id,
          plan.id,
          c
        )
      ) {
        await c.query('ROLLBACK');

        return res.status(400).json({
          error:
            'The selected SMART objective does not belong to this CQI plan.'
        });
      }

      if (!await assigneeIsEligible(a.assigned_to, plan.id, c)) {
        await c.query('ROLLBACK');

        return res.status(400).json({
          error:
            'Select an active user assigned to this facility or its supervising area.'
        });
      }

      if (!await causesBelongToPlan(a.root_cause_ids, plan.id, c)) {
        await c.query('ROLLBACK');
        return res.status(400).json({ error: 'One of the selected root causes does not belong to this CQI plan.' });
      }

      const r = await c.query(
        `INSERT INTO action_plans
         (
           plan_id,
           objective_id,
           title,
           description,
           assigned_to,
           due_date,
           status,
           expected_output,
           frequency
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING *,
           to_char(due_date, 'YYYY-MM-DD')
             AS due_date`,
        [
          plan.id,
          a.objective_id ?? null,
          a.title,
          a.description ?? null,
          a.assigned_to ?? null,
          a.due_date ?? null,
          a.status,
          a.expected_output || null,
          a.frequency ?? null
        ]
      );

      await setActionCauses(c, r.rows[0].id, plan.id, a.root_cause_ids);
      await tellAssignee(c, r.rows[0], plan, req.user.id);

      await c.query('COMMIT');

      return res.status(201).json({
        message: 'Improvement activity created successfully.',
        action: r.rows[0]
      });
    } catch (err) {
      await c.query('ROLLBACK');

      if (handleActionDatabaseError(err, res)) return;

      throw err;
    } finally {
      c.release();
    }
  })
);

// =====================================================
// ACTION PLANS: EDIT ACTIVITY
// =====================================================

router.put(
  '/actions/:id',
  asyncRoute(async (req, res) => {
    if (!uuid.safeParse(req.params.id).success) {
      return res.sendStatus(400);
    }

    const p = actionSchema.safeParse(req.body);

    if (!p.success) {
      return res.status(400).json(p.error.flatten());
    }

    const c = await pool.connect();

    try {
      await c.query('BEGIN');

      const existing = await getAction(req.params.id, c);

      if (!existing) {
        await c.query('ROLLBACK');
        return res.sendStatus(404);
      }

      const plan = await getPlan(
        existing.plan_id,
        c,
        true
      );

      if (!await checkPlanAccess(req, res, plan, true)) {
        await c.query('ROLLBACK');
        return;
      }

      const a = p.data;

      if (
        !await objectiveBelongsToPlan(
          a.objective_id,
          plan.id,
          c
        )
      ) {
        await c.query('ROLLBACK');

        return res.status(400).json({
          error:
            'The selected SMART objective does not belong to this CQI plan.'
        });
      }

      if (!await assigneeIsEligible(a.assigned_to, plan.id, c)) {
        await c.query('ROLLBACK');

        return res.status(400).json({
          error:
            'Select an active user assigned to this facility or its supervising area.'
        });
      }

      if (!await causesBelongToPlan(a.root_cause_ids, plan.id, c)) {
        await c.query('ROLLBACK');
        return res.status(400).json({ error: 'One of the selected root causes does not belong to this CQI plan.' });
      }

      // Expected output and how often are kept when an older screen leaves them out.
      const r = await c.query(
        `UPDATE action_plans
         SET
           objective_id = $1,
           title = $2,
           description = $3,
           assigned_to = $4,
           due_date = $5,
           status = $6,
           expected_output = CASE WHEN $9 THEN $10 ELSE expected_output END,
           frequency = CASE WHEN $11 THEN $12 ELSE frequency END
         WHERE id = $7
           AND plan_id = $8
         RETURNING *,
           to_char(due_date, 'YYYY-MM-DD')
             AS due_date`,
        [
          a.objective_id ?? null,
          a.title,
          a.description ?? null,
          a.assigned_to ?? null,
          a.due_date ?? null,
          a.status,
          req.params.id,
          plan.id,
          Object.hasOwn(a, 'expected_output'),
          a.expected_output || null,
          Object.hasOwn(a, 'frequency'),
          a.frequency ?? null
        ]
      );

      if (!r.rowCount) {
        await c.query('ROLLBACK');
        return res.sendStatus(404);
      }

      if (a.root_cause_ids) {
        await setActionCauses(c, req.params.id, plan.id, a.root_cause_ids);
      }
      await tellAssignee(c, r.rows[0], plan, req.user.id, existing.assigned_to);

      await c.query('COMMIT');

      return res.json({
        message: 'Improvement activity updated successfully.',
        action: r.rows[0]
      });
    } catch (err) {
      await c.query('ROLLBACK');

      if (handleActionDatabaseError(err, res)) return;

      throw err;
    } finally {
      c.release();
    }
  })
);

// =====================================================
// ACTION PLANS: VIEW PROGRESS HISTORY
// =====================================================

router.get(
  '/actions/:id/updates',
  asyncRoute(async (req, res) => {
    if (!uuid.safeParse(req.params.id).success) {
      return res.sendStatus(400);
    }

    const action = await getAction(req.params.id);

    if (!action) {
      return res.sendStatus(404);
    }

    const plan = await getPlan(action.plan_id);

    if (!await checkPlanAccess(req, res, plan)) {
      return;
    }

    const updates = await getActionUpdates(action.id);

    return res.json(updates);
  })
);

// =====================================================
// ACTION PLANS: RECORD PROGRESS
// =====================================================

router.post(
  '/actions/:id/updates',
  asyncRoute(async (req, res) => {
    if (!uuid.safeParse(req.params.id).success) {
      return res.sendStatus(400);
    }

    const p = progressSchema.safeParse(req.body);

    if (!p.success) {
      return res.status(400).json(p.error.flatten());
    }

    const c = await pool.connect();

    try {
      await c.query('BEGIN');

      const existing = await getAction(req.params.id, c, true);

      if (!existing) {
        await c.query('ROLLBACK');
        return res.sendStatus(404);
      }

      const plan = await getPlan(
        existing.plan_id,
        c,
        true
      );

      const u = p.data;
      const roles = await rolesFor(req.user.id);

      const hasFacilityRole = code => roles.some(role =>
        role.code === code &&
        role.scope_type === 'facility' &&
        role.facility_id === plan.facility_id
      );

      const isTeamMember = hasFacilityRole('facility_team_member');
      const isFacilityFocal = hasFacilityRole('facility_focal');

      const isAssignedTeamMember =
        isTeamMember &&
        !isFacilityFocal &&
        existing.assigned_to === req.user.id;

      // Progress reporting is not plan editing, so use the read check here
      // and decide who may report from the facility role instead.
      if (!await checkPlanAccess(req, res, plan)) {
        await c.query('ROLLBACK');
        return;
      }

      if (!isFacilityFocal && !isAssignedTeamMember) {
        await c.query('ROLLBACK');
        return res.status(403).json({
          error: 'Only the Facility CQI Focal Person or the assigned Team Member can record progress.'
        });
      }

      if (!PROGRESS_REPORTING_STATUSES.includes(plan.approval_status)) {
        await c.query('ROLLBACK');
        return res.status(409).json({
          error: 'Progress can only be recorded after the plan is approved.'
        });
      }

      if (['completed', 'closed'].includes(plan.implementation_status)) {
        await c.query('ROLLBACK');
        return res.status(409).json({
          error: 'This plan is completed. Progress can no longer be recorded.'
        });
      }

      const problem = progressProblem(u.progress_percent, await acceptedPercent(c, existing.id));
      if (problem) {
        await c.query('ROLLBACK');
        return res.status(400).json({ error: problem });
      }

      if (isAssignedTeamMember) {
        const waiting = await c.query(
          `SELECT 1 FROM action_updates WHERE action_plan_id = $1 AND updated_by = $2 AND validation_status = 'pending'`,
          [existing.id, req.user.id]
        );
        if (waiting.rowCount) {
          await c.query('ROLLBACK');
          return res.status(409).json({
            error: 'Your last report on this activity is still waiting for the Focal Person. Change that report instead of sending a new one.'
          });
        }
      }

      const r = await c.query(
        `INSERT INTO action_updates
         (
           action_plan_id,
           updated_by,
           progress_percent,
           notes,
           validation_status
         )
         VALUES ($1, $2, $3, $4, $5)
         RETURNING *`,
         [
           existing.id,
           req.user.id,
           u.progress_percent,
           u.notes ?? null,
           isAssignedTeamMember ? 'pending' : 'self_reported'
         ]
      );

      // The Focal Person's own report counts at once, so the status follows it.
      const updatedAction = isAssignedTeamMember
        ? null
        : await followProgress(c, existing, u.progress_percent, req.user.id);

      // A team member's report waits for the Focal Person.
      if (isAssignedTeamMember) {
        const focals = await c.query(
          `SELECT DISTINCT a.user_id FROM user_role_assignments a JOIN roles r ON r.id = a.role_id
             JOIN users u ON u.id = a.user_id AND u.is_active = true
            WHERE r.code = 'facility_focal' AND a.facility_id = $1 AND a.user_id <> $2`,
          [plan.facility_id, req.user.id]);
        for (const f of focals.rows) {
          await notify(c, f.user_id, 'cqi.progress.waiting', `Progress to validate: ${plan.reference_no}`,
            `${req.user.full_name ?? 'A team member'} reported ${u.progress_percent}% on "${existing.title}".`,
            `/plans/${encodeURIComponent(plan.reference_no)}/progress`);
        }
      }

      await c.query('COMMIT');

      return res.status(201).json({
        message: 'Activity progress recorded successfully.',
        update: r.rows[0],
        action: updatedAction
      });
    } catch (err) {
      await c.query('ROLLBACK');

      if (handleActionDatabaseError(err, res)) return;

      throw err;
    } finally {
      c.release();
    }
  })
);

// =====================================================
// ACTION PLANS: CHANGE OR WITHDRAW A WAITING REPORT
// =====================================================
// The person who sent a report may correct or withdraw it while it is still
// waiting for the Focal Person. Once validated or returned it is locked, so
// the history shows what was accepted. A waiting report never counted, so
// withdrawing it removes it, with an audit entry.

// Loads a waiting report for its author, or answers the request and returns null.
async function ownWaitingReport(client, req, res) {
  if (!uuid.safeParse(req.params.id).success || !uuid.safeParse(req.params.updateId).success) {
    res.sendStatus(400);
    return null;
  }
  const row = (await client.query(
    `SELECT u.*, p.approval_status, p.implementation_status, p.reference_no, a.plan_id, a.title
     FROM action_updates u
     JOIN action_plans a ON a.id = u.action_plan_id
     JOIN cqi_plans p ON p.id = a.plan_id
     WHERE u.id = $1 AND u.action_plan_id = $2
     FOR UPDATE OF u`,
    [req.params.updateId, req.params.id]
  )).rows[0];
  if (!row) { res.sendStatus(404); return null; }
  if (String(row.updated_by) !== String(req.user.id)) {
    res.status(403).json({ error: 'Only the person who sent a report can change or withdraw it.' });
    return null;
  }
  if (row.validation_status !== 'pending') {
    res.status(409).json({
      error: row.validation_status === 'returned'
        ? 'This report was returned. Send a new report with the corrections instead.'
        : 'This report has been accepted, so it can no longer be changed.'
    });
    return null;
  }
  if (row.approval_status !== 'approved' || ['completed', 'closed'].includes(row.implementation_status)) {
    res.status(409).json({ error: 'Progress can only be changed while the plan is being carried out.' });
    return null;
  }
  return row;
}

router.put(
  '/actions/:id/updates/:updateId',
  asyncRoute(async (req, res) => {
    const p = progressSchema.safeParse(req.body);
    if (!p.success) return res.status(400).json(p.error.flatten());
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      const report = await ownWaitingReport(c, req, res);
      if (!report) { await c.query('ROLLBACK'); return; }
      const problem = progressProblem(p.data.progress_percent, await acceptedPercent(c, report.action_plan_id));
      if (problem) { await c.query('ROLLBACK'); return res.status(400).json({ error: problem }); }
      const r = await c.query(
        `UPDATE action_updates SET progress_percent = $2, notes = $3 WHERE id = $1 RETURNING *`,
        [report.id, p.data.progress_percent, p.data.notes ?? null]
      );
      await audit(c, req.user.id, 'cqi.progress.changed', 'action_update', report.id,
        { plan_id: report.plan_id, action_plan_id: report.action_plan_id, was: report.progress_percent, now: p.data.progress_percent });
      await c.query('COMMIT');
      return res.json({ message: 'Report changed. It is still waiting for the Focal Person.', update: r.rows[0] });
    } catch (err) {
      await c.query('ROLLBACK');
      throw err;
    } finally {
      c.release();
    }
  })
);

router.delete(
  '/actions/:id/updates/:updateId',
  asyncRoute(async (req, res) => {
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      const report = await ownWaitingReport(c, req, res);
      if (!report) { await c.query('ROLLBACK'); return; }
      await c.query('DELETE FROM action_updates WHERE id = $1', [report.id]);
      await audit(c, req.user.id, 'cqi.progress.withdrawn', 'action_update', report.id,
        { plan_id: report.plan_id, action_plan_id: report.action_plan_id, progress_percent: report.progress_percent });
      await c.query('COMMIT');
      return res.json({ message: 'Report withdrawn.' });
    } catch (err) {
      await c.query('ROLLBACK');
      throw err;
    } finally {
      c.release();
    }
  })
);

// =====================================================
// ACTION PLANS: CHANGE STATUS (Focal Person)
// =====================================================

router.patch(
  '/actions/:id/status',
  asyncRoute(async (req, res) => {
    if (!uuid.safeParse(req.params.id).success) return res.sendStatus(400);
    const p = statusSchema.safeParse(req.body);
    if (!p.success) return res.status(400).json({ error: 'Choose a status.' });
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      const action = await getAction(req.params.id, c, true);
      if (!action) { await c.query('ROLLBACK'); return res.sendStatus(404); }
      const plan = await getPlan(action.plan_id, c);
      if (!await checkPlanAccess(req, res, plan)) { await c.query('ROLLBACK'); return; }
      const roles = await rolesFor(req.user.id);
      const isFocal = roles.some((r) => r.code === 'facility_focal' && r.scope_type === 'facility' && r.facility_id === plan.facility_id);
      if (!isFocal) {
        await c.query('ROLLBACK');
        return res.status(403).json({ error: 'Only the Facility CQI Focal Person can change an activity status.' });
      }
      if (!PROGRESS_REPORTING_STATUSES.includes(plan.approval_status) || ['completed', 'closed'].includes(plan.implementation_status)) {
        await c.query('ROLLBACK');
        return res.status(409).json({ error: 'An activity status can only be changed while the plan is being carried out.' });
      }
      const status = p.data.status;
      if (status === action.status) {
        await c.query('ROLLBACK');
        return res.json({ message: 'No change.', action });
      }
      const row = (await c.query('UPDATE action_plans SET status = $2 WHERE id = $1 RETURNING *', [action.id, status])).rows[0];
      await audit(c, req.user.id, 'cqi.action.status_changed', 'action_plan', action.id,
        { plan_id: action.plan_id, from: action.status, to: status, reason: 'focal' });
      await c.query('COMMIT');
      return res.json({ message: 'Status changed.', action: row });
    } catch (err) {
      await c.query('ROLLBACK');
      throw err;
    } finally {
      c.release();
    }
  })
);

// =====================================================
// ACTION PLANS: REVIEW TEAM MEMBER PROGRESS
// =====================================================

router.patch(
  '/actions/:id/updates/:updateId/review',
  asyncRoute(async (req, res) => {
    if (
      !uuid.safeParse(req.params.id).success ||
      !uuid.safeParse(req.params.updateId).success
    ) {
      return res.sendStatus(400);
    }

    const parsed = progressReviewSchema.safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json(parsed.error.flatten());
    }

    const c = await pool.connect();

    try {
      await c.query('BEGIN');

      const action = await getAction(req.params.id, c);

      if (!action) {
        await c.query('ROLLBACK');
        return res.sendStatus(404);
      }

      const roles = await rolesFor(req.user.id);

      const isFacilityFocal = roles.some(role =>
        role.code === 'facility_focal' &&
        role.scope_type === 'facility' &&
        role.facility_id === action.facility_id
      );

      if (!isFacilityFocal) {
        await c.query('ROLLBACK');
        return res.status(403).json({
          error: 'Only the Facility CQI Focal Person can review progress.'
        });
      }

      const updateResult = await c.query(
        `SELECT *
         FROM action_updates
         WHERE id = $1 AND action_plan_id = $2
         FOR UPDATE`,
        [req.params.updateId, action.id]
      );

      if (!updateResult.rowCount) {
        await c.query('ROLLBACK');
        return res.sendStatus(404);
      }

      const update = updateResult.rows[0];

      if (update.updated_by === req.user.id) {
        await c.query('ROLLBACK');
        return res.status(403).json({
          error: 'You cannot review your own progress submission.'
        });
      }

      if (update.validation_status !== 'pending') {
        await c.query('ROLLBACK');
        return res.status(409).json({
          error: 'Only pending progress submissions can be reviewed.'
        });
      }

      const { validation_status, review_notes } = parsed.data;

      const result = await c.query(
        `UPDATE action_updates
         SET validation_status = $1,
             reviewed_by = $2,
             reviewed_at = NOW(),
             review_notes = $3
         WHERE id = $4
           AND action_plan_id = $5
           AND validation_status = 'pending'
         RETURNING *`,
        [
          validation_status,
          req.user.id,
          review_notes ?? null,
          update.id,
          action.id
        ]
      );

      if (!result.rowCount) {
        await c.query('ROLLBACK');
        return res.status(409).json({
          error: 'This progress submission has already been reviewed.'
        });
      }

      const ok = validation_status === 'validated';
      // A validated report counts, so the activity's status follows it.
      const updatedAction = ok ? await followProgress(c, action, update.progress_percent, req.user.id) : null;
      const ref = (await c.query('SELECT reference_no FROM cqi_plans WHERE id = $1', [action.plan_id])).rows[0].reference_no;
      await notify(c, update.updated_by, ok ? 'cqi.progress.validated' : 'cqi.progress.returned',
        `${ok ? 'Progress accepted' : 'Progress sent back'}: ${ref}`,
        ok ? `Your ${update.progress_percent}% report on "${action.title}" was accepted.`
           : `Your report on "${action.title}" was sent back: ${review_notes ?? ''}`.trim(),
        `/plans/${encodeURIComponent(ref)}/progress`);

      await c.query('COMMIT');

      return res.json({
        message: validation_status === 'validated'
          ? 'Progress validated successfully.'
          : 'Progress returned with feedback.',
        update: result.rows[0],
        action: updatedAction
      });
    } catch (err) {
      await c.query('ROLLBACK');
      throw err;
    } finally {
      c.release();
    }
  })
);
// =====================================================
// DELETE (draft and returned plans only)
// =====================================================
// Edit access (checkPlanAccess with write) already limits these to the plan's
// Focal Person while the plan is a draft or returned. Deleting never removes
// history: an objective with activities, or an activity with progress
// reports, is refused with a message saying what to do instead.

router.delete('/objectives/:id', asyncRoute(async (req, res) => {
  if (!uuid.safeParse(req.params.id).success) {
    return res.sendStatus(400);
  }

  const c = await pool.connect();

  try {
    await c.query('BEGIN');

    const found = await c.query('SELECT id, plan_id, statement FROM cqi_objectives WHERE id = $1', [req.params.id]);

    if (!found.rowCount) {
      await c.query('ROLLBACK');
      return res.sendStatus(404);
    }

    const plan = await getPlan(found.rows[0].plan_id, c, true);

    if (!await checkPlanAccess(req, res, plan, true)) {
      await c.query('ROLLBACK');
      return;
    }

    const linked = await c.query('SELECT count(*)::int AS n FROM action_plans WHERE objective_id = $1', [req.params.id]);

    if (linked.rows[0].n > 0) {
      await c.query('ROLLBACK');
      const n = linked.rows[0].n;
      return res.status(409).json({
        error: `This objective has ${n} ${n === 1 ? 'activity' : 'activities'}. Move ${n === 1 ? 'it' : 'them'} to another objective or delete ${n === 1 ? 'it' : 'them'} first.`
      });
    }

    await c.query('DELETE FROM cqi_objectives WHERE id = $1', [req.params.id]);
    await c.query(
      `INSERT INTO audit_logs(actor_id, event_code, entity_type, entity_id, metadata)
       VALUES ($1, 'cqi.objective.deleted', 'cqi_plan', $2, $3::jsonb)`,
      [req.user.id, plan.id, JSON.stringify({ objective_id: req.params.id, statement: found.rows[0].statement })]
    );
    await c.query('COMMIT');
    return res.sendStatus(204);
  } catch (err) {
    await c.query('ROLLBACK');
    throw err;
  } finally {
    c.release();
  }
}));

router.delete('/actions/:id', asyncRoute(async (req, res) => {
  if (!uuid.safeParse(req.params.id).success) {
    return res.sendStatus(400);
  }

  const c = await pool.connect();

  try {
    await c.query('BEGIN');

    const action = await getAction(req.params.id, c);

    if (!action) {
      await c.query('ROLLBACK');
      return res.sendStatus(404);
    }

    const plan = await getPlan(action.plan_id, c, true);

    if (!await checkPlanAccess(req, res, plan, true)) {
      await c.query('ROLLBACK');
      return;
    }

    const updates = await c.query('SELECT count(*)::int AS n FROM action_updates WHERE action_plan_id = $1', [action.id]);

    if (updates.rows[0].n > 0) {
      await c.query('ROLLBACK');
      return res.status(409).json({
        error: 'This activity has progress reports, so it cannot be deleted. Set its status to cancelled instead.'
      });
    }

    await c.query('DELETE FROM action_plans WHERE id = $1', [action.id]);
    await c.query(
      `INSERT INTO audit_logs(actor_id, event_code, entity_type, entity_id, metadata)
       VALUES ($1, 'cqi.action.deleted', 'cqi_plan', $2, $3::jsonb)`,
      [req.user.id, plan.id, JSON.stringify({ action_id: action.id, reference_no: action.reference_no, title: action.title })]
    );
    await c.query('COMMIT');
    return res.sendStatus(204);
  } catch (err) {
    await c.query('ROLLBACK');
    throw err;
  } finally {
    c.release();
  }
}));

export default router;
