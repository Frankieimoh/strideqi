import { pool } from '../../config/db.js';
import {
  ROLES,
  GON_SEEN_SQL,
  isSuperAdminAssignment,
  seesPlansAtStep
} from './permissions.js';
import { roleCanViewUnit } from './orgUnits.js';

/**
 * Retrieve all role assignments and scopes for a given user.
 *
 * @param {string} userId - UUID of the user.
 * @returns {Promise<Array<{code: string, scope_type: string, state_id: string|null, lga_id: string|null, facility_id: string|null, org_unit_id: string}>>}
 */
export async function rolesFor(userId) {
  const r = await pool.query(
    `SELECT r.code,a.scope_type,a.state_id,a.lga_id,a.facility_id,a.org_unit_id FROM user_role_assignments a JOIN roles r ON r.id=a.role_id WHERE a.user_id=$1`,
    [userId]
  );
  return r.rows;
}

// The facility's org unit: its id and the ids of every unit above it.
async function facilityUnit(facilityId) {
  const f = await pool.query(
    `SELECT ou.id, ou.ancestor_ids
     FROM facilities f JOIN lgas l ON l.id=f.lga_id JOIN org_units ou ON ou.id=f.org_unit_id
     WHERE f.id=$1`,
    [facilityId]
  );
  return f.rows[0] || null;
}

// Plan content is written only by a Facility CQI Focal Person attached to
// the facility itself.
const roleCanEditUnitPlans = (role, unit) =>
  role.code === ROLES.FACILITY_FOCAL && role.org_unit_id === unit.id;

/**
 * Determine if a user can access a health facility's plans.
 * Read access follows the role table's "Can see" column. Write access
 * (creating or editing plan content) belongs only to the facility's
 * Facility CQI Focal Person.
 *
 * @param {string} userId - UUID of the user.
 * @param {string} facilityId - UUID of the facility.
 * @param {object} [options]
 * @param {boolean} [options.write=false] - Whether write access is required.
 * @returns {Promise<boolean>}
 */
export async function canAccessFacility(userId, facilityId, { write = false } = {}) {
  const unit = await facilityUnit(facilityId);
  if (!unit) return false;

  const roles = await rolesFor(userId);
  const check = write ? roleCanEditUnitPlans : roleCanViewUnit;

  return roles.some(role => check(role, unit));
}

/**
 * Determine if a user can read a specific plan. Plan viewers see plans in
 * their scope; a GON Administrator sees a plan only while it waits at the
 * GON step in their state.
 *
 * @param {string} userId
 * @param {{ id: string, facility_id: string }} plan
 * @returns {Promise<boolean>}
 */
export async function canViewPlan(userId, plan) {
  // The training example plan is open to everyone signed in, read-only.
  if (plan?.is_example) return true;
  const unit = await facilityUnit(plan.facility_id);
  if (!unit) return false;

  const roles = await rolesFor(userId);
  if (roles.some(role => roleCanViewUnit(role, unit))) return true;
  if (!roles.some(role => seesPlansAtStep(role.code))) return false;

  const r = await pool.query(
    `SELECT 1
     FROM cqi_plans p
     JOIN facilities f ON f.id = p.facility_id
     JOIN lgas l ON l.id = f.lga_id
     WHERE p.id = $2 AND ${GON_SEEN_SQL}`,
    [userId, plan.id]
  );
  return r.rowCount > 0;
}

/**
 * Check if a user is the Super Administrator.
 *
 * @param {string} id - UUID of the user.
 * @returns {Promise<boolean>}
 */
export async function isSuperAdmin(id) {
  return (await rolesFor(id)).some(isSuperAdminAssignment);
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
