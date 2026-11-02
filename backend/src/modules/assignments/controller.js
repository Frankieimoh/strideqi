import { isNationalAdmin } from '../shared/scope.js';
import { assignmentSchema, isValidRoleScope } from './schema.js';
import {
  getTargetUser,
  resolveAssignmentGeography,
  createAssignmentWithAudit
} from './service.js';

/**
 * Handle creation of a new user role assignment.
 * Requires National Administrator privileges.
 * Verifies that the target user is active and approved, that referenced
 * geographic entities exist and are active, and handles duplicate assignment
 * conflict errors gracefully.
 *
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 */
export async function createAssignmentHandler(req, res) {
  if (!(await isNationalAdmin(req.user.id))) {
    return res.sendStatus(403);
  }

  const p = assignmentSchema.safeParse(req.body);
  if (!p.success) {
    return res.status(400).json(p.error.flatten());
  }

  const d = p.data;

  if (!isValidRoleScope(d.role_code, d.scope_type)) {
    return res.status(400).json({
      error: 'Role requires a different scope'
    });
  }

  const expected = {
    national: null,
    state: 'state_id',
    lga: 'lga_id',
    facility: 'facility_id'
  }[d.scope_type];

  const ids = ['state_id', 'lga_id', 'facility_id'].filter((k) => d[k]);
  if (expected ? ids.length !== 1 || ids[0] !== expected : ids.length) {
    return res.status(400).json({
      error: 'Exactly one matching scope ID required, or none for national'
    });
  }

  const user = await getTargetUser(d.user_id);
  if (!user) {
    return res.status(404).json({
      error: 'User not found'
    });
  }

  if (user.account_status !== 'approved' || !user.is_active) {
    return res.status(409).json({
      error: 'User is not active and approved'
    });
  }

  if (d.scope_type !== 'national') {
    const geo = await resolveAssignmentGeography(d.scope_type, d);
    if (!geo.valid) {
      return res.status(400).json({
        error: 'Invalid geographic assignment'
      });
    }
  }

  try {
    const assignment = await createAssignmentWithAudit(d, req.user.id);
    if (!assignment) {
      return res.sendStatus(400);
    }

    return res.status(201).json(assignment);
  } catch (err) {
    if (err.code === '23505' && err.constraint === 'uq_user_role_scope') {
      return res.status(409).json({
        error: 'Role assignment already exists'
      });
    }

    throw err;
  }
}
