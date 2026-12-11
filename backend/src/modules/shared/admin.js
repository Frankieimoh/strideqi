// Helpers shared by user administration and redeployment.
// The role rules themselves live in permissions.js.

// The names StrideQI was built with. ROLE_LABELS below starts as a copy and
// takes the names from the roles table when the server starts and after each
// change on the Roles screen, so renamed and added roles show everywhere.
export const BUILTIN_ROLE_LABELS = Object.freeze({
  super_admin: 'Super Administrator',
  national_admin: 'National Administrator',
  state_admin: 'State Administrator',
  state_coordinator: 'State CQI Coordinator',
  gon_administrator: 'GON Administrator',
  me_officer: 'M&E Officer',
  lga_supervisor: 'LGA CQI Supervisor',
  facility_focal: 'Facility CQI Focal Person',
  facility_team_member: 'Facility CQI Team Member'
});

export const ROLE_LABELS = { ...BUILTIN_ROLE_LABELS };

/**
 * Which users this person administers: the Super Administrator everywhere,
 * and in their own state(s) anyone holding, at state level, a role that gives
 * roles (the State CQI Coordinator unless the Super Administrator changed it).
 */
export async function adminScope(client, userId) {
  const r = await client.query(
    `SELECT a.scope_type, a.state_id, r.code
     FROM user_role_assignments a JOIN roles r ON r.id = a.role_id
     WHERE a.user_id = $1
       AND ((r.code = 'super_admin' AND a.scope_type = 'national')
         OR (r.code <> 'super_admin' AND r.is_active AND r.can_assign_roles AND a.scope_type = 'state'))`,
    [userId]
  );
  return {
    national: r.rows.some((x) => x.code === 'super_admin'),
    states: new Set(r.rows.filter((x) => x.code !== 'super_admin').map((x) => x.state_id))
  };
}

export const isAdmin = (scope) => scope.national || scope.states.size > 0;
export const managesState = (scope, stateId) => scope.national || (Boolean(stateId) && scope.states.has(stateId));
export const assignerOf = (scope) => ({ superAdmin: scope.national, coordinatorStates: scope.states });

/**
 * SQL expression giving the state of an assignment row aliased a: the state
 * whose org unit is the assignment's own unit or one above it (NULL for a
 * national role). Org unit version, step 2f (9 December 2026).
 */
export const ASSIGNMENT_STATE_SQL = `(
  SELECT st.id FROM org_units au JOIN states st ON st.org_unit_id = au.id OR st.org_unit_id = ANY(au.ancestor_ids)
  WHERE au.id = a.org_unit_id)`;

/** The same before org units (needs LEFT JOINs al and afl), kept for `npm run check:org-units`. */
export const ASSIGNMENT_STATE_LEGACY_SQL = `CASE
  WHEN a.scope_type = 'state' THEN a.state_id
  WHEN a.scope_type = 'lga' THEN al.state_id
  WHEN a.scope_type = 'facility' THEN afl.state_id
  ELSE NULL END`;

export const ASSIGNMENT_JOINS_SQL = `
  LEFT JOIN lgas al ON al.id = a.lga_id
  LEFT JOIN facilities af ON af.id = a.facility_id
  LEFT JOIN lgas afl ON afl.id = af.lga_id`;

/**
 * Checks a target geography and returns its state id, LGA id (for facilities)
 * and a label, or null when the ids do not fit the scope type.
 */
