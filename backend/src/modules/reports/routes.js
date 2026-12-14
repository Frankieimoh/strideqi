import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../../config/db.js';
import { requireAuth } from '../../middleware/auth.js';
import { audit } from '../shared/admin.js';
import { asyncRoute, canViewPlan, rolesFor } from '../shared/scope.js';
import { GON_SEEN_SQL, PLAN_VIEW_SQL, coversSql } from '../shared/permissions.js';
import { VISIBLE_SQL } from '../recommendations/rules.js';
import { filterOptions, periodOf } from '../dashboard/service.js';
import { causeCodes } from '../cqi/rootCauses.js';
import { runSignal, towardsTarget } from '../cqi/resultsRules.js';
import {
  ACTIVITY_STATUS_LABELS, FREQUENCY_LABELS, GAP_SOURCE_LABELS, LEVEL_LABELS, REC_STATUS_LABELS, REPORTS,
  RESULT_CHECK_LABELS, ROLE_LABELS, approvalLabel, canUseReport, progressStatus, quarterOf, reportsFor
} from './rules.js';

// Reports (requirements section 14). Each report returns its columns and
// rows as JSON; the browser shows a preview and builds the Excel, CSV or PDF
// file. Rows are limited to the user's area on the server. Every download is
// audited (which report, format, filters and row count; never the rows).

const router = Router();
router.use(requireAuth);

const uuid = z.string().uuid();
const filters = z.object({
  state_id: uuid.optional(),
  lga_id: uuid.optional(),
  facility_id: uuid.optional(),
  year: z.coerce.number().int().min(2020).max(2100).optional(),
  quarter: z.coerce.number().int().min(1).max(4).optional(),
  format: z.enum(['xlsx', 'csv', 'pdf']).optional()
});

// The user ($1) may see this plan (aliases p, f, l) in a report. GON
// Administrators see their state's plans at or past GON review.
const PLAN_REPORT_SQL = `(
  ${PLAN_VIEW_SQL}
  OR ${GON_SEEN_SQL}
)`;

const day = (v) => (v ? (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10)) : '');
const num = (v) => (v === null || v === undefined || v === '' ? '' : Math.round(Number(v) * 100) / 100);

function planFilters(q, params) {
  const parts = ['NOT p.is_example'];
  if (q.state_id) { params.push(q.state_id); parts.push(`l.state_id = $${params.length}`); }
  if (q.lga_id) { params.push(q.lga_id); parts.push(`f.lga_id = $${params.length}`); }
  if (q.facility_id) { params.push(q.facility_id); parts.push(`f.id = $${params.length}`); }
  if (q.year) {
    const [start, end] = periodOf(q.year, q.quarter);
    params.push(start, end);
    parts.push(`p.created_at >= $${params.length - 1}::date AND p.created_at < $${params.length}::date`);
  }
  return parts.join(' AND ');
}

const PLAN_FROM = `
  FROM cqi_plans p
  JOIN facilities f ON f.id = p.facility_id
  JOIN lgas l ON l.id = f.lga_id
  JOIN states s ON s.id = l.state_id`;

// ------------------------------------------------------------- reports

const TEAM_REGISTRY_ROLES = `'super_admin','national_admin','state_admin','state_coordinator','lga_supervisor','me_officer','facility_focal'`;

// Team registry: the viewer ($1) sees a row x (a role assignment, or a
// facility with no Focal Person yet) when one of their roles' org units
// covers the row's org unit (alias xu). GON and team members have no registry.
export const TEAM_VIEW_SQL = `EXISTS (
    SELECT 1 FROM user_role_assignments va JOIN roles vr ON vr.id = va.role_id
    WHERE va.user_id = $1
      AND vr.code IN (${TEAM_REGISTRY_ROLES})
      AND ${coversSql('xu', 'va.org_unit_id')})`;

