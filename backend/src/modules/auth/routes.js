
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { pool } from '../../config/db.js';
import { requireAuth } from '../../middleware/auth.js';

const router = Router();

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1)
});

const uuid = z.string().uuid();

// Retrieve role assignments from the database.
// These assignments are granted by administrators,
// not requested by users during registration.
async function getUserAssignments(userId) {
  const result = await pool.query(
    `
    SELECT
      r.code AS role_code,
      a.scope_type,
      a.state_id,
      s.name AS state_name,
      a.lga_id,
      l.name AS lga_name,
      a.facility_id,
      f.name AS facility_name
    FROM user_role_assignments a
    JOIN roles r
      ON r.id = a.role_id
    LEFT JOIN states s
      ON s.id = a.state_id
    LEFT JOIN lgas l
      ON l.id = a.lga_id
    LEFT JOIN facilities f
      ON f.id = a.facility_id
    WHERE a.user_id = $1
    ORDER BY r.code, a.scope_type
    `,
    [userId]
  );

  return result.rows.map((row) => ({
    roleCode: row.role_code,
    scopeType: row.scope_type,
    stateId: row.state_id,
    stateName: row.state_name,
    lgaId: row.lga_id,
    lgaName: row.lga_name,
    facilityId: row.facility_id,
    facilityName: row.facility_name
  }));
}

function publicUser(user, assignments) {
  return {
    id: user.id,
    fullName: user.full_name,
    email: user.email,
    accountStatus: user.account_status,
    roles: assignments
  };
}

// LOGIN
router.post(
  '/login',
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: 'draft-7',
    legacyHeaders: false
  }),
  async (req, res, next) => {
    try {
      const parsed = loginSchema.safeParse(req.body);

      if (!parsed.success) {
        return res.status(400).json({
          error: 'Valid email and password required'
        });
      }

      const { email, password } = parsed.data;

      const result = await pool.query(
        `
        SELECT
          id,
          full_name,
          email,
          password_hash,
          is_active,
          account_status
        FROM users
        WHERE lower(email) = lower($1)
        `,
        [email]
      );

      const user = result.rows[0];

      const valid = await bcrypt.compare(
        password,
        user?.password_hash ||
          '$2a$12$eImiTXuWVxfM37uY4JANjQe6N.nF0bTY1uV8YtL3rm0P6C1WbQ2Hu'
      );

      if (!user || !valid) {
        return res.status(401).json({
          error: 'Invalid credentials'
        });
      }

      if (!user.is_active || user.account_status !== 'approved') {
        return res.status(403).json({
          error: 'Account is not approved for access'
        });
      }

      const assignments = await getUserAssignments(user.id);

      const token = jwt.sign(
        {},
        process.env.JWT_SECRET,
        {
          subject: user.id,
          expiresIn: '15m',
          algorithm: 'HS256'
        }
      );

      return res.json({
        accessToken: token,
        tokenType: 'Bearer',
        expiresIn: 900,
        user: publicUser(user, assignments)
      });
    } catch (error) {
      next(error);
    }
  }
);

// CURRENT AUTHENTICATED USER
router.get('/me', requireAuth, async (req, res, next) => {
  try {
    const result = await pool.query(
      `
      SELECT
        id,
        full_name,
        email,
        is_active,
        account_status
      FROM users
      WHERE id = $1
      `,
      [req.user.id]
    );

    const user = result.rows[0];

    if (
      !user ||
      !user.is_active ||
      user.account_status !== 'approved'
    ) {
      return res.status(403).json({
        error: 'Account is not approved for access'
      });
    }

    const assignments = await getUserAssignments(user.id);

    return res.json({
      user: publicUser(user, assignments),
      assignments
    });
  } catch (error) {
    next(error);
  }
});

// PUBLIC REGISTRATION
// Requested geography is NOT an access grant.
const registrationSchema = z.object({
  fullName: z.string().trim().min(2).max(180),
  email: z.string().trim().email().max(254),
  password: z.string().min(12).max(128),
  stateId: uuid,
  lgaId: uuid.nullish(),
  facilityId: uuid.nullish()
}).strict();

router.get('/registration/states', async (_req, res, next) => {
  try {
    const result = await pool.query(
      `
      SELECT id, code, name
      FROM states
      WHERE is_active = true
      ORDER BY name
      `
    );

    res.json(result.rows);
  } catch (error) {
    next(error);
  }
});

