import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../../config/db.js';
import { requireAuth } from '../../middleware/auth.js';
import { asyncRoute } from '../shared/scope.js';
import { coversSql } from '../shared/permissions.js';
import { ME_COVERS_SQL, VERIFY_LIST_SQL, lastFullMonth, monthRange, towardsTarget, verifierSql } from '../cqi/resultsRules.js';

// The M&E Officer's work lists (requirements section 13): results waiting for
// verification, reporting completeness, and results against target for the
// dashboard. Each list covers only the facilities in the officer's area; the
// Super Administrator sees all. The training example plan is left out.

const router = Router();
router.use(requireAuth);

const uuid = z.string().uuid();
const queueQuery = z.object({
  status: z.enum(['submitted', 'returned', 'verified', 'all']).optional().default('submitted'),
  kind: z.enum(['baseline', 'monthly', 'endline']).optional(),
  state_id: uuid.optional(),
  lga_id: uuid.optional(),
  area: uuid.optional(),
  limit: z.coerce.number().int().min(1).max(500).optional().default(200)
});
const areaQuery = z.object({ state_id: uuid.optional(), lga_id: uuid.optional(), area: uuid.optional() });

const PLAN_JOINS = `
  JOIN cqi_plans p ON p.id = o.plan_id AND NOT p.is_example
  JOIN facilities f ON f.id = p.facility_id
  JOIN lgas l ON l.id = f.lga_id
  JOIN states s ON s.id = l.state_id`;

const APPROVED_AT = `COALESCE((
  SELECT max(i.closed_at) FROM plan_approval_instances i
  JOIN cqi_plan_versions v ON v.id = i.plan_version_id
  WHERE v.plan_id = p.id AND i.status = 'approved'), p.updated_at)`;

function areaFilter(params, query) {
  const parts = [];
  if (query.state_id) { params.push(query.state_id); parts.push(`l.state_id = $${params.length}`); }
  if (query.lga_id) { params.push(query.lga_id); parts.push(`l.id = $${params.length}`); }
  // area: an org unit (state, LGA, facility or any level below); covers what is under it.
  if (query.area) {
    params.push(query.area);
    parts.push(`EXISTS (SELECT 1 FROM org_units au WHERE au.id = f.org_unit_id AND ${coversSql('au', `$${params.length}::uuid`)})`);
  }
  return parts.length ? ` AND ${parts.join(' AND ')}` : '';
}

async function canUse(userId) {
  const r = await pool.query(
    `SELECT EXISTS (SELECT 1 FROM user_role_assignments a JOIN roles r ON r.id = a.role_id
       WHERE a.user_id = $1 AND ((${verifierSql('r', 'a')}) OR (r.code = 'super_admin' AND a.scope_type = 'national'))) AS ok`,
    [userId]
  );
  return r.rows[0].ok;
}

const guard = (handler) => asyncRoute(async (req, res) => {
  if (!await canUse(req.user.id)) return res.status(403).json({ error: 'Verification is for people who verify results (M&E Officers and roles given that on the Roles screen).' });
  return handler(req, res);
});

// Results to verify (or returned / verified), oldest first.
router.get('/queue', guard(async (req, res) => {
  const q = queueQuery.safeParse(req.query);
  if (!q.success) return res.status(400).json({ error: 'Invalid filter' });
  const params = [req.user.id];
  let where = `WHERE ${VERIFY_LIST_SQL}`;
  if (q.data.status !== 'all') { params.push(q.data.status); where += ` AND r.status = $${params.length}`; }
  if (q.data.kind) { params.push(q.data.kind); where += ` AND r.kind = $${params.length}`; }
  where += areaFilter(params, q.data);
  params.push(q.data.limit);

  const rows = (await pool.query(
    `SELECT r.id, r.kind, r.status,
            to_char(r.period_start,'YYYY-MM-DD') AS period_start, to_char(r.period_end,'YYYY-MM-DD') AS period_end,
            r.numerator::float8 AS numerator, r.denominator::float8 AS denominator, r.value::float8 AS value,
            r.source_note, r.note, r.recorded_at, r.updated_at, r.reviewed_at, r.review_comment,
            ru.full_name AS recorded_by_name, vu.full_name AS reviewed_by_name,
            o.id AS objective_id, o.statement, o.unit, o.baseline::float8 AS planned_baseline, o.target::float8 AS target,
            to_char(o.target_date,'YYYY-MM-DD') AS target_date,
            p.id AS plan_id, p.reference_no, p.title AS plan_title,
            (r.status = 'verified' AND p.implementation_status NOT IN ('completed', 'closed') AND ${ME_COVERS_SQL}) AS can_undo,
            f.name AS facility_name, l.name AS lga_name, s.name AS state_name,
            prev.value AS previous_value, prev.kind AS previous_kind, prev.period_end AS previous_period_end, prev.status AS previous_status
     FROM objective_results r
     JOIN cqi_objectives o ON o.id = r.objective_id
     ${PLAN_JOINS}
     LEFT JOIN users ru ON ru.id = r.recorded_by
     LEFT JOIN users vu ON vu.id = r.reviewed_by
     LEFT JOIN LATERAL (
       SELECT x.value::float8 AS value, x.kind, to_char(x.period_end,'YYYY-MM-DD') AS period_end, x.status
       FROM objective_results x
       WHERE x.objective_id = r.objective_id AND x.id <> r.id AND x.period_end < r.period_start
       ORDER BY x.period_end DESC LIMIT 1
     ) prev ON true
     ${where}
     ORDER BY CASE WHEN r.status = 'submitted' THEN r.updated_at END ASC NULLS LAST, r.updated_at DESC
     LIMIT $${params.length}`,
    params
  )).rows;
  res.json(rows);
}));

