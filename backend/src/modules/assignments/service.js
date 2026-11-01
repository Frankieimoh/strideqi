import { pool } from '../../config/db.js';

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
 * @returns {Promise<object|null>} The created assignment row, or null if role_code was not found.
 */
export async function createAssignment(d) {
  const result = await pool.query(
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

