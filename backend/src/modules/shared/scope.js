import { pool } from '../../config/db.js';

/**
 * Retrieve all role assignments and scopes for a given user.
 *
 * @param {string} userId - UUID of the user.
 * @returns {Promise<Array<{code: string, scope_type: string, state_id: string|null, lga_id: string|null, facility_id: string|null}>>}
 */
export async function rolesFor(userId) {
  const r = await pool.query(
    `SELECT r.code,a.scope_type,a.state_id,a.lga_id,a.facility_id FROM user_role_assignments a JOIN roles r ON r.id=a.role_id WHERE a.user_id=$1`,
    [userId]
  );
  return r.rows;
}

/**
 * Determine if a user can access a health facility based on geographic scope and role.
 *
 * @param {string} userId - UUID of the user.
 * @param {string} facilityId - UUID of the facility.
 * @param {object} [options]
 * @param {boolean} [options.write=false] - Whether write access is required.
 * @returns {Promise<boolean>}
 */
export async function canAccessFacility(userId, facilityId, { write = false } = {}) {
  const f = await pool.query(
    'SELECT f.id,f.lga_id,l.state_id FROM facilities f JOIN lgas l ON l.id=f.lga_id WHERE f.id=$1',
    [facilityId]
  );
  if (!f.rowCount) return false;

  const x = f.rows[0];
  const roles = await rolesFor(userId);

  return roles.some((r) => {
    if (write && !['national_admin', 'state_coordinator', 'lga_supervisor', 'facility_focal'].includes(r.code)) {
      return false;
    }

    return (
      (r.scope_type === 'national' && r.code === 'national_admin') ||
      (r.scope_type === 'state' && r.state_id === x.state_id) ||
      (r.scope_type === 'lga' && r.lga_id === x.lga_id) ||
      (r.scope_type === 'facility' && r.facility_id === x.id)
    );
  });
}

/**
 * Check if a user possesses the National Administrator role.
 *
 * @param {string} id - UUID of the user.
 * @returns {Promise<boolean>}
 */
export async function isNationalAdmin(id) {
  return (await rolesFor(id)).some(
    (r) => r.code === 'national_admin' && r.scope_type === 'national'
  );
}

/**
 * Express middleware helper to forward rejections from async route handlers to next().
 *
 * @param {Function} fn - Async Express route handler.
 * @returns {Function} Express middleware handler.
 */
export function asyncRoute(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}