// The same rule before org units, kept for `npm run check:org-units`.
export const TEAM_VIEW_LEGACY_SQL = `EXISTS (
    SELECT 1 FROM user_role_assignments va JOIN roles vr ON vr.id = va.role_id
    WHERE va.user_id = $1
      AND vr.code IN (${TEAM_REGISTRY_ROLES})
      AND (
        va.scope_type = 'national'
        OR (va.scope_type = 'state' AND va.state_id = x.state_id AND x.scope_type <> 'national')
        OR (va.scope_type = 'lga' AND va.lga_id = x.lga_id AND x.scope_type IN ('lga', 'facility'))
        OR (va.scope_type = 'facility' AND va.facility_id = x.facility_id AND x.scope_type = 'facility')
      ))`;

async function teamRegistry(userId, q) {
  const params = [userId];
  const area = [];
  if (q.state_id) { params.push(q.state_id); area.push(`x.state_id = $${params.length}`); }
  if (q.lga_id) { params.push(q.lga_id); area.push(`x.lga_id = $${params.length}`); }
  if (q.facility_id) { params.push(q.facility_id); area.push(`x.facility_id = $${params.length}`); }
  const areaSql = area.length ? ` AND ${area.join(' AND ')}` : '';
  // The viewer's own area: people at their level and below (TEAM_VIEW_SQL).

  const rows = (await pool.query(
    `WITH x AS (
       SELECT ra.scope_type, r.code AS role_code, u.full_name, u.email, ra.created_at,
              coalesce(ra.state_id, ll.state_id, fl.state_id) AS state_id,
              coalesce(ra.lga_id, ff.lga_id) AS lga_id, ra.facility_id,
              ff.name AS facility_name, ff.facility_type, ra.org_unit_id
       FROM user_role_assignments ra
       JOIN roles r ON r.id = ra.role_id
       JOIN users u ON u.id = ra.user_id AND u.is_active AND u.account_status = 'approved'
       LEFT JOIN lgas ll ON ll.id = ra.lga_id
       LEFT JOIN facilities ff ON ff.id = ra.facility_id
       LEFT JOIN lgas fl ON fl.id = ff.lga_id
       UNION ALL
       SELECT 'facility', NULL, NULL, NULL, NULL, gl.state_id, gf.lga_id, gf.id, gf.name, gf.facility_type, gf.org_unit_id
       FROM facilities gf JOIN lgas gl ON gl.id = gf.lga_id
       WHERE gf.closed_at IS NULL AND gf.is_active
         AND NOT EXISTS (SELECT 1 FROM user_role_assignments fa JOIN roles fr ON fr.id = fa.role_id
                         WHERE fa.facility_id = gf.id AND fr.code = 'facility_focal')
     )
     SELECT x.*, s.name AS state_name, l.name AS lga_name
     FROM x JOIN org_units xu ON xu.id = x.org_unit_id
     LEFT JOIN states s ON s.id = x.state_id LEFT JOIN lgas l ON l.id = x.lga_id
     WHERE ${TEAM_VIEW_SQL}${areaSql}
     ORDER BY CASE x.scope_type WHEN 'national' THEN 0 WHEN 'state' THEN 1 WHEN 'lga' THEN 2 ELSE 3 END,
              s.name NULLS FIRST, l.name NULLS FIRST, x.facility_name NULLS FIRST,
              CASE x.role_code WHEN 'facility_focal' THEN 0 WHEN 'facility_team_member' THEN 1 ELSE 2 END, x.full_name`,
    params
  )).rows;

  return rows.map((r) => ({
    level: LEVEL_LABELS[r.scope_type] || r.scope_type,
    state: r.state_name || (r.scope_type === 'national' ? 'All states' : ''),
    lga: r.lga_name || '',
    facility: r.facility_name || '',
    facility_type: r.facility_type || '',
    name: r.full_name || '',
    role: r.role_code ? ROLE_LABELS[r.role_code] || r.role_code : 'No Focal Person yet',
    email: r.email || '',
    since: day(r.created_at)
  }));
}

