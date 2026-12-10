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

// Role names and levels from the server. The Super Administrator can rename
// roles and add new ones (System setup › Roles), so after sign-in the screens
// take the names from there. Built-in levels stay as above.
export function applyRoleCatalog(roles) {
  for (const role of roles || []) {
    if (!role.is_active && !role.is_builtin) continue;
    ROLE_LABELS[role.code] = role.name;
    if (!role.is_builtin && role.code !== 'super_admin') ROLE_SCOPES[role.code] = role.levels;
  }
}
