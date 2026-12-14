import { RESPONDS_SQL } from '../recommendations/rules.js';
import { STEP_LEVEL_SQL } from '../approvals/chains.js';
import { ME_COVERS_SQL } from '../cqi/resultsRules.js';
import { pool } from '../../config/db.js';
import { PLAN_VIEW_SQL, GON_SEEN_SQL, GON_STATE_SQL, ROLES } from '../shared/permissions.js';
import { towardsTarget } from '../cqi/resultsRules.js';

// Queries on plans take six parameters:
//   $1 user id, $2 state filter, $3 LGA filter, $4 facility filter,
//   $5 period start and $6 period end (plans started in that period).
// Queries on facilities take only the first four.
// Plans are limited to what the user may see (shared/permissions.js);
// the filters only narrow that further.
const FILTERS = `
  ($2::uuid IS NULL OR l.state_id = $2)
  AND ($3::uuid IS NULL OR f.lga_id = $3)
  AND ($4::uuid IS NULL OR f.id = $4)`;

const VISIBLE_PLANS = `
  visible_plans AS (
    SELECT p.id, p.facility_id, p.approval_status, p.created_at,
           f.name AS facility_name, f.lga_id, l.name AS lga_name,
           l.state_id, s.name AS state_name
    FROM cqi_plans p
    JOIN facilities f ON f.id = p.facility_id
    JOIN lgas l ON l.id = f.lga_id
    JOIN states s ON s.id = l.state_id
    WHERE (${PLAN_VIEW_SQL} OR ${GON_SEEN_SQL})
      AND NOT p.is_example
      AND ${FILTERS}
      AND ($5::date IS NULL OR p.created_at >= $5::date)
      AND ($6::date IS NULL OR p.created_at < $6::date)
  )`;

// Each activity with its latest accepted progress (validated or
// self-reported). No accepted update yet counts as 0%.
const ACTION_PROGRESS = `
  action_progress AS (
    SELECT a.id, a.plan_id, a.status, a.due_date,
           acc.progress_percent, acc.validation_status
    FROM action_plans a
    JOIN visible_plans vp ON vp.id = a.plan_id
    LEFT JOIN LATERAL (
      SELECT u.progress_percent, u.validation_status
      FROM action_updates u
      WHERE u.action_plan_id = a.id
        AND u.validation_status IN ('validated', 'self_reported')
      ORDER BY u.created_at DESC, u.id DESC
      LIMIT 1
    ) acc ON true
  )`;

const OVERDUE = `
  a.due_date < CURRENT_DATE AND a.status NOT IN ('completed', 'cancelled')`;

async function kpis(params) {
  const { rows } = await pool.query(
    `WITH ${VISIBLE_PLANS}, ${ACTION_PROGRESS}
     SELECT
       (SELECT count(*) FROM visible_plans)::int AS plans,
       (SELECT count(*) FROM cqi_objectives o JOIN visible_plans vp ON vp.id = o.plan_id)::int AS objectives,
       (SELECT count(*) FROM visible_plans vp
         WHERE NOT EXISTS (SELECT 1 FROM cqi_objectives o WHERE o.plan_id = vp.id))::int AS plans_without_objectives,
       (SELECT count(DISTINCT plan_id) FROM action_progress)::int AS plans_with_actions,
       count(a.id)::int AS actions,
       count(a.id) FILTER (WHERE ${OVERDUE})::int AS overdue_actions,
       coalesce(round(avg(coalesce(a.progress_percent, 0))), 0)::int AS accepted_progress,
       coalesce(round(sum(a.progress_percent) FILTER (WHERE a.validation_status = 'validated')
         / nullif(count(a.id), 0)), 0)::int AS validated_progress,
       coalesce(round(sum(a.progress_percent) FILTER (WHERE a.validation_status = 'self_reported')
         / nullif(count(a.id), 0)), 0)::int AS self_reported_progress,
       (SELECT count(DISTINCT state_id) FROM visible_plans)::int AS states_with_plans,
       (SELECT count(DISTINCT lga_id) FROM visible_plans)::int AS lgas_with_plans,
       (SELECT count(DISTINCT facility_id) FROM visible_plans)::int AS facilities_with_plans
     FROM action_progress a`,
    params
  );
  return rows[0];
}