async function plans(userId, q) {
  const params = [userId];
  const where = planFilters(q, params);
  const rows = (await pool.query(
    `SELECT p.reference_no, p.title, p.approval_status, p.implementation_status, p.gap_source,
            p.created_at, p.completed_at,
            s.name AS state_name, l.name AS lga_name, f.name AS facility_name, f.facility_type,
            (SELECT max(i.closed_at) FROM plan_approval_instances i JOIN cqi_plan_versions v ON v.id = i.plan_version_id
              WHERE v.plan_id = p.id AND i.status = 'approved') AS approved_at,
            (SELECT st ->> 'role_code' FROM plan_approval_instances i JOIN cqi_plan_versions v ON v.id = i.plan_version_id,
                    jsonb_array_elements(i.workflow_snapshot -> 'steps') st
              WHERE v.plan_id = p.id AND i.status = 'pending' AND (st ->> 'step_order')::int = i.current_step
              ORDER BY i.started_at DESC LIMIT 1) AS stage_role,
            (SELECT count(*)::int FROM action_plans a WHERE a.plan_id = p.id) AS activities_total,
            (SELECT count(*)::int FROM action_plans a WHERE a.plan_id = p.id AND a.status = 'completed') AS activities_done,
            (SELECT round(avg(coalesce((
                SELECT u.progress_percent FROM action_updates u
                WHERE u.action_plan_id = a.id AND u.validation_status IN ('validated', 'self_reported')
                ORDER BY u.created_at DESC LIMIT 1), 0)))
              FROM action_plans a WHERE a.plan_id = p.id AND a.status <> 'cancelled') AS average_progress
     ${PLAN_FROM}
     WHERE ${where} AND ${PLAN_REPORT_SQL}
     ORDER BY s.name, l.name, f.name, p.reference_no`,
    params
  )).rows;
  return rows.map((r) => ({
    reference_no: r.reference_no,
    state: r.state_name,
    lga: r.lga_name,
    facility: r.facility_name,
    facility_type: r.facility_type || '',
    title: r.title,
    quarter: quarterOf(day(r.created_at)),
    approval_status: approvalLabel(r.approval_status, r.stage_role),
    progress_status: progressStatus(r),
    average_progress: r.approval_status === 'approved' ? num(r.average_progress ?? 0) : '',
    activities: `${r.activities_done} of ${r.activities_total}`,
    gap_source: GAP_SOURCE_LABELS[r.gap_source] || '',
    approved_on: day(r.approved_at),
    completed_on: day(r.completed_at)
  }));
}

async function results(userId, q) {
  const params = [userId];
  const where = planFilters(q, params);
  const rows = (await pool.query(
    `SELECT p.reference_no, s.name AS state_name, l.name AS lga_name, f.name AS facility_name,
            o.statement, o.unit, o.target::float8 AS target, o.baseline::float8 AS planned_baseline,
            to_char(o.target_date, 'YYYY-MM-DD') AS target_date,
            b.value AS baseline, b.status AS baseline_status,
            m.value AS latest, m.status AS latest_status, m.month AS latest_month,
            e.value AS endline, e.status AS endline_status,
            (SELECT array_agg(x.value::float8 ORDER BY CASE x.kind WHEN 'baseline' THEN 0 WHEN 'monthly' THEN 1 ELSE 2 END, x.period_start)
             FROM objective_results x WHERE x.objective_id = o.id AND x.status = 'verified') AS verified_values
     FROM cqi_objectives o
     JOIN cqi_plans p ON p.id = o.plan_id
     JOIN facilities f ON f.id = p.facility_id
     JOIN lgas l ON l.id = f.lga_id
     JOIN states s ON s.id = l.state_id
     LEFT JOIN LATERAL (SELECT x.value::float8 AS value, x.status FROM objective_results x
                        WHERE x.objective_id = o.id AND x.kind = 'baseline') b ON true
     LEFT JOIN LATERAL (SELECT x.value::float8 AS value, x.status, to_char(x.period_start, 'YYYY-MM') AS month
                        FROM objective_results x WHERE x.objective_id = o.id AND x.kind = 'monthly'
                        ORDER BY x.period_start DESC LIMIT 1) m ON true
     LEFT JOIN LATERAL (SELECT x.value::float8 AS value, x.status FROM objective_results x
                        WHERE x.objective_id = o.id AND x.kind = 'endline') e ON true
     WHERE ${where} AND p.approval_status = 'approved' AND ${PLAN_REPORT_SQL}
     ORDER BY s.name, l.name, f.name, p.reference_no, o.target_date NULLS LAST, o.id`,
    params
  )).rows;
  return rows.map((r) => ({
    reference_no: r.reference_no,
    state: r.state_name,
    lga: r.lga_name,
    facility: r.facility_name,
    objective: r.statement,
    unit: r.unit || '',
    baseline: num(r.baseline ?? r.planned_baseline),
    baseline_check: r.baseline == null ? 'Not recorded (planned figure)' : RESULT_CHECK_LABELS[r.baseline_status],
    latest_month: r.latest_month || '',
    latest: num(r.latest),
    latest_check: r.latest == null ? '' : RESULT_CHECK_LABELS[r.latest_status],
    endline: num(r.endline),
    endline_check: r.endline == null ? '' : RESULT_CHECK_LABELS[r.endline_status],
    target: num(r.target),
    target_date: r.target_date || '',
    towards_target: num(towardsTarget(r.baseline ?? r.planned_baseline, r.endline ?? r.latest, r.target)),
    ...(() => {
      const signal = runSignal((r.verified_values || []).map(Number));
      return { median: num(signal.median), run_chart: signal.text };
    })()
  }));
}