export async function resolveGeography(client, { scopeType, stateId = null, lgaId = null, facilityId = null }) {
  if (scopeType === 'national') {
    return stateId || lgaId || facilityId ? null : { stateId: null, lgaId: null, label: 'National' };
  }
  if (scopeType === 'state') {
    if (!stateId || lgaId || facilityId) return null;
    const r = await client.query('SELECT id, name FROM states WHERE id = $1 AND is_active = true', [stateId]);
    return r.rowCount ? { stateId: r.rows[0].id, lgaId: null, label: `${r.rows[0].name} State` } : null;
  }
  if (scopeType === 'lga') {
    if (!lgaId || stateId || facilityId) return null;
    const r = await client.query(
      `SELECT l.id, l.name, l.state_id, s.name AS state_name FROM lgas l JOIN states s ON s.id = l.state_id
       WHERE l.id = $1 AND s.is_active = true`, [lgaId]);
    return r.rowCount ? { stateId: r.rows[0].state_id, lgaId: r.rows[0].id, label: `${r.rows[0].name} LGA, ${r.rows[0].state_name}` } : null;
  }
  if (scopeType === 'facility') {
    if (!facilityId || stateId || lgaId) return null;
    const r = await client.query(
      `SELECT f.id, f.name, f.lga_id, l.name AS lga_name, l.state_id, s.name AS state_name
       FROM facilities f JOIN lgas l ON l.id = f.lga_id JOIN states s ON s.id = l.state_id
       WHERE f.id = $1 AND f.is_active = true AND s.is_active = true`, [facilityId]);
    return r.rowCount
      ? { stateId: r.rows[0].state_id, lgaId: r.rows[0].lga_id, label: `${r.rows[0].name}, ${r.rows[0].lga_name} LGA, ${r.rows[0].state_name}` }
      : null;
  }
  return null;
}

/** Starts a history entry for an assignment row just inserted or changed. */
export async function startRoleHistory(client, assignment, roleCode, { reason = null, actorId = null } = {}) {
  await client.query(
    `INSERT INTO role_assignment_history
       (assignment_id, user_id, role_code, scope_type, state_id, lga_id, facility_id, start_reason, changed_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [assignment.id, assignment.user_id, roleCode, assignment.scope_type, assignment.state_id || null,
      assignment.lga_id || null, assignment.facility_id || null, reason, actorId]
  );
}

/** Closes the open history entry of an assignment. */
export async function endRoleHistory(client, assignmentId, { reason = null, actorId = null } = {}) {
  await client.query(
    `UPDATE role_assignment_history SET ended_at = now(), end_reason = $2, changed_by = COALESCE($3, changed_by)
     WHERE assignment_id = $1 AND ended_at IS NULL`,
    [assignmentId, reason, actorId]
  );
}

export async function notify(client, userId, eventCode, title, body, linkPath = '/') {
  await client.query(
    `INSERT INTO notifications (user_id, event_code, title, body, link_path) VALUES ($1, $2, $3, $4, $5)`,
    [userId, eventCode, title, body, linkPath]
  );
}

// Tells the State CQI Coordinators of the states where a user works about a
// change to that user's account. Falls back to the Super Administrator when the
// user has no state (national roles) or the state has no coordinator.
// Never notifies the user themselves.
export async function notifyCoordinatorsOf(client, userId, eventCode, title, body, linkPath = '/users') {
  const coordinators = await client.query(
    `SELECT DISTINCT c.user_id
       FROM user_role_assignments a ${ASSIGNMENT_JOINS_SQL}
       JOIN user_role_assignments c ON c.scope_type = 'state' AND c.state_id = (${ASSIGNMENT_STATE_SQL})
       JOIN roles cr ON cr.id = c.role_id AND cr.code = 'state_coordinator'
      WHERE a.user_id = $1 AND c.user_id <> $1`, [userId]);
  const recipients = coordinators.rowCount ? coordinators.rows : (await client.query(
    `SELECT DISTINCT a.user_id FROM user_role_assignments a JOIN roles r ON r.id = a.role_id
      WHERE r.code = 'super_admin' AND a.user_id <> $1`, [userId])).rows;
  for (const r of recipients) await notify(client, r.user_id, eventCode, title, body, linkPath);
  return recipients.length;
}

export async function audit(client, actorId, eventCode, entityType, entityId, metadata = {}) {
  await client.query(
    `INSERT INTO audit_logs (actor_id, event_code, entity_type, entity_id, metadata) VALUES ($1, $2, $3, $4, $5::jsonb)`,
    [actorId, eventCode, entityType, entityId, JSON.stringify(metadata)]
  );
}

export const PAGE_SIZES = [20, 50, 100, 500];