async function facilitiesInScope(params) {
  const { rows } = await pool.query(
    `SELECT l.state_id, s.name AS state_name, f.lga_id, l.name AS lga_name,
            count(*)::int AS facilities
     FROM facilities f
     JOIN lgas l ON l.id = f.lga_id
     JOIN states s ON s.id = l.state_id
     WHERE (${PLAN_VIEW_SQL} OR ${GON_STATE_SQL}) AND ${FILTERS} AND f.is_active
     GROUP BY l.state_id, s.name, f.lga_id, l.name`,
    params.slice(0, 4)
  );
  return rows;
}

// The places the user may filter by: every active facility they can
// see, whatever filter is applied now, plus the years that have plans.
export async function filterOptions(userId) {
  const [{ rows }, years] = await Promise.all([
    pool.query(
      `SELECT l.state_id, s.name AS state_name, f.lga_id, l.name AS lga_name,
              f.id AS facility_id, f.name AS facility_name
       FROM facilities f
       JOIN lgas l ON l.id = f.lga_id
       JOIN states s ON s.id = l.state_id
       WHERE (${PLAN_VIEW_SQL} OR ${GON_STATE_SQL}) AND f.is_active
       ORDER BY s.name, l.name, f.name`,
      [userId]
    ),
    pool.query(
      `WITH ${VISIBLE_PLANS}
       SELECT min(extract(year FROM created_at))::int AS first_year
       FROM visible_plans`,
      [userId, null, null, null, null, null]
    )
  ]);

  const states = new Map();
  const lgas = new Map();
  for (const row of rows) {
    states.set(row.state_id, { id: row.state_id, name: row.state_name });
    lgas.set(row.lga_id, { id: row.lga_id, name: row.lga_name, state_id: row.state_id });
  }
  const thisYear = new Date().getFullYear();
  const firstYear = Math.min(years.rows[0]?.first_year ?? thisYear, thisYear);
  const yearList = [];
  for (let y = thisYear; y >= firstYear; y -= 1) yearList.push(y);

  return {
    states: [...states.values()],
    lgas: [...lgas.values()],
    facilities: rows.map(row => ({
      id: row.facility_id, name: row.facility_name, lga_id: row.lga_id
    })),
    years: yearList
  };
}

async function planStatus(params) {
  const { rows } = await pool.query(
    `WITH ${VISIBLE_PLANS}
     SELECT approval_status AS status, count(*)::int AS plans
     FROM visible_plans GROUP BY approval_status ORDER BY approval_status`,
    params
  );
  return rows;
}

// The review steps of the approval chains in scope, in chain order, with the
// plans now waiting at each step and how long they have waited. The chains
// are those of the chosen state, or of every state that has plans in scope;
// states differ, so a role that is a step in several chains is one stage.
async function pipeline(params) {
  const [pending, chains] = await Promise.all([
    pool.query(
      `WITH ${VISIBLE_PLANS}
       SELECT step.role_code, (SELECT r.name FROM roles r WHERE r.code = step.role_code) AS role_name,
              min(step.step_order)::int AS step_order, max(step.due_days)::int AS due_days,
              count(*)::int AS plans,
              count(*) FILTER (WHERE now() - waiting.since > make_interval(days => step.due_days))::int AS over_limit,
              coalesce(max(EXTRACT(day FROM now() - waiting.since)), 0)::int AS longest_wait_days
       FROM visible_plans vp
       JOIN cqi_plan_versions v ON v.plan_id = vp.id
       JOIN plan_approval_instances i ON i.plan_version_id = v.id AND i.status = 'pending'
       CROSS JOIN LATERAL (
         SELECT s ->> 'role_code' AS role_code,
                (s ->> 'step_order')::int AS step_order,
                coalesce((s ->> 'due_days')::int, 5) AS due_days
         FROM jsonb_array_elements(i.workflow_snapshot -> 'steps') s
         WHERE (s ->> 'step_order')::int = i.current_step
       ) step
       CROSS JOIN LATERAL (
         SELECT coalesce(max(pa.created_at), i.started_at) AS since
         FROM plan_approval_actions pa WHERE pa.instance_id = i.id
       ) waiting
       GROUP BY step.role_code
       ORDER BY min(step.step_order), step.role_code`,
      params
    ),
    pool.query(
      `WITH ${VISIBLE_PLANS},
       scope_states AS (
         SELECT DISTINCT state_id FROM visible_plans
         UNION SELECT $2::uuid WHERE $2::uuid IS NOT NULL
       ),
       chain_steps AS (
         SELECT ss.state_id, s.step_order, s.due_days, s.name AS step_name, r.code AS role_code, r.name AS role_name
         FROM scope_states ss
         JOIN LATERAL (
           SELECT w.id FROM approval_workflows w
           WHERE w.is_active AND w.state_id = ss.state_id AND w.program_id IS NULL
           ORDER BY w.created_at DESC LIMIT 1
         ) w ON true
         JOIN approval_workflow_steps s ON s.workflow_id = w.id
         JOIN roles r ON r.id = s.reviewer_role_id
       )
       SELECT cs.role_code, min(cs.role_name) AS role_name, min(cs.step_order)::int AS step_order,
              max(cs.due_days)::int AS due_days, array_agg(DISTINCT cs.step_name) AS step_names,
              (SELECT count(*) FROM scope_states)::int AS states,
              (SELECT count(DISTINCT state_id) FROM chain_steps)::int AS states_with_chain
       FROM chain_steps cs
       GROUP BY cs.role_code
       ORDER BY min(cs.step_order), cs.role_code`,
      params
    )
  ]);
  return mergeStages(chains.rows, pending.rows);
}