async function activities(userId, q) {
  const params = [userId];
  const where = planFilters(q, params);
  const rows = (await pool.query(
    `SELECT p.reference_no, a.reference_no AS activity_ref, s.name AS state_name, l.name AS lga_name,
            f.name AS facility_name, a.title, u.full_name AS responsible, to_char(a.due_date, 'YYYY-MM-DD') AS due_date,
            a.frequency, a.status, a.expected_output,
            (SELECT x.progress_percent FROM action_updates x
              WHERE x.action_plan_id = a.id AND x.validation_status IN ('validated', 'self_reported')
              ORDER BY x.created_at DESC LIMIT 1) AS progress,
            CASE WHEN a.due_date < CURRENT_DATE AND a.status NOT IN ('completed', 'cancelled')
                 THEN CURRENT_DATE - a.due_date ELSE 0 END AS days_overdue
     FROM action_plans a
     JOIN cqi_plans p ON p.id = a.plan_id
     JOIN facilities f ON f.id = p.facility_id
     JOIN lgas l ON l.id = f.lga_id
     JOIN states s ON s.id = l.state_id
     LEFT JOIN users u ON u.id = a.assigned_to
     WHERE ${where} AND p.approval_status = 'approved' AND ${PLAN_REPORT_SQL}
     ORDER BY s.name, l.name, f.name, p.reference_no, a.reference_no`,
    params
  )).rows;
  return rows.map((r) => ({
    reference_no: r.reference_no,
    activity_ref: r.activity_ref || '',
    state: r.state_name,
    lga: r.lga_name,
    facility: r.facility_name,
    title: r.title,
    responsible: r.responsible || '',
    due_date: r.due_date || '',
    frequency: FREQUENCY_LABELS[r.frequency] || '',
    status: ACTIVITY_STATUS_LABELS[r.status] || r.status,
    progress: num(r.progress ?? 0),
    days_overdue: Number(r.days_overdue) || 0,
    expected_output: r.expected_output || ''
  }));
}

