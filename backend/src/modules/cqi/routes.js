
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
import { PLAN_VIEW_SQL, GON_REVIEW_SQL } from '../shared/permissions.js';
import { smartReview } from './smart.js';
import { reviewStoredObjective } from './checklist.js';
import { aiConfig, aiSmartReview, AiUnavailableError, takeAiQuota } from './smartAi.js';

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
  relevance_rationale: z.string().nullable().optional()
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
  status: z.enum(actionStatuses).default('pending')
});

const progressSchema = z.object({
  progress_percent: z.number().int().min(0).max(100),
  notes: z.string().max(5000).nullable().optional(),
  status: z.enum(actionStatuses).optional()
});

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
       p.approval_status
     FROM action_plans a
     JOIN cqi_plans p ON p.id = a.plan_id
     WHERE a.id = $1
     ${forUpdate ? 'FOR UPDATE OF a' : ''}`,
    [actionId]
  );

  return result.rows[0] || null;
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
// CQI TEMPLATES
// =====================================================

router.get('/templates', asyncRoute(async (req, res) => {
  const r = await pool.query(`
    SELECT
      t.id,
      t.title,
      t.program_id,
      v.id AS version_id,
      v.version_no,
      v.content
    FROM cqi_templates t
    JOIN LATERAL (
      SELECT *
      FROM cqi_template_versions v
      WHERE v.template_id = t.id
        AND v.published_at IS NOT NULL
      ORDER BY v.version_no DESC
      LIMIT 1
    ) v ON true
    WHERE t.is_active = true
    ORDER BY t.title
  `);

  return res.json(r.rows);
}));

router.post('/templates', asyncRoute(async (req, res) => {
  if (!await isSuperAdmin(req.user.id)) {
    return res.sendStatus(403);
  }

  const p = z.object({
    title: z.string().min(3).max(220),
    program_id: uuid.nullable().optional(),
    content: z.record(z.unknown())
  }).safeParse(req.body);

  if (!p.success) {
    return res.status(400).json(p.error.flatten());
  }

  const c = await pool.connect();

  try {
    await c.query('BEGIN');

    const t = await c.query(
      `INSERT INTO cqi_templates
       (title, program_id, created_by)
       VALUES ($1, $2, $3)
       RETURNING *`,
      [
        p.data.title,
        p.data.program_id ?? null,
        req.user.id
      ]
    );

    const v = await c.query(
      `INSERT INTO cqi_template_versions
       (template_id, version_no, content, published_at)
       VALUES ($1, 1, $2, now())
       RETURNING *`,
      [
        t.rows[0].id,
        JSON.stringify(p.data.content)
      ]
    );

    await c.query('COMMIT');

    return res.status(201).json({
      template: t.rows[0],
      version: v.rows[0]
    });
  } catch (err) {
    await c.query('ROLLBACK');
    throw err;
  } finally {
    c.release();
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
       SELECT step.role_code, step.step_order, step.due_days,
              coalesce(
                (SELECT max(pa.created_at) FROM plan_approval_actions pa WHERE pa.instance_id = i.id),
                i.started_at
              ) AS since
       FROM cqi_plan_versions v
       JOIN plan_approval_instances i ON i.plan_version_id = v.id AND i.status = 'pending'
       CROSS JOIN LATERAL (
         SELECT st ->> 'role_code' AS role_code,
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
     WHERE ${PLAN_VIEW_SQL}
        OR ${GON_REVIEW_SQL}
     ORDER BY p.created_at DESC
     LIMIT 500`,
    [req.user.id]
  );

  return res.json(rows);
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
    description: z.string().nullable().optional()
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

  if (p.data.template_version_id) {
    const t = await pool.query(
      `SELECT 1
       FROM cqi_template_versions
       WHERE id = $1
         AND published_at IS NOT NULL`,
      [p.data.template_version_id]
    );

    if (!t.rowCount) {
      return res.status(400).json({
        error: 'Template version is not published'
      });
    }
  }

  const r = await pool.query(
    `INSERT INTO cqi_plans
     (
       facility_id,
       program_id,
       template_version_id,
       title,
       description,
       created_by
     )
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING *`,
    [
      p.data.facility_id,
      p.data.program_id ?? null,
      p.data.template_version_id ?? null,
      p.data.title,
      p.data.description ?? null,
      req.user.id
    ]
  );

  return res.status(201).json(r.rows[0]);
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
    description: z.string().nullable().optional()
  }).safeParse(req.body);

  if (!p.success) {
    return res.status(400).json(p.error.flatten());
  }

  const plan = await getPlan(req.params.id);

  if (!await checkPlanAccess(req, res, plan, true)) {
    return;
  }

  const r = await pool.query(
    `UPDATE cqi_plans
     SET title = $1,
         description = $2,
         updated_at = now()
     WHERE id = $3
       AND approval_status IN ('draft', 'revision_required')
     RETURNING *`,
    [
      p.data.title,
      p.data.description ?? null,
      plan.id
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
         relevance_rationale
       FROM cqi_objectives
       WHERE plan_id = $1
       ORDER BY target_date ASC NULLS LAST, id`,
      [plan.id]
    );

    return res.json(r.rows.map((row) => ({ ...row, smart_review: reviewStoredObjective(row) })));
  })
);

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
           relevance_rationale
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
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
          o.relevance_rationale ?? null
        ]
      );

      await c.query('COMMIT');

      return res.status(201).json({
        objective: r.rows[0],
        smart_review: smartReview(o)
      });
    } catch (err) {
      await c.query('ROLLBACK');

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
             relevance_rationale = $7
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
          plan.id
        ]
      );

      if (!r.rowCount) {
        await c.query('ROLLBACK');
        return res.sendStatus(404);
      }

      await c.query('COMMIT');

      return res.json({
        objective: r.rows[0],
        smart_review: smartReview(o)
      });
    } catch (err) {
      await c.query('ROLLBACK');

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
         SELECT u.id, u.progress_percent, u.notes, u.created_at, reporter.full_name AS reported_by_name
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

      const r = await c.query(
        `INSERT INTO action_plans
         (
           plan_id,
           objective_id,
           title,
           description,
           assigned_to,
           due_date,
           status
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7)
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
          a.status
        ]
      );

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

      const r = await c.query(
        `UPDATE action_plans
         SET
           objective_id = $1,
           title = $2,
           description = $3,
           assigned_to = $4,
           due_date = $5,
           status = $6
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
          plan.id
        ]
      );

      if (!r.rowCount) {
        await c.query('ROLLBACK');
        return res.sendStatus(404);
      }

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

      if (isAssignedTeamMember && u.status !== undefined) {
        await c.query('ROLLBACK');
        return res.status(403).json({
          error: 'Team Members cannot change activity status.'
        });
      }

      if (!PROGRESS_REPORTING_STATUSES.includes(plan.approval_status)) {
        await c.query('ROLLBACK');
        return res.status(409).json({
          error: 'Progress can only be recorded after the plan is approved.'
        });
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

      let updatedAction = null;

      if (u.status) {
        const statusResult = await c.query(
          `UPDATE action_plans
           SET status = $1
           WHERE id = $2
           RETURNING *`,
          [u.status, existing.id]
        );

        updatedAction = statusResult.rows[0];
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

      await c.query('COMMIT');

      return res.json({
        message: validation_status === 'validated'
          ? 'Progress validated successfully.'
          : 'Progress returned with feedback.',
        update: result.rows[0]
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
