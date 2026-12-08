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
// This file is not used by the routes yet. It is introduced next to the old
// rules (roleCanViewFacility and PLAN_VIEW_SQL in permissions.js) and checked
// against them; modules move over to it one at a time in later steps.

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

// SQL fragment: the org unit row unitAlias is covered by the unit id
// coverExpr. For example coversSql('fu', 'a.org_unit_id'), where fu is a
// joined org_units row and a.org_unit_id an assignment's unit.
export const coversSql = (unitAlias, coverExpr) =>
  `(${unitAlias}.id = ${coverExpr} OR ${unitAlias}.ancestor_ids @> ARRAY[${coverExpr}])`;

// SQL fragment matching roleCanViewUnit, the org unit version of
// PLAN_VIEW_SQL. Expects the user id as $1 and the alias f (facilities) in
// the outer query.
export const PLAN_VIEW_OU_SQL = `
  EXISTS (
    SELECT 1
    FROM user_role_assignments a
    JOIN roles r ON r.id = a.role_id
    JOIN org_units fu ON fu.id = f.org_unit_id
    WHERE a.user_id = $1
      AND r.code IN (${[...PLAN_VIEWER_ROLES].map(code => `'${code}'`).join(', ')})
      AND ${coversSql('fu', 'a.org_unit_id')}
  )`;