router.get('/registration/lgas', async (req, res, next) => {
  try {
    if (!uuid.safeParse(req.query.state_id).success) {
      return res.status(400).json({
        error: 'Valid state_id required'
      });
    }

    const result = await pool.query(
      `
      SELECT id, name
      FROM lgas
      WHERE state_id = $1
      ORDER BY name
      `,
      [req.query.state_id]
    );

    res.json(result.rows);
  } catch (error) {
    next(error);
  }
});

router.get('/registration/facilities', async (req, res, next) => {
  try {
    if (!uuid.safeParse(req.query.lga_id).success) {
      return res.status(400).json({
        error: 'Valid lga_id required'
      });
    }

    const result = await pool.query(
      `
      SELECT id, name, code
      FROM facilities
      WHERE lga_id = $1
        AND is_active = true
      ORDER BY name
      `,
      [req.query.lga_id]
    );

    res.json(result.rows);
  } catch (error) {
    next(error);
  }
});

router.post(
  '/register',
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 5,
    standardHeaders: 'draft-7',
    legacyHeaders: false
  }),
  async (req, res, next) => {
    const parsed = registrationSchema.safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({
        error: 'Invalid registration details',
        details: parsed.error.flatten()
      });
    }

    const d = parsed.data;
    const client = await pool.connect();

    try {
      await client.query('BEGIN');

      const state = await client.query(
        `
        SELECT id
        FROM states
        WHERE id = $1
          AND is_active = true
        `,
        [d.stateId]
      );

      if (!state.rowCount) {
        await client.query('ROLLBACK');
        return res.status(400).json({
          error: 'Invalid state'
        });
      }

      if (d.lgaId) {
        const lga = await client.query(
          `
          SELECT id
          FROM lgas
          WHERE id = $1
            AND state_id = $2
          `,
          [d.lgaId, d.stateId]
        );

        if (!lga.rowCount) {
          await client.query('ROLLBACK');
          return res.status(400).json({
            error: 'LGA does not belong to selected state'
          });
        }
      }

      if (d.facilityId) {
        const facility = await client.query(
          `
          SELECT f.id
          FROM facilities f
          JOIN lgas l
            ON l.id = f.lga_id
          WHERE f.id = $1
            AND f.is_active = true
            AND l.state_id = $2
            AND (
              $3::uuid IS NULL
              OR f.lga_id = $3
            )
          `,
          [
            d.facilityId,
            d.stateId,
            d.lgaId ?? null
          ]
        );

        if (!facility.rowCount) {
          await client.query('ROLLBACK');
          return res.status(400).json({
            error: 'Facility does not belong to selected geography'
          });
        }
      }

      const passwordHash = await bcrypt.hash(d.password, 12);

      const user = await client.query(
        `
        INSERT INTO users (
          full_name,
          email,
          password_hash,
          is_active,
          account_status
        )
        VALUES ($1, $2, $3, false, 'pending')
        RETURNING id
        `,
        [
          d.fullName,
          d.email.toLowerCase(),
          passwordHash
        ]
      );

      await client.query(
        `
        INSERT INTO user_registration_requests (
          user_id,
          requested_state_id,
          requested_lga_id,
          requested_facility_id
        )
        VALUES ($1, $2, $3, $4)
        `,
        [
          user.rows[0].id,
          d.stateId,
          d.lgaId ?? null,
          d.facilityId ?? null
        ]
      );

      // Notify authorized administrators.
      await client.query(
        `
        INSERT INTO notifications (
          user_id,
          event_code,
          title,
          body,
          link_path
        )
        SELECT DISTINCT
          a.user_id,
          'user_registration',
          'New user registration',
          $1,
          '/admin/registrations'
        FROM user_role_assignments a
        JOIN roles r
          ON r.id = a.role_id
        WHERE (
          r.code = 'state_admin'
          AND a.scope_type = 'state'
          AND a.state_id = $2
        )
        OR (
          r.code = 'national_admin'
          AND a.scope_type = 'national'
        )
        `,
        [
          `${d.fullName} has registered and awaits role assignment.`,
          d.stateId
        ]
      );

      await client.query('COMMIT');

      return res.status(201).json({
        message: 'Registration received. Await administrator review.'
      });
    } catch (error) {
      await client.query('ROLLBACK');

      if (error.code === '23505') {
        return res.status(409).json({
          error: 'Email already registered'
        });
      }

      next(error);
    } finally {
      client.release();
    }
  }
);

export default router;
