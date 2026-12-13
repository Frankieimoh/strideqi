// Recommendations (requirements section 12): who may make them, who answers
// them, and who may see them. Plain functions so they can be tested without
// a database; the SQL fragments below say the same things for list queries.
//
// Since step 2d of the Org Unit work (8 December 2026) these rules use org
// units: a recommendation's org_unit_id is the place it is about (the plan's
// facility for a plan). The rules from before are kept as *_LEGACY so that
// `npm run check:org-units` can show both give the same answers.

import { coversSql } from '../shared/permissions.js';
import { unitCovers } from '../shared/orgUnits.js';

export const AUTHOR_ROLES = new Set([
  'super_admin',
  'national_admin',
  'state_admin',
  'state_coordinator',
  'lga_supervisor',
  'me_officer'
]);

export const TARGET_TYPES = ['state', 'lga', 'facility', 'plan'];

// Who answers a recommendation, by what it is about.
export const RESPONDER_ROLE = {
  state: 'state_coordinator',
  lga: 'lga_supervisor',
  facility: 'facility_focal',
  plan: 'facility_focal'
};

export const STATUS_LABELS = {
  open: 'Open',
  acknowledged: 'Acknowledged',
  addressed: 'Addressed',
  withdrawn: 'Withdrawn'
};

/**
 * Can this role assignment make a recommendation about this target?
 * target: { target_type, unit: { id, ancestor_ids } }, the org unit it is about.
 * The role's unit must cover it. Facility-level roles do not make
 * recommendations, and a unit never covers one above it, so an LGA
 * Supervisor cannot address the whole state.
 */
export function roleCanRecommend(role, target) {
  if (!AUTHOR_ROLES.has(role.code) || role.scope_type === 'facility') return false;
  return unitCovers(role.org_unit_id, target.unit);
}

// When nobody holds the answering role at an LGA, the recommendation goes one
// level up, to the State CQI Coordinator of that state (agreed 13 December
// 2026, board 14). It moves back as soon as someone is given the LGA role.
export const UP_A_LEVEL = { lga: 'state_coordinator' };

/**
 * Does this role assignment answer this recommendation? Same unit, right role;
 * or, when rec.answered_up, the role one level up at the parent unit.
 */
export function roleResponds(role, rec) {
  if (rec.answered_up) {
    return role.code === UP_A_LEVEL[rec.target_type] && String(role.org_unit_id) === String(rec.parent_unit_id);
  }
  return role.code === RESPONDER_ROLE[rec.target_type] && String(role.org_unit_id) === String(rec.org_unit_id);
}

// The rules before org units, kept for the check script and the tests.
/**
 * Can this role assignment make a recommendation about this target?
 * target: { target_type, state_id, lga_id }
 */
export function roleCanRecommendLegacy(role, target) {
  if (!AUTHOR_ROLES.has(role.code)) return false;
  if (role.scope_type === 'national') return true;
  if (role.scope_type === 'state') return String(role.state_id) === String(target.state_id);
  if (role.scope_type === 'lga') {
    return target.target_type !== 'state' && String(role.lga_id) === String(target.lga_id);
  }
  return false;
}

/** Does this role assignment answer this recommendation? */
export function roleRespondsLegacy(role, rec) {
  const code = RESPONDER_ROLE[rec.target_type];
  if (role.code !== code) return false;
  if (rec.target_type === 'state') return role.scope_type === 'state' && String(role.state_id) === String(rec.state_id);
  if (rec.target_type === 'lga') return role.scope_type === 'lga' && String(role.lga_id) === String(rec.lga_id);
  return role.scope_type === 'facility' && String(role.facility_id) === String(rec.facility_id);
}

/** What a user may do with a recommendation, given their roles. */
export function permissionsFor(userId, roles, rec) {
  const isAuthor = String(rec.author_id) === String(userId);
  const responds = roles.some((role) => roleResponds(role, rec));
  const live = rec.status === 'open' || rec.status === 'acknowledged';
  return {
    is_author: isAuthor,
    responds,
    can_acknowledge: responds && rec.status === 'open',
    can_respond: responds && live,
    can_address: responds && live,
    can_start_plan: responds && live && rec.kind === 'start_project',
    can_withdraw: isAuthor && live,
    can_reopen: isAuthor && rec.status === 'addressed'
  };
}

