// Org Unit hierarchy (migration 026, StrideQI design of 8 December 2026).
//
// Every place is an org unit in one tree: Nigeria, then states, LGAs and
// facilities. Each unit stores ancestor_ids, the ids of every unit above it.
// A person attached to a unit sees that unit and everything below it, so one
// rule replaces the separate national, state, LGA and facility checks:
//
//   my unit covers a place when the place IS my unit, or my unit is one of
//   the place's ancestors.
//
// Plan access (shared/scope.js and the PLAN_VIEW_SQL and GON SQL rules) uses
// this rule since step 2b. Other modules (users, recommendations, results,
// reports filters, redeployment) still use state, LGA and facility columns and
// move over one at a time.

import { PLAN_VIEWER_ROLES } from './permissions.js';

/**
 * Whether the unit with id coveringUnitId covers the target unit.
 *
 * @param {string|null|undefined} coveringUnitId - The user's (or assignment's) org unit id.
 * @param {{ id: string, ancestor_ids: string[] }|null|undefined} target - The place being checked.
 * @returns {boolean}
 */
export function unitCovers(coveringUnitId, target) {
  if (!coveringUnitId || !target?.id) return false;
  if (target.id === coveringUnitId) return true;
  return Array.isArray(target.ancestor_ids) && target.ancestor_ids.includes(coveringUnitId);
}

/**
 * Org unit version of roleCanViewFacility: whether a role assignment lets
 * its holder read the plans of a facility.
 *
 * @param {{ code: string, org_unit_id: string }} role - An assignment with its org unit.
 * @param {{ id: string, ancestor_ids: string[] }} facilityUnit - The facility's org unit.
 * @returns {boolean}
 */
export function roleCanViewUnit(role, facilityUnit) {
  if (!PLAN_VIEWER_ROLES.has(role.code)) return false;
  return unitCovers(role.org_unit_id, facilityUnit);
}

// The SQL versions of this rule live in permissions.js next to the rules they
// replace: coversSql, PLAN_VIEW_SQL, GON_SEEN_SQL and GON_STATE_SQL.
export { coversSql, PLAN_VIEW_SQL as PLAN_VIEW_OU_SQL } from './permissions.js';