// Counts for the page tabs and the dashboard.
router.get('/summary', guard(async (req, res) => {
  const q = areaQuery.safeParse(req.query);
  if (!q.success) return res.status(400).json({ error: 'Invalid filter' });
  const params = [req.user.id];
  const area = areaFilter(params, q.data);
  const counts = (await pool.query(
    `SELECT count(*) FILTER (WHERE r.status = 'submitted')::int AS waiting,
            count(*) FILTER (WHERE r.status = 'returned')::int AS returned,
            count(*) FILTER (WHERE r.status = 'verified')::int AS verified
     FROM objective_results r JOIN cqi_objectives o ON o.id = r.objective_id ${PLAN_JOINS}
     WHERE ${VERIFY_LIST_SQL}${area}`,
    params
  )).rows[0];
  const completeness = await completenessFor(req.user.id, q.data);
  res.json({
    ...counts,
    not_reporting: completeness.not_reporting.length,
    missing_baseline: completeness.missing_baseline.length,
    no_measurable_target: completeness.no_measurable_target.length,
    missing_endline: completeness.missing_endline.length,
    month: completeness.month
  });
}));

async function completenessFor(userId, query) {
  const month = lastFullMonth();
  const [monthStart, monthEnd] = monthRange(month);
  const params = [userId];
  const area = areaFilter(params, query);
  params.push(monthStart, monthEnd);
  const ms = `$${params.length - 1}::date`;
  const me = `$${params.length}::date`;

  const objectives = (await pool.query(
    `SELECT o.id AS objective_id, o.statement, o.unit, o.baseline::float8 AS baseline, o.target::float8 AS target,
            to_char(o.target_date,'YYYY-MM-DD') AS target_date,
            p.id AS plan_id, p.reference_no, p.title AS plan_title, p.approval_status,
            f.id AS facility_id, f.name AS facility_name, l.name AS lga_name, s.name AS state_name,
            ${APPROVED_AT} AS approved_at,
            EXISTS (SELECT 1 FROM objective_results b WHERE b.objective_id = o.id AND b.kind = 'baseline') AS has_baseline,
            EXISTS (SELECT 1 FROM objective_results e WHERE e.objective_id = o.id AND e.kind = 'endline') AS has_endline,
            EXISTS (SELECT 1 FROM objective_results m WHERE m.objective_id = o.id AND m.kind = 'monthly'
                    AND m.period_start = ${ms}) AS reported_last_month,
            (SELECT to_char(max(m.period_start),'YYYY-MM') FROM objective_results m
              WHERE m.objective_id = o.id AND m.kind = 'monthly') AS last_month_reported,
            (o.target_date IS NOT NULL AND o.target_date < CURRENT_DATE) AS past_target_date,
            (${APPROVED_AT})::date <= ${me} AS approved_before_month_end,
            (o.target_date IS NULL OR o.target_date >= ${ms}) AS running_in_month
     FROM cqi_objectives o ${PLAN_JOINS}
     WHERE p.approval_status IN ('approved', 'under_review', 'submitted') AND ${VERIFY_LIST_SQL}${area}
     ORDER BY s.name, l.name, f.name, p.reference_no, o.target_date NULLS LAST, o.id`,
    params
  )).rows;

  const approved = objectives.filter((o) => o.approval_status === 'approved');

  // Facilities not reporting: an approved, running plan with an objective
  // that has no result for last month. One row per plan.
  const byPlan = new Map();
  for (const o of approved) {
    if (!o.approved_before_month_end || !o.running_in_month || o.reported_last_month) continue;
    if (!byPlan.has(o.plan_id)) {
      byPlan.set(o.plan_id, {
        plan_id: o.plan_id, reference_no: o.reference_no, plan_title: o.plan_title,
        facility_id: o.facility_id, facility_name: o.facility_name, lga_name: o.lga_name, state_name: o.state_name,
        objectives_missing: 0, last_month_reported: null
      });
    }
    const row = byPlan.get(o.plan_id);
    row.objectives_missing += 1;
    if (o.last_month_reported && (!row.last_month_reported || o.last_month_reported > row.last_month_reported)) {
      row.last_month_reported = o.last_month_reported;
    }
  }

  const pick = (o) => ({
    objective_id: o.objective_id, statement: o.statement, unit: o.unit, baseline: o.baseline, target: o.target,
    target_date: o.target_date, plan_id: o.plan_id, reference_no: o.reference_no, plan_title: o.plan_title,
    facility_name: o.facility_name, lga_name: o.lga_name, state_name: o.state_name
  });

  return {
    month,
    not_reporting: [...byPlan.values()],
    missing_baseline: approved.filter((o) => !o.has_baseline).map(pick),
    no_measurable_target: objectives
      .filter((o) => o.target == null || o.baseline == null || !(o.unit || '').trim() || o.target === o.baseline)
      .map((o) => ({
        ...pick(o),
        reason: o.target == null ? 'No target' : o.baseline == null ? 'No baseline' : !(o.unit || '').trim() ? 'No unit' : 'Target is the same as the baseline'
      })),
    missing_endline: approved.filter((o) => o.past_target_date && !o.has_endline).map(pick)
  };
}

