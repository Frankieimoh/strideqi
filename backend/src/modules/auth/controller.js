import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { pool } from '../../config/db.js';

import {
  loginSchema,
  uuid,
  registrationSchema
} from './schema.js';

import {
  getUserAssignments,
  getRegistrationStates,
  getRegistrationLgas,
  getRegistrationFacilities,
  createRegistration
} from './service.js';

// Return only safe user information.
// Password hashes must never be included in API responses.
function publicUser(user, assignments) {
  return {
    id: user.id,
    fullName: user.full_name,
    email: user.email,
    accountStatus: user.account_status,
    roles: assignments
  };
}

// Authenticate an existing approved user.
export async function login(req, res, next) {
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

    const token = jwt.sign({}, process.env.JWT_SECRET, {
      subject: user.id,
      expiresIn: '15m',
      algorithm: 'HS256'
    });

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

// Retrieve the currently authenticated user.
export async function getCurrentUser(req, res, next) {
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
}

// List active states available for registration.
export async function listRegistrationStates(_req, res, next) {
  try {
    const states = await getRegistrationStates();

    return res.json(states);
  } catch (error) {
    next(error);
  }
}

// List LGAs belonging to the selected state.
export async function listRegistrationLgas(req, res, next) {
  try {
    if (!uuid.safeParse(req.query.state_id).success) {
      return res.status(400).json({
        error: 'Valid state_id required'
      });
    }

    const lgas = await getRegistrationLgas(req.query.state_id);

    return res.json(lgas);
  } catch (error) {
    next(error);
  }
}

// List active facilities belonging to the selected LGA.
export async function listRegistrationFacilities(req, res, next) {
  try {
    if (!uuid.safeParse(req.query.lga_id).success) {
      return res.status(400).json({
        error: 'Valid lga_id required'
      });
    }

    const facilities = await getRegistrationFacilities(req.query.lga_id);

    return res.json(facilities);
  } catch (error) {
    next(error);
  }
}

// Register a new user for administrator review.
// Requested geography does not grant access permissions.
export async function registerUser(req, res, next) {
  try {
    const parsed = registrationSchema.safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({
        error: 'Invalid registration details',
        details: parsed.error.flatten()
      });
    }

    const result = await createRegistration(parsed.data);

    if (result.error) {
      return res.status(result.status).json({
        error: result.error
      });
    }

    return res.status(201).json({
      message: 'Registration received. Await administrator review.'
    });
  } catch (error) {
    next(error);
  }
}
