// Recommendations (requirements section 12): who may make them, who answers
// them, and who may see them. Plain functions so they can be tested without
// a database; the SQL fragments below say the same things for list queries.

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
 * target: { target_type, state_id, lga_id }
 */
export function roleCanRecommend(role, target) {
  if (!AUTHOR_ROLES.has(role.code)) return false;
  if (role.scope_type === 'national') return true;
  if (role.scope_type === 'state') return String(role.state_id) === String(target.state_id);
  if (role.scope_type === 'lga') {
    return target.target_type !== 'state' && String(role.lga_id) === String(target.lga_id);
  }
  return false;
}

/** Does this role assignment answer this recommendation? */
export function roleResponds(role, rec) {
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

// SQL: the user ($1) answers the recommendation (alias r).
export const RESPONDS_SQL = `
  EXISTS (
    SELECT 1 FROM user_role_assignments ra JOIN roles rr ON rr.id = ra.role_id
    WHERE ra.user_id = $1 AND (
      (r.target_type IN ('facility', 'plan') AND rr.code = 'facility_focal' AND ra.facility_id = r.facility_id)
      OR (r.target_type = 'lga' AND rr.code = 'lga_supervisor' AND ra.lga_id = r.lga_id)
      OR (r.target_type = 'state' AND rr.code = 'state_coordinator' AND ra.state_id = r.state_id)
    )
  )`;

// SQL: the user ($1) may see the recommendation (alias r): its author, the
// people who answer it, and plan viewers whose area covers what it is about.
// GON Administrators are not plan viewers and do not see recommendations.
export const VISIBLE_SQL = `(
  r.author_id = $1
  OR ${RESPONDS_SQL}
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
