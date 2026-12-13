// Role names and rules for the screens. The server enforces the same rules
// (backend/src/modules/shared/permissions.js); this file only decides what to offer.
export const ROLE_LABELS = {
  super_admin: 'Super Administrator',
  national_admin: 'National Administrator',
  state_admin: 'State Administrator',
  state_coordinator: 'State CQI Coordinator',
  gon_administrator: 'GON Administrator',
  me_officer: 'M&E Officer',
  lga_supervisor: 'LGA CQI Supervisor',
  facility_focal: 'Facility CQI Focal Person',
  facility_team_member: 'Facility CQI Team Member'
};

export const ROLE_SCOPES = {
  national_admin: ['national'],
  state_admin: ['state'],
  state_coordinator: ['state'],
  gon_administrator: ['state'],
  me_officer: ['national', 'state', 'lga'],
  lga_supervisor: ['lga'],
  facility_focal: ['facility'],
  facility_team_member: ['facility']
};

export const COORDINATOR_ROLES = ['lga_supervisor', 'facility_focal', 'facility_team_member', 'me_officer'];
export const MOVABLE_ROLES = COORDINATOR_ROLES;

/** Roles this administrator may assign. */
export const assignableRoles = (isSuper) => (isSuper ? Object.keys(ROLE_SCOPES) : COORDINATOR_ROLES);

/** Scope levels offered for a role (a coordinator never assigns national). */
export const scopesFor = (roleCode, isSuper) =>
  (ROLE_SCOPES[roleCode] || []).filter((s) => isSuper || s !== 'national');

export const roleCodeOf = (a) => a.roleCode ?? a.code ?? a.role_code;
export const scopeTypeOf = (a) => a.scopeType ?? a.scope_type;

export const SCOPE_WORD = { national: 'National', state: 'State', lga: 'LGA', facility: 'Facility' };

// One line on what each role does, shown when adding a user. A description
// the Super Administrator writes on System setup › Roles takes its place.
export const ROLE_DESCRIPTIONS = {
  national_admin: 'Oversees CQI work in every state.',
  state_admin: 'Runs StrideQI for one state.',
  state_coordinator: 'Leads CQI work in one state.',
  gon_administrator: 'Gives the government approval for plans in one state.',
  me_officer: 'Checks baselines and results against the registers.',
  lga_supervisor: 'Supports facilities and reviews their CQI plans.',
  facility_focal: "Writes and runs the facility's CQI plans.",
  facility_team_member: "Works on the facility's CQI plans and activities."
};

// What roles may do beyond seeing plans. The Super Administrator shapes these
// on System setup › Roles; until the server has answered, the built-in rules.
export const ROLE_RULES = {
  state_coordinator: { can_assign_roles: true, can_edit_facilities: true, can_set_chain: true }
};

/** Holders of this role (at state level) set their state's approval chain. */
export const setsChain = (roleCode) => Boolean(ROLE_RULES[roleCode]?.can_set_chain);

/** Holders of this role (at state level) give roles to people in their state. */
export const givesRoles = (roleCode) => Boolean(ROLE_RULES[roleCode]?.can_assign_roles);

/** Holders of this role verify results (never at facility level). The M&E Officer always does. */
export const verifiesResults = (roleCode, scopeType) =>
  scopeType !== 'facility' && (roleCode === 'me_officer' || Boolean(ROLE_RULES[roleCode]?.can_verify_results));

// Role names, levels and rules from the server. The Super Administrator can
// rename roles, add new ones and change what most roles do (System setup ›
// Roles), so after sign-in the screens take them from there. Roles with a
// fixed job (Focal Person, Team Member, M&E Officer) keep the levels above.
export function applyRoleCatalog(roles) {
  for (const role of roles || []) {
    if (!role.is_active && !role.is_builtin) continue;
    ROLE_LABELS[role.code] = role.name;
    if (role.description) ROLE_DESCRIPTIONS[role.code] = role.description;
    if (role.fixed || role.code === 'super_admin') continue;
    if (Array.isArray(role.levels)) ROLE_SCOPES[role.code] = role.levels;
    ROLE_RULES[role.code] = {
      can_assign_roles: Boolean(role.can_assign_roles),
      can_edit_facilities: Boolean(role.can_edit_facilities),
      can_set_chain: Boolean(role.can_set_chain),
      can_verify_results: Boolean(role.can_verify_results)
    };
  }
}