// Chain steps first, in chain order, each with its waiting plans; a stage a
// plan waits at that no chain in scope has now (the chain was changed after
// the plan was submitted) is kept, in its step position.
export function mergeStages(chainRows, pendingRows) {
  const waiting = new Map(pendingRows.map((row) => [row.role_code, row]));
  const stages = chainRows.map((step) => {
    const now = waiting.get(step.role_code);
    waiting.delete(step.role_code);
    return {
      role_code: step.role_code,
      role_name: step.role_name,
      step_name: step.step_names?.length === 1 ? step.step_names[0] : null,
      step_order: step.step_order,
      due_days: now?.due_days ?? step.due_days,
      plans: now?.plans ?? 0,
      over_limit: now?.over_limit ?? 0,
      longest_wait_days: now?.longest_wait_days ?? 0
    };
  });
  for (const row of waiting.values()) stages.push({ ...row, step_name: null });
  stages.sort((a, b) => a.step_order - b.step_order);
  const first = chainRows[0];
  return {
    stages,
    states: first?.states ?? 0,
    states_with_chain: first?.states_with_chain ?? 0
  };
}

async function facilityRows(params) {
  const { rows } = await pool.query(
    `WITH ${VISIBLE_PLANS}, ${ACTION_PROGRESS}
     SELECT vp.facility_id, vp.facility_name, vp.lga_id, vp.lga_name,
            vp.state_id, vp.state_name,
            count(DISTINCT vp.id)::int AS plans,
            array_agg(DISTINCT vp.approval_status) AS statuses,
            count(a.id)::int AS actions,
            round(avg(coalesce(a.progress_percent, 0)) FILTER (WHERE a.id IS NOT NULL))::int AS accepted_progress,
            count(a.id) FILTER (WHERE ${OVERDUE})::int AS overdue_actions
     FROM visible_plans vp
     LEFT JOIN action_progress a ON a.plan_id = vp.id
     GROUP BY vp.facility_id, vp.facility_name, vp.lga_id, vp.lga_name, vp.state_id, vp.state_name
     ORDER BY plans DESC, vp.facility_name`,
    params
  );
  return rows.map(({ statuses, ...row }) => ({
    ...row,
    approval_status: statuses.length === 1 ? statuses[0] : 'mixed'
  }));
}