router.get('/completeness', guard(async (req, res) => {
  const q = areaQuery.safeParse(req.query);
  if (!q.success) return res.status(400).json({ error: 'Invalid filter' });
  res.json(await completenessFor(req.user.id, q.data));
}));

// Each objective of an approved plan: baseline, latest result and target,
// with how far it has moved towards the target, and its last six months.
router.get('/targets', guard(async (req, res) => {
  const q = areaQuery.safeParse(req.query);
  if (!q.success) return res.status(400).json({ error: 'Invalid filter' });
  const params = [req.user.id];
  const area = areaFilter(params, q.data);
  const rows = (await pool.query(
    `SELECT o.id AS objective_id, o.statement, o.unit, o.target::float8 AS target, o.baseline::float8 AS planned_baseline,
            to_char(o.target_date,'YYYY-MM-DD') AS target_date,
            p.id AS plan_id, p.reference_no, f.name AS facility_name, l.name AS lga_name, s.name AS state_name,
            b.value AS baseline, b.status AS baseline_status,
            latest.value AS latest_value, latest.kind AS latest_kind, latest.status AS latest_status,
            latest.period_end AS latest_period_end,
            coalesce((
              SELECT json_agg(json_build_object('month', to_char(m.period_start,'YYYY-MM'), 'value', m.value::float8, 'status', m.status)
                              ORDER BY m.period_start)
              FROM (SELECT * FROM objective_results m WHERE m.objective_id = o.id AND m.kind = 'monthly'
                    ORDER BY m.period_start DESC LIMIT 6) m
            ), '[]') AS months
     FROM cqi_objectives o ${PLAN_JOINS}
     LEFT JOIN LATERAL (SELECT x.value::float8 AS value, x.status FROM objective_results x
                        WHERE x.objective_id = o.id AND x.kind = 'baseline') b ON true
     LEFT JOIN LATERAL (SELECT x.value::float8 AS value, x.kind, x.status, to_char(x.period_end,'YYYY-MM-DD') AS period_end
                        FROM objective_results x WHERE x.objective_id = o.id AND x.kind <> 'baseline'
                        ORDER BY x.period_end DESC, (x.kind = 'endline') DESC LIMIT 1) latest ON true
     WHERE p.approval_status = 'approved' AND ${VERIFY_LIST_SQL}${area}
     ORDER BY s.name, l.name, f.name, p.reference_no, o.target_date NULLS LAST, o.id
     LIMIT 300`,
    params
  )).rows;
  res.json(rows.map((r) => ({
    ...r,
    towards_target: towardsTarget(r.baseline ?? r.planned_baseline, r.latest_value, r.target)
  })));
}));

export default router;
