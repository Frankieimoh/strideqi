import jwt from 'jsonwebtoken';
import { pool } from '../config/db.js';
import { issuedBeforePasswordChange } from '../modules/shared/credentials.js';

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
      'SELECT id,full_name,email,is_active,account_status,password_changed_at FROM users WHERE id=$1',
      [claims.sub]
    );

    if (!result.rowCount || (!result.rows[0].is_active || result.rows[0].account_status !== 'approved')) {
      return res.status(401).json({ error: 'Invalid user' });
    }

    // A password change (by the user or an administrator) ends older sessions.
    if (issuedBeforePasswordChange(claims.iat, result.rows[0].password_changed_at)) {
      return res.status(401).json({ error: 'Your password was changed. Please sign in again.' });
    }

    // Access tokens carry their session (sid): signing out or a revoked
    // session stops them at once instead of when they run out.
    if (claims.sid) {
      const session = await pool.query(
        'SELECT 1 FROM user_sessions WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL AND expires_at > now()',
        [claims.sid, claims.sub]
      );
      if (!session.rowCount) return res.status(401).json({ error: 'Your session has ended. Please sign in again.' });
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
 * Require Super Administrator privileges for route access.
 *
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 * @param {import('express').NextFunction} next
 */
export function requireSuperAdmin(req, res, next) {
  pool
    .query(
      "SELECT 1 FROM user_role_assignments a JOIN roles r ON r.id=a.role_id WHERE a.user_id=$1 AND r.code='super_admin' AND a.scope_type='national' LIMIT 1",
      [req.user.id]
    )
    .then((x) => (x.rowCount ? next() : res.status(403).json({ error: 'Insufficient permissions' })))
    .catch(next);
}
