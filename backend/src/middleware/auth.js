import jwt from 'jsonwebtoken';
import { pool } from '../config/db.js';

/**
 * Authenticate incoming requests using Bearer JWT.
 * Verifies token validity, user existence, active status, and approved account status.
 *
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 * @param {import('express').NextFunction} next
 */
export async function requireAuth(req, res, next) {
  try {
    const token = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
    if (!token) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    const claims = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });

    const result = await pool.query(
      'SELECT id,full_name,email,is_active,account_status FROM users WHERE id=$1',
      [claims.sub]
    );

    if (!result.rowCount || (!result.rows[0].is_active || result.rows[0].account_status !== 'approved')) {
      return res.status(401).json({ error: 'Invalid user' });
    }

    req.user = result.rows[0];
    next();
  } catch (e) {
    if (e.name === 'JsonWebTokenError' || e.name === 'TokenExpiredError') {
      return res.status(401).json({ error: 'Invalid or expired token' });
    }
    next(e);
  }
}

/**
 * Require National Administrator privileges for route access.
 *
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 * @param {import('express').NextFunction} next
 */
export function requireNationalAdmin(req, res, next) {
  pool
    .query(
      "SELECT 1 FROM user_role_assignments a JOIN roles r ON r.id=a.role_id WHERE a.user_id=$1 AND r.code='national_admin' AND a.scope_type='national' LIMIT 1",
      [req.user.id]
    )
    .then((x) => (x.rowCount ? next() : res.status(403).json({ error: 'Insufficient permissions' })))
    .catch(next);
}