// Average accepted progress at the end of each of the last 12 months, using
// the updates that existed at that time.
async function trend(params) {
  const { rows } = await pool.query(
    `WITH ${VISIBLE_PLANS},
     months AS (
       -- The months of the chosen period up to today, or the last 12 months.
       SELECT gs::date AS month_start
       FROM generate_series(
         date_trunc('month', coalesce($5::date, (now() - interval '11 months')::date)),
         date_trunc('month', least(coalesce(($6::date - 1), now()::date), now()::date)),
         interval '1 month') gs
     )
     SELECT to_char(m.month_start, 'YYYY-MM') AS month,
            count(a.id)::int AS actions,
            CASE WHEN count(a.id) = 0 THEN NULL
                 ELSE round(avg(coalesce(acc.progress_percent, 0)))::int END AS accepted_progress
     FROM months m
     LEFT JOIN action_plans a
       ON a.plan_id IN (SELECT id FROM visible_plans)
      AND a.created_at < m.month_start + interval '1 month'
     LEFT JOIN LATERAL (
       SELECT u.progress_percent
       FROM action_updates u
       WHERE u.action_plan_id = a.id
         AND u.validation_status IN ('validated', 'self_reported')
         AND u.created_at < m.month_start + interval '1 month'
       ORDER BY u.created_at DESC, u.id DESC
       LIMIT 1
     ) acc ON true
     GROUP BY m.month_start
     ORDER BY m.month_start`,
    params
  );
  return rows;
}

// Progress reported by team members that this user, as Facility Focal
// Person, still has to validate. Ignores the dashboard filters on purpose:
// it is the user's own to-do count.
async function pendingValidations(userId) {
  const { rows } = await pool.query(
    `SELECT count(*)::int AS pending
     FROM action_updates u
     JOIN action_plans a ON a.id = u.action_plan_id
     JOIN cqi_plans p ON p.id = a.plan_id
     JOIN user_role_assignments ra ON ra.user_id = $1
       AND ra.scope_type = 'facility' AND ra.facility_id = p.facility_id
     JOIN roles r ON r.id = ra.role_id AND r.code = 'facility_focal'
     WHERE u.validation_status = 'pending' AND u.updated_by <> $1`,
    [userId]
  );
  return rows[0].pending;
}

// Plans waiting at an approval step this user is entitled to act on: the
// step's role at the step's level over the plan's facility (approvals/chains.js).
async function awaitingMyReview(userId) {
  const { rows } = await pool.query(
    `SELECT count(DISTINCT p.id)::int AS plans
     FROM cqi_plans p
     JOIN facilities f ON f.id = p.facility_id
     JOIN lgas l ON l.id = f.lga_id
     JOIN cqi_plan_versions v ON v.plan_id = p.id
     JOIN plan_approval_instances i ON i.plan_version_id = v.id AND i.status = 'pending'
     JOIN LATERAL (
       SELECT s ->> 'role_code' AS role_code, ${STEP_LEVEL_SQL('s')} AS level_code
       FROM jsonb_array_elements(i.workflow_snapshot -> 'steps') s
       WHERE (s ->> 'step_order')::int = i.current_step
     ) step ON true
     JOIN user_role_assignments a ON a.user_id = $1
     JOIN roles r ON r.id = a.role_id AND r.code = step.role_code
     JOIN org_units au ON au.id = a.org_unit_id
     JOIN org_unit_levels alv ON alv.id = au.level_id AND alv.code = step.level_code
     JOIN org_units fu ON fu.id = f.org_unit_id
     WHERE fu.id = au.id OR fu.ancestor_ids @> ARRAY[au.id]`,
    [userId]
  );
  return rows[0].plans;
}

// Plans and activities started this calendar quarter and last (objectives
// carry no date of their own),
// in the user's scope and filters (the Year/Quarter filter is ignored here).
async function quarterCounts(params) {
  const { rows } = await pool.query(
    `WITH ${VISIBLE_PLANS},
     q AS (SELECT date_trunc('quarter', now()) AS this_start,
                  date_trunc('quarter', now()) - interval '3 months' AS last_start)
     SELECT
       (SELECT count(*) FROM visible_plans, q WHERE created_at >= q.this_start)::int AS plans_this,
       (SELECT count(*) FROM visible_plans, q WHERE created_at >= q.last_start AND created_at < q.this_start)::int AS plans_last,
       (SELECT count(*) FROM action_plans a JOIN visible_plans vp ON vp.id = a.plan_id, q WHERE a.created_at >= q.this_start)::int AS actions_this,
       (SELECT count(*) FROM action_plans a JOIN visible_plans vp ON vp.id = a.plan_id, q WHERE a.created_at >= q.last_start AND a.created_at < q.this_start)::int AS actions_last`,
    [...params.slice(0, 4), null, null]
  );
  return rows[0] ?? { plans_this: 0, plans_last: 0, actions_this: 0, actions_last: 0 };
}

