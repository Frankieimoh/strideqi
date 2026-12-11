// The agreed role table (requirements v1.1, section 5) expressed as code.
// Every role rule in the backend should come from here, so the table and the
// code cannot drift apart.

export const ROLES = Object.freeze({
  SUPER_ADMIN: 'super_admin',
  NATIONAL_ADMIN: 'national_admin',
  STATE_ADMIN: 'state_admin',
  STATE_COORDINATOR: 'state_coordinator',
  LGA_SUPERVISOR: 'lga_supervisor',
  FACILITY_FOCAL: 'facility_focal',
  FACILITY_TEAM_MEMBER: 'facility_team_member',
  ME_OFFICER: 'me_officer',
  GON_ADMINISTRATOR: 'gon_administrator'
});

// Scopes each role may be assigned at.
export const ROLE_SCOPES = Object.freeze({
  super_admin: ['national'],
  national_admin: ['national'],
  state_admin: ['state'],
  state_coordinator: ['state'],
  gon_administrator: ['state'],
  lga_supervisor: ['lga'],
  facility_focal: ['facility'],
  facility_team_member: ['facility'],
  me_officer: ['national', 'state', 'lga']
});

// Roles that can read every plan inside their scope. GON is deliberately
// absent: GON only sees plans waiting at the GON approval step.
export const PLAN_VIEWER_ROLES = new Set([
  'super_admin',
  'national_admin',
  'state_admin',
  'state_coordinator',
  'lga_supervisor',
  'facility_focal',
  'facility_team_member',
  'me_officer'
]);

// Roles a State CQI Coordinator may assign inside their own state.
export const COORDINATOR_ASSIGNABLE_ROLES = new Set([
  'lga_supervisor',
  'facility_focal',
  'facility_team_member',
  'me_officer'
]);

// Roles that are never assigned through the application.
export const UNASSIGNABLE_ROLES = new Set(['super_admin']);

// Roles only a Super Administrator may assign, edit or remove.
export const SUPER_ADMIN_ONLY_ROLES = new Set([
  'super_admin',
  'national_admin',
  'state_admin',
  'state_coordinator',
  'gon_administrator'
]);

// Roles the Super Administrator added (migration 029), and the rules of every
// role (migration 030: plan_access, can_edit_facilities, can_assign_roles,
// levels). They come from the roles table: kept here in memory, loaded when
// the server starts and again after each change (see shared/roleCatalog.js).
export const CUSTOM_ROLES = new Map();
export const ROLE_RULES = new Map();

// Roles whose job is fixed in the code: only their name and description can
// change. Every other role is shaped by the Super Administrator.
export const FIXED_JOB_ROLES = new Set(['super_admin', 'facility_focal', 'facility_team_member', 'me_officer']);

// What the built-in roles did before migration 030. Used until the roles
// table has been read (and by the unit tests, which have no database).
const BUILTIN_DEFAULTS = Object.freeze(Object.fromEntries(Object.entries(ROLE_SCOPES).map(([code, levels]) => [code, {
  code,
  levels,
  is_active: true,
  plan_access: code === 'gon_administrator' ? 'at_step' : 'area',
  can_edit_facilities: code === 'state_coordinator',
  can_assign_roles: code === 'state_coordinator',
  can_set_chain: code === 'state_coordinator'
}])));

export function setCustomRoles(rows) {
  CUSTOM_ROLES.clear();
  for (const r of rows) CUSTOM_ROLES.set(r.code, r);
}

export function setRoleRules(rows) {
  ROLE_RULES.clear();
  for (const r of rows) ROLE_RULES.set(r.code, r);
}

const activeCustom = (code) => {
  const role = CUSTOM_ROLES.get(code);
  return role?.is_active ? role : null;
};