async function recommendations(userId, q) {
  const params = [userId];
  const parts = [VISIBLE_SQL];
  if (q.state_id) { params.push(q.state_id); parts.push(`r.state_id = $${params.length}`); }
  if (q.lga_id) { params.push(q.lga_id); parts.push(`(r.lga_id = $${params.length} OR f.lga_id = $${params.length})`); }
  if (q.facility_id) { params.push(q.facility_id); parts.push(`r.facility_id = $${params.length}`); }
  if (q.year) {
    const [start, end] = periodOf(q.year, q.quarter);
    params.push(start, end);
    parts.push(`r.created_at >= $${params.length - 1}::date AND r.created_at < $${params.length}::date`);
  }
  const rows = (await pool.query(
    `SELECT r.*, to_char(r.due_date, 'YYYY-MM-DD') AS reply_by, s.name AS state_name, l.name AS lga_name,
            f.name AS facility_name, p.reference_no AS plan_reference, u.full_name AS author_name,
            (SELECT string_agg(sp.reference_no, ', ' ORDER BY sp.created_at) FROM cqi_plans sp WHERE sp.recommendation_id = r.id) AS plans,
            (SELECT min(e.created_at) FROM recommendation_events e
              WHERE e.recommendation_id = r.id AND e.action IN ('addressed', 'withdrawn')) AS closed_at
     FROM recommendations r
     JOIN states s ON s.id = r.state_id
     LEFT JOIN lgas l ON l.id = r.lga_id
     LEFT JOIN facilities f ON f.id = r.facility_id
     LEFT JOIN cqi_plans p ON p.id = r.plan_id
     JOIN users u ON u.id = r.author_id
     WHERE ${parts.join(' AND ')}
     ORDER BY r.created_at DESC`,
    params
  )).rows;
  const target = (r) => ({
    state: `${r.state_name} State`,
    lga: `${r.lga_name} LGA, ${r.state_name}`,
    facility: `${r.facility_name}`,
    plan: `${r.plan_reference} at ${r.facility_name}`
  }[r.target_type]);
  return rows.map((r) => {
    const open = ['open', 'acknowledged'].includes(r.status);
    const end = open ? new Date() : new Date(r.closed_at || r.updated_at || r.created_at);
    return {
      made_on: day(r.created_at),
      author: r.author_name,
      author_role: ROLE_LABELS[r.author_role] || r.author_role,
      target: target(r),
      kind: r.kind === 'start_project' ? 'Start a CQI project' : 'General advice',
      title: r.title,
      status: REC_STATUS_LABELS[r.status] || r.status,
      reply_by: r.reply_by || '',
      days_open: Math.max(0, Math.floor((end - new Date(r.created_at)) / 86400000)),
      plans_started: r.plans || ''
    };
  });
}

const BUILDERS = { team_registry: teamRegistry, plans, results, activities, recommendations };

// The reports this user may run.
router.get('/', asyncRoute(async (req, res) => {
  const roles = await rolesFor(req.user.id);
  const names = reportsFor(roles);
  res.json({
    reports: names.map((name) => ({ name, title: REPORTS[name].title, description: REPORTS[name].description })),
    options: names.length ? await filterOptions(req.user.id) : null
  });
}));

router.get('/:name', asyncRoute(async (req, res, next) => {
  const name = req.params.name;
  if (!BUILDERS[name]) return next();
  const q = filters.safeParse(req.query);
  if (!q.success) return res.status(400).json({ error: 'Invalid filter' });
  const roles = await rolesFor(req.user.id);
  if (!canUseReport(roles, name)) return res.status(403).json({ error: 'This report is not available for your role.' });

  const rows = await BUILDERS[name](req.user.id, q.data);
  if (q.data.format) {
    const { format, ...used } = q.data;
    await audit(pool, req.user.id, 'report.exported', 'report', null, { report: name, format, filters: used, rows: rows.length });
  }
  const def = REPORTS[name];
  res.json({
    name,
    title: def.title,
    columns: def.columns.map(([key, label]) => ({ key, label })),
    rows,
    generated_at: new Date().toISOString()
  });
}));