// User administration figures for Super Admin (all states) and State CQI
// Coordinator (own states).
async function userAdministration(admin) {
  const states = [...admin.coordinatorStates];
  const [pending, unassigned, byRole, suspended] = await Promise.all([
    pool.query(
      `SELECT count(*)::int AS pending,
              min(rr.created_at) AS oldest
       FROM user_registration_requests rr
       JOIN users u ON u.id = rr.user_id
       WHERE u.account_status = 'pending'
         AND ($1::boolean OR rr.requested_state_id = ANY($2::uuid[]))`,
      [admin.superAdmin, states]
    ),
    pool.query(
      `SELECT count(*)::int AS users
       FROM users u
       LEFT JOIN user_registration_requests rr ON rr.user_id = u.id
       WHERE u.account_status = 'approved' AND u.is_active
         AND NOT EXISTS (SELECT 1 FROM user_role_assignments a WHERE a.user_id = u.id)
         AND ($1::boolean OR rr.requested_state_id = ANY($2::uuid[]))`,
      [admin.superAdmin, states]
    ),
    pool.query(
      `SELECT r.code AS role_code, r.name AS role_name, count(DISTINCT a.user_id)::int AS users
       FROM user_role_assignments a
       JOIN roles r ON r.id = a.role_id
       LEFT JOIN facilities f ON f.id = a.facility_id
       LEFT JOIN lgas l ON l.id = coalesce(a.lga_id, f.lga_id)
       WHERE $1::boolean OR coalesce(a.state_id, l.state_id) = ANY($2::uuid[])
       GROUP BY r.code, r.name
       ORDER BY r.name`,
      [admin.superAdmin, states]
    ),
    pool.query(
      `SELECT count(DISTINCT u.id)::int AS users
       FROM users u
       LEFT JOIN user_role_assignments a ON a.user_id = u.id
       LEFT JOIN facilities f ON f.id = a.facility_id
       LEFT JOIN lgas l ON l.id = coalesce(a.lga_id, f.lga_id)
       WHERE u.account_status = 'suspended'
         AND ($1::boolean OR coalesce(a.state_id, l.state_id) = ANY($2::uuid[]))`,
      [admin.superAdmin, states]
    )
  ]);

  return {
    pending_registrations: pending.rows[0].pending,
    oldest_pending_registration: pending.rows[0].oldest,
    users_without_role: unassigned.rows[0].users,
    users_by_role: byRole.rows,
    suspended_users: suspended.rows[0]?.users ?? 0
  };
}

// Latest events, newest first. The Super Administrator sees every event;
// everyone else sees events and progress updates on plans they can open.
// Never includes metadata (reasons, emails) beyond what the screen shows.
async function recentActivity(params, everything) {
  const { rows } = await pool.query(
    `WITH ${VISIBLE_PLANS},
     events AS (
       SELECT al.event_code, al.entity_type, al.created_at, u.full_name AS actor_name,
              coalesce(p.reference_no, ap.reference_no) AS reference,
              CASE WHEN al.event_code IN ('cqi.plan.submitted', 'cqi.approval.approve', 'cqi.approval.request_revision', 'cqi.approval.reject')
                   THEN al.metadata ->> 'role' END AS detail
       FROM audit_logs al
       LEFT JOIN users u ON u.id = al.actor_id
       LEFT JOIN cqi_plans p ON al.entity_type = 'cqi_plan' AND p.id = al.entity_id
       LEFT JOIN action_plans ap ON al.entity_type = 'action_plan' AND ap.id = al.entity_id
       WHERE $7::boolean
          OR (al.entity_type = 'cqi_plan' AND al.entity_id IN (SELECT id FROM visible_plans))
          OR (al.entity_type = 'action_plan' AND ap.plan_id IN (SELECT id FROM visible_plans))
       ORDER BY al.created_at DESC
       LIMIT 8
     ),
     progress AS (
       SELECT 'progress.updated'::text AS event_code, 'action_plan'::text AS entity_type, au.created_at,
              u.full_name AS actor_name, a.reference_no AS reference, au.progress_percent::text AS detail
       FROM action_updates au
       JOIN action_plans a ON a.id = au.action_plan_id
       JOIN visible_plans vp ON vp.id = a.plan_id
       LEFT JOIN users u ON u.id = au.updated_by
       ORDER BY au.created_at DESC
       LIMIT 8
     )
     SELECT * FROM (SELECT * FROM events UNION ALL SELECT * FROM progress) x
     ORDER BY created_at DESC
     LIMIT 8`,
    [...params, everything]
  );
  return rows;
}