/** The rules of an active role: from the roles table, else the built-in defaults. */
export function roleRule(code) {
  const r = ROLE_RULES.get(code);
  if (r) return r.is_active ? { ...BUILTIN_DEFAULTS[code], ...r } : null;
  return BUILTIN_DEFAULTS[code] || activeCustom(code) && { plan_access: activeCustom(code).can_view_plans ? 'area' : 'none', ...activeCustom(code) } || null;
}

/** The levels a role is given at: fixed for fixed-job roles, else from the roles table. */
export const roleLevels = (roleCode) =>
  FIXED_JOB_ROLES.has(roleCode) ? ROLE_SCOPES[roleCode] ?? [] : roleRule(roleCode)?.levels ?? [];

/** A role that may be given to someone (built-in or an active added role). */
export const isAssignableRole = (roleCode) =>
  !UNASSIGNABLE_ROLES.has(roleCode) && roleLevels(roleCode).length > 0;

/** Built-in roles only the Super Administrator gives, and every added role. */
export const isSuperAdminOnlyRole = (roleCode) =>
  SUPER_ADMIN_ONLY_ROLES.has(roleCode) || CUSTOM_ROLES.has(roleCode);

/** Holders of the role see all the plans in their area. */
export const isPlanViewerRole = (roleCode) =>
  FIXED_JOB_ROLES.has(roleCode) ? PLAN_VIEWER_ROLES.has(roleCode) : roleRule(roleCode)?.plan_access === 'area';

/** Holders of the role see a plan only once it reaches a step of theirs. */
export const seesPlansAtStep = (roleCode) =>
  !FIXED_JOB_ROLES.has(roleCode) && roleRule(roleCode)?.plan_access === 'at_step';

/** Holders of the role edit facilities in their state (state-level assignments). */
export const canEditFacilitiesRole = (roleCode) =>
  !FIXED_JOB_ROLES.has(roleCode) && Boolean(roleRule(roleCode)?.can_edit_facilities);

/** Holders of the role set the approval chain of their state (state-level assignments). */
export const canSetChainRole = (roleCode) =>
  !FIXED_JOB_ROLES.has(roleCode) && Boolean(roleRule(roleCode)?.can_set_chain);

/** Holders of the role give roles to people in their state (state-level assignments). */
export const canAssignRolesRole = (roleCode) =>
  !FIXED_JOB_ROLES.has(roleCode) && Boolean(roleRule(roleCode)?.can_assign_roles);

export function isValidRoleScope(roleCode, scopeType) {
  return roleLevels(roleCode).includes(scopeType);
}

export const isSuperAdminAssignment = (assignment) =>
  assignment.code === ROLES.SUPER_ADMIN && assignment.scope_type === 'national';

/**
 * Whether an administrator may assign roleCode at scopeType.
 * Geography (is the target inside the administrator's state?) is checked
 * separately by the caller, because it needs a database lookup.
 *
 * @param {{ superAdmin: boolean, coordinatorStates: Set<string> }} admin
 */
export function canAssignRole(admin, roleCode, scopeType) {
  if (UNASSIGNABLE_ROLES.has(roleCode)) return false;
  if (!isValidRoleScope(roleCode, scopeType)) return false;
  if (admin.superAdmin) return true;

  return admin.coordinatorStates.size > 0 &&
    COORDINATOR_ASSIGNABLE_ROLES.has(roleCode) &&
    scopeType !== 'national';
}

/**
 * Whether an assignment grants read access to a facility's plans.
 *
 * @param {{ code: string, scope_type: string, state_id: string|null, lga_id: string|null, facility_id: string|null }} role
 * @param {{ id: string, lga_id: string, state_id: string }} facility
 */
export function roleCanViewFacility(role, facility) {
  if (!isPlanViewerRole(role.code)) return false;

  return (
    role.scope_type === 'national' ||
    (role.scope_type === 'state' && role.state_id === facility.state_id) ||
    (role.scope_type === 'lga' && role.lga_id === facility.lga_id) ||
    (role.scope_type === 'facility' && role.facility_id === facility.id)
  );
}