// SQL, before org units: the user ($1) answers the recommendation (alias r).
export const RESPONDS_LEGACY_SQL = `
  EXISTS (
    SELECT 1 FROM user_role_assignments ra JOIN roles rr ON rr.id = ra.role_id
    WHERE ra.user_id = $1 AND (
      (r.target_type IN ('facility', 'plan') AND rr.code = 'facility_focal' AND ra.facility_id = r.facility_id)
      OR (r.target_type = 'lga' AND rr.code = 'lga_supervisor' AND ra.lga_id = r.lga_id)
      OR (r.target_type = 'state' AND rr.code = 'state_coordinator' AND ra.state_id = r.state_id)
    )
  )`;

// SQL, before org units: the user ($1) may see the recommendation (alias r): its author, the
// people who answer it, and plan viewers whose area covers what it is about.
// GON Administrators are not plan viewers and do not see recommendations.
export const VISIBLE_LEGACY_SQL = `(
  r.author_id = $1
  OR ${RESPONDS_LEGACY_SQL}
  OR EXISTS (
    SELECT 1 FROM user_role_assignments va JOIN roles vr ON vr.id = va.role_id
    WHERE va.user_id = $1
      AND vr.code IN ('super_admin', 'national_admin', 'state_admin', 'state_coordinator',
                      'lga_supervisor', 'facility_focal', 'facility_team_member', 'me_officer')
      AND (
        va.scope_type = 'national'
        OR (va.scope_type = 'state' AND va.state_id = r.state_id)
        OR (va.scope_type = 'lga' AND va.lga_id = r.lga_id)
        OR (va.scope_type = 'facility' AND va.facility_id = r.facility_id)
      )
  )
)`;

// SQL: the recommendation (alias r) goes one level up: it is about an LGA
// and no active, approved person holds the LGA's answering role there.
export const ANSWERED_UP_SQL = `(
  r.target_type IN (${Object.keys(UP_A_LEVEL).map((t) => `'${t}'`).join(', ')})
  AND NOT EXISTS (
    SELECT 1 FROM user_role_assignments ha JOIN roles hr ON hr.id = ha.role_id
    JOIN users hu ON hu.id = ha.user_id AND hu.is_active AND hu.account_status = 'approved'
    WHERE ha.org_unit_id = r.org_unit_id
      AND hr.code = CASE r.target_type
        ${Object.entries(RESPONDER_ROLE).map(([t, code]) => `WHEN '${t}' THEN '${code}'`).join(' ')}
      END
  )
)`;

// SQL: the user ($1) answers the recommendation (alias r): the role that
// answers its kind of target, assigned to the same org unit; or, when it goes
// up a level, the role above at the parent unit.
export const RESPONDS_SQL = `(
  (NOT ${ANSWERED_UP_SQL} AND EXISTS (
    SELECT 1 FROM user_role_assignments ra JOIN roles rr ON rr.id = ra.role_id
    WHERE ra.user_id = $1 AND ra.org_unit_id = r.org_unit_id
      AND rr.code = CASE r.target_type
        ${Object.entries(RESPONDER_ROLE).map(([t, code]) => `WHEN '${t}' THEN '${code}'`).join(' ')}
      END
  ))
  OR (${ANSWERED_UP_SQL} AND EXISTS (
    SELECT 1 FROM user_role_assignments ra JOIN roles rr ON rr.id = ra.role_id
    JOIN org_units rou ON rou.id = r.org_unit_id
    WHERE ra.user_id = $1 AND ra.org_unit_id = rou.parent_id
      AND rr.code = CASE r.target_type
        ${Object.entries(UP_A_LEVEL).map(([t, code]) => `WHEN '${t}' THEN '${code}'`).join(' ')}
      END
  ))
)`;

// SQL: the user ($1) may see the recommendation (alias r): its author, the
// people who answer it, and everyone who sees plans in an area that covers
// what it is about: the fixed-job roles, and any role whose plan access is
// "area" on System setup › Roles (13 December 2026, board 14). Roles that see
// plans only at their review step (GON) do not see recommendations.
export const VISIBLE_SQL = `(
  r.author_id = $1
  OR ${RESPONDS_SQL}
  OR EXISTS (
    SELECT 1 FROM user_role_assignments va JOIN roles vr ON vr.id = va.role_id
    JOIN org_units ru ON ru.id = r.org_unit_id
    WHERE va.user_id = $1
      AND (vr.code IN ('super_admin', 'facility_focal', 'facility_team_member', 'me_officer') OR vr.plan_access = 'area')
      AND ${coversSql('ru', 'va.org_unit_id')}
  )
)`;
