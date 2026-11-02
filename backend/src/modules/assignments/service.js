import { pool } from '../../config/db.js';

/**
 * Retrieve account status and active state for a target user.
 *
 * @param {string} userId - UUID of the target user.
 * @param {import('pg').Pool|import('pg').PoolClient} [client=pool]
 * @returns {Promise<{id: string, is_active: boolean, account_status: string}|null>}
 */
export async function getTargetUser(userId, client = pool) {
  const result = await client.query(
    `SELECT id, is_active, account_status
     FROM users
     WHERE id = $1`,
    [userId]
  );

  return result.rows[0] || null;
}

/**
 * Validate that a referenced geographic entity exists, is active, and conforms
 * to the geographic hierarchy (matching admin module resolution rules).
 *
 * @param {string} scopeType - 'national' | 'state' | 'lga' | 'facility'
 * @param {object} d - Object containing state_id, lga_id, and/or facility_id
 * @param {import('pg').Pool|import('pg').PoolClient} [client=pool]
 * @returns {Promise<{valid: boolean, stateId: string|null}>}
 */
export async function resolveAssignmentGeography(scopeType, d, client = pool) {
  if (scopeType === 'national') {
    return { valid: true, stateId: null };
  }

  let result;

  if (scopeType === 'state') {
    result = await client.query(
      `SELECT id AS state_id
       FROM states
       WHERE id = $1 AND is_active = true`,
      [d.state_id]
    );
  } else if (scopeType === 'lga') {
    result = await client.query(
      `SELECT l.state_id
       FROM lgas l
       JOIN states s ON s.id = l.state_id
       WHERE l.id = $1 AND s.is_active = true`,
      [d.lga_id]
    );
  } else {
    result = await client.query(
      `SELECT l.state_id
       FROM facilities f
       JOIN lgas l ON l.id = f.lga_id
       JOIN states s ON s.id = l.state_id
       WHERE f.id = $1
         AND f.is_active = true
         AND s.is_active = true`,
      [d.facility_id]
    );
  }

  const stateId = result?.rows[0]?.state_id || null;
  return { valid: Boolean(stateId), stateId };
}

/**
 * Insert a role assignment record for a user.
 * Looks up the role_id from the roles table by role_code.
 *
 * @param {object} d
 * @param {string} d.user_id - UUID of the target user.
 * @param {string} d.role_code - Role code string.
 * @param {string} d.scope_type - Geographic scope ('national'|'state'|'lga'|'facility').
 * @param {string|null} [d.state_id] - State UUID if applicable.
 * @param {string|null} [d.lga_id] - LGA UUID if applicable.
 * @param {string|null} [d.facility_id] - Facility UUID if applicable.
 * @param {import('pg').Pool|import('pg').PoolClient} [client=pool]
 * @returns {Promise<object|null>} The created assignment row, or null if role_code was not found.
 */
export async function createAssignment(d, client = pool) {
  const result = await client.query(
    `INSERT INTO user_role_assignments(user_id,role_id,scope_type,state_id,lga_id,facility_id) SELECT $1,id,$3,$4,$5,$6 FROM roles WHERE code=$2 RETURNING *`,
    [
      d.user_id,
      d.role_code,
      d.scope_type,
      d.state_id ?? null,
      d.lga_id ?? null,
      d.facility_id ?? null
    ]
  );

  return result.rows[0] || null;
}


/**
 * Create a role assignment and its audit record atomically.
 *
 * @param {object} d - Validated assignment data.
 * @param {string} actorId - Authenticated administrator ID.
 * @returns {Promise<object|null>}
 */
export async function createAssignmentWithAudit(d, actorId) {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const assignment = await createAssignment(d, client);

    if (!assignment) {
      await client.query('ROLLBACK');
      return null;
    }

    const metadata = {
      userId: d.user_id,
      assignmentId: assignment.id,
      roleCode: d.role_code,
      scopeType: d.scope_type,
      stateId: d.state_id ?? null,
      lgaId: d.lga_id ?? null,
      facilityId: d.facility_id ?? null
    };

    await client.query(
      `INSERT INTO audit_logs
        (actor_id, event_code, entity_type, entity_id, metadata)
       VALUES
        ($1, 'user_role_created', 'user_role_assignment',
         $2, $3::jsonb)`,
      [
        actorId,
        assignment.id,
        JSON.stringify(metadata)
      ]
    );

    await client.query('COMMIT');

    return assignment;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackError) {
      // Preserve the original database error.
    }

    throw err;
  } finally {
    client.release();
  }
}