/**
 * Plan content (plans, objectives, actions) is written only by the
 * Facility CQI Focal Person assigned to that facility.
 */
export const roleCanEditFacilityPlans = (role, facility) =>
  role.code === ROLES.FACILITY_FOCAL &&
  role.scope_type === 'facility' &&
  role.facility_id === facility.id;

// Before org units (kept until every module has moved over, and used by
// npm run check:org-units to compare old and new answers).
// SQL fragment matching roleCanViewFacility. Expects the user id as $1 and
// aliases f (facilities) and l (lgas) in the outer query, so it works for
// facility queries and for plan queries joined to their facility.
export const PLAN_VIEW_LEGACY_SQL = `
  EXISTS (
    SELECT 1
    FROM user_role_assignments a
    JOIN roles r ON r.id = a.role_id
    WHERE a.user_id = $1
      AND r.code IN (${[...PLAN_VIEWER_ROLES].map(code => `'${code}'`).join(', ')})
      AND (
        a.scope_type = 'national'
        OR (a.scope_type = 'state' AND a.state_id = l.state_id)
        OR (a.scope_type = 'lga' AND a.lga_id = f.lga_id)
        OR (a.scope_type = 'facility' AND a.facility_id = f.id)
      )
  )`;

// SQL fragment: the plan is waiting at the GON step and the user is the GON
// Administrator for the plan's state. Same parameter and alias expectations.
// SQL: the user ($1) is a GON Administrator of the plan's state (aliases p,
// l) and the plan has reached GON review at some point: waiting for it now,
// approved, or returned or not approved by GON. GON Administrators read these
// plans (agreed 16 November 2026); drafts and plans still at LGA or State
// review stay hidden from them. GON_REVIEW_SQL below is the narrower "waiting
// for GON now" queue.
export const GON_SEEN_LEGACY_SQL = `
  EXISTS (
    SELECT 1
    FROM user_role_assignments ga
    JOIN roles gr ON gr.id = ga.role_id
    WHERE ga.user_id = $1
      AND gr.code = 'gon_administrator'
      AND ga.scope_type = 'state'
      AND ga.state_id = l.state_id
      AND NOT p.is_example
      AND (
        p.approval_status = 'approved'
        OR EXISTS (
          SELECT 1
          FROM cqi_plan_versions gv
          JOIN plan_approval_instances gi ON gi.plan_version_id = gv.id
          WHERE gv.plan_id = p.id
            AND EXISTS (
              SELECT 1 FROM jsonb_array_elements(gi.workflow_snapshot -> 'steps') gs
              WHERE (gs ->> 'step_order')::int = gi.current_step
                AND gs ->> 'role_code' = 'gon_administrator'
            )
        )
      )
  )`;

// SQL: the user ($1) is a GON Administrator of the state l.state_id. Used for
// the facilities a GON Administrator's dashboard counts and filters by.
export const GON_STATE_LEGACY_SQL = `
  EXISTS (
    SELECT 1 FROM user_role_assignments ga JOIN roles gr ON gr.id = ga.role_id
    WHERE ga.user_id = $1 AND gr.code = 'gon_administrator'
      AND ga.scope_type = 'state' AND ga.state_id = l.state_id
  )`;

export const GON_REVIEW_SQL = `
  EXISTS (
    SELECT 1
    FROM user_role_assignments a
    JOIN roles r ON r.id = a.role_id
    JOIN cqi_plan_versions v ON v.plan_id = p.id
    JOIN plan_approval_instances i ON i.plan_version_id = v.id
    WHERE a.user_id = $1
      AND r.code = 'gon_administrator'
      AND a.scope_type = 'state'
      AND a.state_id = l.state_id
      AND i.status = 'pending'
      AND EXISTS (
        SELECT 1
        FROM jsonb_array_elements(i.workflow_snapshot -> 'steps') s
        WHERE (s ->> 'step_order')::int = i.current_step
          AND s ->> 'role_code' = 'gon_administrator'
      )
  )`;