// Totals per state, for ranking states when no state is chosen.
function groupByState(lgas) {
  const states = new Map();
  for (const l of lgas) {
    const s = states.get(l.state_id) ?? { state_id: l.state_id, state_name: l.state_name, facilities: 0, facilities_with_plans: 0, plans: 0, actions: 0, progress_total: 0 };
    s.facilities += l.facilities;
    s.facilities_with_plans += l.facilities_with_plans;
    s.plans += l.plans;
    s.actions += l.actions;
    s.progress_total += (l.accepted_progress ?? 0) * l.actions;
    states.set(l.state_id, s);
  }
  return [...states.values()].map(({ progress_total, ...s }) => ({
    ...s,
    accepted_progress: s.actions ? Math.round(progress_total / s.actions) : null
  })).sort((a, b) => (b.accepted_progress ?? -1) - (a.accepted_progress ?? -1) || a.state_name.localeCompare(b.state_name));
}

function groupByLga(facilityTotals, facilities) {
  const lgas = new Map(
    facilityTotals.map(row => [row.lga_id, {
      state_id: row.state_id,
      state_name: row.state_name,
      lga_id: row.lga_id,
      lga_name: row.lga_name,
      facilities: row.facilities,
      facilities_with_plans: 0,
      plans: 0,
      actions: 0,
      progress_total: 0
    }])
  );

  for (const row of facilities) {
    const lga = lgas.get(row.lga_id) ?? {
      state_id: row.state_id,
      state_name: row.state_name,
      lga_id: row.lga_id,
      lga_name: row.lga_name,
      facilities: 0,
      facilities_with_plans: 0,
      plans: 0,
      actions: 0,
      progress_total: 0
    };
    lga.facilities_with_plans += 1;
    lga.plans += row.plans;
    lga.actions += row.actions;
    lga.progress_total += (row.accepted_progress ?? 0) * row.actions;
    lgas.set(row.lga_id, lga);
  }

  // accepted_progress is null when the LGA has no activities, so "no
  // activities yet" is never shown as 0% progress.
  return [...lgas.values()]
    .map(({ progress_total, ...lga }) => ({
      ...lga,
      accepted_progress: lga.actions ? Math.round(progress_total / lga.actions) : null
    }))
    .sort((a, b) =>
      (b.accepted_progress ?? -1) - (a.accepted_progress ?? -1) ||
      b.facilities_with_plans - a.facilities_with_plans ||
      a.lga_name.localeCompare(b.lga_name)
    );
}

/**
 * Build the dashboard summary for one user.
 *
 * @param {string} userId
 * @param {Array} roles - from rolesFor(userId)
 * @param {{ stateId?: string, lgaId?: string, facilityId?: string, year?: number, quarter?: number }} filters
 */
export function periodOf(year, quarter) {
  if (!year) return [null, null];
  const startMonth = quarter ? (quarter - 1) * 3 : 0;
  const months = quarter ? 3 : 12;
  const pad = (n) => String(n).padStart(2, '0');
  const start = `${year}-${pad(startMonth + 1)}-01`;
  const endMonth = startMonth + months;
  const end = endMonth >= 12 ? `${year + 1}-01-01` : `${year}-${pad(endMonth + 1)}-01`;
  return [start, end];
}

// Recommendations waiting for this user, and those they made that are still
// open (requirements section 12).
async function recommendationCounts(userId) {
  const { rows } = await pool.query(
    `SELECT
       count(*) FILTER (WHERE ${RESPONDS_SQL} AND r.status IN ('open', 'acknowledged'))::int AS for_me,
       count(*) FILTER (WHERE r.author_id = $1 AND r.status IN ('open', 'acknowledged'))::int AS made_open
     FROM recommendations r`,
    [userId]
  );
  return rows[0] ?? { for_me: 0, made_open: 0 };
}