// One plan in the layout of the ECEWS paper CQI tool, for the printout.
router.get('/plan/:id', asyncRoute(async (req, res) => {
  if (!uuid.safeParse(req.params.id).success) return res.sendStatus(400);
  const roles = await rolesFor(req.user.id);
  const plan = (await pool.query(
    `SELECT p.*, f.name AS facility_name, f.facility_type, l.name AS lga_name, s.name AS state_name,
            cu.full_name AS created_by_name, du.full_name AS completed_by_name
     ${PLAN_FROM}
     LEFT JOIN users cu ON cu.id = p.created_by
     LEFT JOIN users du ON du.id = p.completed_by
     WHERE p.id = $1`,
    [req.params.id]
  )).rows[0];
  if (!plan) return res.sendStatus(404);
  if (!roles.some((r) => r.code !== 'facility_team_member') || !await canViewPlan(req.user.id, plan)) return res.sendStatus(403);

  const causes = (await pool.query(
    `SELECT id, category, statement, gap_note, is_priority FROM cqi_root_causes WHERE plan_id = $1 ORDER BY position, created_at, id`,
    [plan.id]
  )).rows;
  const codes = causeCodes(causes);
  const objectives = (await pool.query(
    `SELECT o.id, o.statement, o.unit, o.baseline::float8 AS baseline, o.target::float8 AS target,
            to_char(o.target_date, 'YYYY-MM-DD') AS target_date,
            coalesce((SELECT json_agg(json_build_object('kind', r.kind, 'period_start', to_char(r.period_start,'YYYY-MM-DD'),
                       'period_end', to_char(r.period_end,'YYYY-MM-DD'), 'numerator', r.numerator::float8,
                       'denominator', r.denominator::float8, 'value', r.value::float8, 'status', r.status)
                       ORDER BY r.period_start)
                      FROM objective_results r WHERE r.objective_id = o.id), '[]') AS results
     FROM cqi_objectives o WHERE o.plan_id = $1 ORDER BY o.target_date ASC NULLS LAST, o.id`,
    [plan.id]
  )).rows;
  const actions = (await pool.query(
    `SELECT a.reference_no, a.title, a.expected_output, a.frequency, a.status, a.objective_id,
            to_char(a.due_date, 'YYYY-MM-DD') AS due_date, u.full_name AS responsible,
            coalesce((SELECT array_agg(arc.root_cause_id) FROM action_root_causes arc WHERE arc.action_plan_id = a.id), '{}') AS cause_ids
     FROM action_plans a LEFT JOIN users u ON u.id = a.assigned_to
     WHERE a.plan_id = $1 ORDER BY a.created_at, a.id`,
    [plan.id]
  )).rows;
  const approvals = (await pool.query(
    `SELECT pa.action, pa.created_at, u.full_name AS actor_name,
            (SELECT st ->> 'role_code' FROM jsonb_array_elements(i.workflow_snapshot -> 'steps') st
              WHERE (st ->> 'step_order')::int = pa.step_order) AS role_code
     FROM plan_approval_actions pa
     JOIN plan_approval_instances i ON i.id = pa.instance_id
     JOIN cqi_plan_versions v ON v.id = i.plan_version_id
     JOIN users u ON u.id = pa.actor_id
     WHERE v.plan_id = $1 AND pa.action = 'approve'
     ORDER BY pa.created_at`,
    [plan.id]
  )).rows;

  await audit(pool, req.user.id, 'report.exported', 'cqi_plan', plan.id, { report: 'plan_printout', format: 'pdf' });
  res.json({
    plan: {
      reference_no: plan.reference_no, title: plan.title, description: plan.description, gap_source: GAP_SOURCE_LABELS[plan.gap_source] || '',
      gap_source_note: plan.gap_source_note, facility: plan.facility_name, facility_type: plan.facility_type, lga: plan.lga_name, state: plan.state_name,
      approval_status: approvalLabel(plan.approval_status), completed: ['completed', 'closed'].includes(plan.implementation_status),
      completed_at: day(plan.completed_at), completed_by: plan.completed_by_name, closing_note: plan.closing_note,
      reopened_at: day(plan.reopened_at), previous_completed_at: day(plan.previous_completed_at), reopen_reason: plan.reopen_reason,
      prepared_by: plan.created_by_name, created_at: day(plan.created_at), is_example: plan.is_example
    },
    causes: causes.map((c) => ({ ...c, code: codes.get(String(c.id)) })),
    objectives,
    actions: actions.map((a) => ({
      ...a,
      causes: a.cause_ids.map((id) => codes.get(String(id))).filter(Boolean).join(', '),
      frequency: FREQUENCY_LABELS[a.frequency] || '',
      status: ACTIVITY_STATUS_LABELS[a.status] || a.status
    })),
    approvals: approvals.map((a) => ({ name: a.actor_name, role: ROLE_LABELS[a.role_code] || '', date: day(a.created_at) }))
  });
}));

export default router;
