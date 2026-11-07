import { pool } from '../../config/db.js';
import { PLAN_VIEW_SQL, GON_REVIEW_SQL, ROLES } from '../shared/permissions.js';

// Every query takes the same four parameters:
//   $1 user id, $2 state filter, $3 LGA filter, $4 facility filter.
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
    WHERE (${PLAN_VIEW_SQL} OR ${GON_REVIEW_SQL})
      AND ${FILTERS}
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
     WHERE ${PLAN_VIEW_SQL} AND ${FILTERS}
     GROUP BY l.state_id, s.name, f.lga_id, l.name`,
    params
  );
  return rows;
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

// Plans currently in review, with the stage they are waiting at and how
// long they have waited at that stage.
async function pipeline(params) {
  const { rows } = await pool.query(
    `WITH ${VISIBLE_PLANS}
     SELECT step.role_code, step.step_order, step.due_days,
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
     GROUP BY step.role_code, step.step_order, step.due_days
     ORDER BY step.step_order`,
    params
  );
  return rows;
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
       SELECT (date_trunc('month', now()) - make_interval(months => n))::date AS month_start
       FROM generate_series(0, 11) n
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

// Plans waiting at an approval step this user is entitled to act on.
async function awaitingMyReview(userId) {
  const { rows } = await pool.query(
    `SELECT count(DISTINCT p.id)::int AS plans
     FROM cqi_plans p
     JOIN facilities f ON f.id = p.facility_id
     JOIN lgas l ON l.id = f.lga_id
     JOIN cqi_plan_versions v ON v.plan_id = p.id
     JOIN plan_approval_instances i ON i.plan_version_id = v.id AND i.status = 'pending'
     JOIN LATERAL (
       SELECT s ->> 'role_code' AS role_code
       FROM jsonb_array_elements(i.workflow_snapshot -> 'steps') s
       WHERE (s ->> 'step_order')::int = i.current_step
     ) step ON true
     JOIN user_role_assignments a ON a.user_id = $1
     JOIN roles r ON r.id = a.role_id AND r.code = step.role_code
     WHERE (r.code = 'lga_supervisor' AND a.scope_type = 'lga' AND a.lga_id = f.lga_id)
        OR (r.code IN ('state_coordinator', 'gon_administrator')
            AND a.scope_type = 'state' AND a.state_id = l.state_id)`,
    [userId]
  );
  return rows[0].plans;
}

// User administration figures for Super Admin (all states) and State CQI
// Coordinator (own states).
async function userAdministration(admin) {
  const states = [...admin.coordinatorStates];
  const [pending, unassigned, byRole] = await Promise.all([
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
    )
  ]);

  return {
    pending_registrations: pending.rows[0].pending,
    oldest_pending_registration: pending.rows[0].oldest,
    users_without_role: unassigned.rows[0].users,
    users_by_role: byRole.rows
  };
}

async function recentActivity() {
  const { rows } = await pool.query(
    `SELECT al.event_code, al.entity_type, al.entity_id, al.metadata,
            al.created_at, u.full_name AS actor_name
     FROM audit_logs al
     LEFT JOIN users u ON u.id = al.actor_id
     ORDER BY al.created_at DESC
     LIMIT 8`
  );
  return rows;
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
 * @param {{ stateId?: string, lgaId?: string, facilityId?: string }} filters
 */
export async function dashboardSummary(userId, roles, filters = {}) {
  const params = [
    userId,
    filters.stateId ?? null,
    filters.lgaId ?? null,
    filters.facilityId ?? null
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
    validations, myReviews, users, activity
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
    admin.superAdmin ? recentActivity() : null
  ]);

  return {
    generated_at: new Date().toISOString(),
    filters: {
      state_id: params[1],
      lga_id: params[2],
      facility_id: params[3]
    },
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
      users_without_role: users?.users_without_role ?? null
    },
    plan_status: statuses,
    pipeline: stages,
    by_lga: groupByLga(facilityTotals, facilities),
    facilities,
    trend: monthly,
    users_by_role: users?.users_by_role ?? null,
    recent_activity: activity
  };
}