// Results waiting for this M&E Officer to verify (requirements section 13).
async function resultsToVerify(userId) {
  const { rows } = await pool.query(
    `SELECT count(*)::int AS n
     FROM objective_results r
     JOIN cqi_plans p ON p.id = r.plan_id AND NOT p.is_example
     JOIN facilities f ON f.id = p.facility_id
     WHERE r.status = 'submitted' AND ${ME_COVERS_SQL}`,
    [userId]
  );
  return rows[0]?.n ?? 0;
}

export async function dashboardSummary(userId, roles, filters = {}) {
  const [periodStart, periodEnd] = periodOf(filters.year, filters.quarter);
  const params = [
    userId,
    filters.stateId ?? null,
    filters.lgaId ?? null,
    filters.facilityId ?? null,
    periodStart,
    periodEnd
  ];

  const admin = {
    superAdmin: roles.some(r => r.code === ROLES.SUPER_ADMIN && r.scope_type === 'national'),
    coordinatorStates: new Set(
      roles
        .filter(r => r.code === ROLES.STATE_COORDINATOR && r.scope_type === 'state')
        .map(r => r.state_id)
    )
  };
  const isUserAdmin = admin.superAdmin || admin.coordinatorStates.size > 0;

  const [
    totals, facilityTotals, statuses, stages, facilities, monthly,
    validations, myReviews, users, activity, quarters, options, recs, toVerify
  ] = await Promise.all([
    kpis(params),
    facilitiesInScope(params),
    planStatus(params),
    pipeline(params),
    facilityRows(params),
    trend(params),
    pendingValidations(userId),
    awaitingMyReview(userId),
    isUserAdmin ? userAdministration(admin) : null,
    recentActivity(params, admin.superAdmin),
    quarterCounts(params),
    filterOptions(userId),
    recommendationCounts(userId),
    roles.some(r => r.code === 'me_officer') ? resultsToVerify(userId) : 0
  ]);
  const byLga = groupByLga(facilityTotals, facilities);

  return {
    generated_at: new Date().toISOString(),
    filters: {
      state_id: params[1],
      lga_id: params[2],
      facility_id: params[3],
      year: filters.year ?? null,
      quarter: filters.quarter ?? null
    },
    options,
    quarters,
    kpis: {
      ...totals,
      facilities_in_scope: facilityTotals.reduce((sum, row) => sum + row.facilities, 0),
      pending_validations: validations
    },
    attention: {
      plans_awaiting_my_review: myReviews,
      overdue_actions: totals.overdue_actions,
      pending_validations: validations,
      pending_registrations: users?.pending_registrations ?? null,
      oldest_pending_registration: users?.oldest_pending_registration ?? null,
      users_without_role: users?.users_without_role ?? null,
      recommendations_for_me: recs.for_me,
      recommendations_made_open: recs.made_open,
      results_to_verify: toVerify
    },
    plan_status: statuses,
    pipeline: stages.stages,
    pipeline_chains: { states: stages.states, states_with_chain: stages.states_with_chain },
    by_lga: byLga,
    by_state: groupByState(byLga),
    facilities,
    trend: monthly,
    users_by_role: users?.users_by_role ?? null,
    suspended_users: users?.suspended_users ?? null,
    recent_activity: activity
  };
}