// ── Org units (migration 026) ────────────────────────────────────────────────
// A person sees a place when their assignment's org unit is that place or is
// above it in the tree. One rule for every level, so it keeps working when
// levels are renamed or added. See shared/orgUnits.js.

// SQL: the org_units row unitAlias is coverExpr, or sits below it.
export const coversSql = (unitAlias, coverExpr) =>
  `(${unitAlias}.id = ${coverExpr} OR ${unitAlias}.ancestor_ids @> ARRAY[${coverExpr}])`;

// SQL: role alias r lets its holders see all the plans in their area. Fixed-job
// roles by the code, the others by the roles table (migration 030).
export const PLAN_AREA_ROLE_SQL = (r) =>
  `(${r}.code IN (${[...PLAN_VIEWER_ROLES].filter((c) => FIXED_JOB_ROLES.has(c)).map((c) => `'${c}'`).join(', ')})
    OR (${r}.code NOT IN (${[...FIXED_JOB_ROLES].map((c) => `'${c}'`).join(', ')}) AND ${r}.is_active AND ${r}.plan_access = 'area'))`;
// SQL: role alias r lets its holders see plans that reach a step of theirs.
export const PLAN_AT_STEP_ROLE_SQL = (r) =>
  `(${r}.code NOT IN (${[...FIXED_JOB_ROLES].map((c) => `'${c}'`).join(', ')}) AND ${r}.is_active AND ${r}.plan_access = 'at_step')`;

// SQL fragment matching roleCanViewUnit. Expects the user id as $1 and the
// alias f (facilities) in the outer query.
export const PLAN_VIEW_SQL = `
  EXISTS (
    SELECT 1
    FROM user_role_assignments a
    JOIN roles r ON r.id = a.role_id
    JOIN org_units fu ON fu.id = f.org_unit_id
    WHERE a.user_id = $1
      AND ${PLAN_AREA_ROLE_SQL('r')}
      AND ${coversSql('fu', 'a.org_unit_id')}
  )`;

// SQL: the user ($1) holds a role that sees plans at its step (the GON
// Administrator unless the Super Administrator changed it), their org unit
// covers the plan's facility (aliases p, f), and the plan is approved or has
// reached a step of that role at some point. Same plans as GON_SEEN_LEGACY_SQL
// while only the GON Administrator works this way.
export const GON_SEEN_SQL = `
  EXISTS (
    SELECT 1
    FROM user_role_assignments ga
    JOIN roles gr ON gr.id = ga.role_id
    JOIN org_units gfu ON gfu.id = f.org_unit_id
    WHERE ga.user_id = $1
      AND ${PLAN_AT_STEP_ROLE_SQL('gr')}
      AND ${coversSql('gfu', 'ga.org_unit_id')}
      AND NOT p.is_example
      AND (
        p.approval_status = 'approved'
        OR EXISTS (
          SELECT 1
          FROM cqi_plan_versions gv
          JOIN plan_approval_instances gi ON gi.plan_version_id = gv.id
          WHERE gv.plan_id = p.id
            AND EXISTS (
              SELECT 1 FROM jsonb_array_elements(gi.workflow_snapshot -> 'steps') gs
              WHERE (gs ->> 'step_order')::int = gi.current_step
                AND gs ->> 'role_code' = gr.code
            )
        )
      )
  )`;

// SQL: the user ($1) holds a role that sees plans at its step, and their org
// unit covers facility f. Same facilities as GON_STATE_LEGACY_SQL while only
// the GON Administrator works this way.
export const GON_STATE_SQL = `
  EXISTS (
    SELECT 1 FROM user_role_assignments ga JOIN roles gr ON gr.id = ga.role_id
    JOIN org_units gfu ON gfu.id = f.org_unit_id
    WHERE ga.user_id = $1 AND ${PLAN_AT_STEP_ROLE_SQL('gr')}
      AND ${coversSql('gfu', 'ga.org_unit_id')}
  )`;