// The GON Administrator's part of the dashboard (agreed 16 November 2026):
// plans waiting for their final approval, what they decided, and how the
// state's approved plans are doing. Same filters as the rest of the
// dashboard; only plans that reached GON review in the user's state.
export async function gonOverview(userId, filters = {}) {
  const [periodStart, periodEnd] = periodOf(filters.year, filters.quarter);
  const params = [userId, filters.stateId ?? null, filters.lgaId ?? null, filters.facilityId ?? null, periodStart, periodEnd];

  const waiting = (await pool.query(
    `WITH ${VISIBLE_PLANS}
     SELECT vp.id, i.started_at,
            (SELECT max(x.created_at) FROM plan_approval_actions x WHERE x.instance_id = i.id AND x.step_order < i.current_step) AS since,
            (SELECT (s ->> 'due_days')::int FROM jsonb_array_elements(i.workflow_snapshot -> 'steps') s
              WHERE (s ->> 'step_order')::int = i.current_step) AS due_days
     FROM visible_plans vp
     JOIN cqi_plan_versions v ON v.plan_id = vp.id
     JOIN plan_approval_instances i ON i.plan_version_id = v.id AND i.status = 'pending'
     WHERE EXISTS (SELECT 1 FROM jsonb_array_elements(i.workflow_snapshot -> 'steps') s
                   WHERE (s ->> 'step_order')::int = i.current_step AND s ->> 'role_code' = 'gon_administrator')`,
    params
  )).rows;
  const now = Date.now();
  const days = waiting.map((w) => Math.floor((now - new Date(w.since || w.started_at).getTime()) / 86400000));
  const overdue = waiting.filter((w, i) => days[i] >= (w.due_days || 5)).length;

  const decided = (await pool.query(
    `WITH ${VISIBLE_PLANS}
     SELECT pa.action, count(DISTINCT vp.id)::int AS plans
     FROM visible_plans vp
     JOIN cqi_plan_versions v ON v.plan_id = vp.id
     JOIN plan_approval_instances i ON i.plan_version_id = v.id
     JOIN plan_approval_actions pa ON pa.instance_id = i.id AND pa.actor_id = $1
     GROUP BY pa.action`,
    params
  )).rows;
  const decidedBy = Object.fromEntries(decided.map((d) => [d.action, d.plans]));

  const plans = (await pool.query(
    `WITH ${VISIBLE_PLANS}, ${ACTION_PROGRESS}
     SELECT p.id, p.reference_no, p.title, p.implementation_status, vp.facility_name, vp.lga_name,
            (SELECT max(pa.created_at) FROM cqi_plan_versions v JOIN plan_approval_instances i ON i.plan_version_id = v.id
               JOIN plan_approval_actions pa ON pa.instance_id = i.id AND pa.action = 'approve'
              WHERE v.plan_id = p.id) AS approved_at,
            (SELECT round(avg(coalesce(ap.progress_percent, 0)))::int FROM action_progress ap WHERE ap.plan_id = p.id) AS progress,
            (SELECT count(*)::int FROM action_plans a WHERE a.plan_id = p.id AND ${OVERDUE}) AS overdue_actions,
            o.unit, o.target::float8 AS target, o.baseline::float8 AS planned_baseline,
            b.value::float8 AS baseline, b.status AS baseline_status,
            r.value::float8 AS latest, r.kind AS latest_kind, r.status AS latest_status
     FROM visible_plans vp
     JOIN cqi_plans p ON p.id = vp.id
     LEFT JOIN LATERAL (
       SELECT * FROM cqi_objectives o WHERE o.plan_id = p.id ORDER BY o.target_date ASC NULLS LAST, o.id LIMIT 1
     ) o ON true
     LEFT JOIN objective_results b ON b.objective_id = o.id AND b.kind = 'baseline'
     LEFT JOIN LATERAL (
       SELECT x.value, x.kind, x.status FROM objective_results x
       WHERE x.objective_id = o.id AND x.kind IN ('monthly', 'endline')
       ORDER BY CASE x.kind WHEN 'endline' THEN 1 ELSE 0 END DESC, x.period_end DESC LIMIT 1
     ) r ON true
     WHERE vp.approval_status = 'approved'
     ORDER BY CASE WHEN p.implementation_status IN ('completed', 'closed') THEN 1 ELSE 0 END, approved_at DESC NULLS LAST
     LIMIT 50`,
    params
  )).rows.map((row) => {
    const baseline = row.baseline ?? row.planned_baseline;
    return {
      ...row,
      completed: ['completed', 'closed'].includes(row.implementation_status),
      baseline,
      towards_target: row.latest == null ? null : towardsTarget(baseline, row.latest, row.target)
    };
  });

  const carrying = plans.filter((p) => !p.completed);
  return {
    waiting: waiting.length,
    waiting_overdue: overdue,
    oldest_waiting_days: days.length ? Math.max(...days) : null,
    approved_by_me: decidedBy.approve ?? 0,
    returned_by_me: decidedBy.request_revision ?? 0,
    rejected_by_me: decidedBy.reject ?? 0,
    carrying_out: carrying.length,
    completed: plans.length - carrying.length,
    average_progress: carrying.length ? Math.round(carrying.reduce((s, p) => s + (p.progress ?? 0), 0) / carrying.length) : null,
    with_overdue_activities: carrying.filter((p) => p.overdue_actions > 0).length,
    plans
  };
}
