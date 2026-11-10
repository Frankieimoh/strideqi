import { pool } from '../../config/db.js';
import bcrypt from 'bcryptjs';

// Retrieve role assignments granted by administrators.
// Registration requests do not grant access permissions.
export async function getUserAssignments(userId) {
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

// Retrieve active states for public registration.
export async function getRegistrationStates() {
  const result = await pool.query(
    `
    SELECT id, code, name
    FROM states
    WHERE is_active = true
    ORDER BY name
    `
  );

  return result.rows;
}

// Retrieve LGAs belonging to the selected state.
export async function getRegistrationLgas(stateId) {
  const result = await pool.query(
    `
    SELECT id, name
    FROM lgas
    WHERE state_id = $1
    ORDER BY name
    `,
    [stateId]
  );

  return result.rows;
}

// Retrieve active facilities belonging to the selected LGA.
export async function getRegistrationFacilities(lgaId) {
  const result = await pool.query(
    `
    SELECT id, name, code
    FROM facilities
    WHERE lga_id = $1
      AND is_active = true
    ORDER BY name
    `,
    [lgaId]
  );

  return result.rows;
}

// Create a pending registration.
// All database writes must succeed before the transaction commits.
export async function createRegistration(d) {
  const client = await pool.connect();

  let transactionOpen = false;

  try {
    await client.query('BEGIN');
    transactionOpen = true;

    // Validate selected state. National level applicants name no state.
    const state = d.nationalLevel ? null : await client.query(
      `
      SELECT id
      FROM states
      WHERE id = $1
        AND is_active = true
      `,
      [d.stateId]
    );

    if (state && !state.rowCount) {
      return {
        error: 'Invalid state',
        status: 400
      };
    }

    // Validate that the selected LGA belongs to the state.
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
        return {
          error: 'LGA does not belong to selected state',
          status: 400
        };
      }
    }

    // Validate facility and its geographic relationship.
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
        return {
          error: 'Facility does not belong to selected geography',
          status: 400
        };
      }
    }

    // Securely hash the password before storing it.
    const passwordHash = await bcrypt.hash(d.password, 12);

    // Create a new user with pending approval status.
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

    // Record the requested geographic assignment.
    // This does not grant the user access permissions.
    await client.query(
      `
      INSERT INTO user_registration_requests (
        user_id,
        requested_state_id,
        requested_lga_id,
        requested_facility_id,
        requested_national
      )
      VALUES ($1, $2, $3, $4, $5)
      `,
      [
        user.rows[0].id,
        d.nationalLevel ? null : d.stateId,
        d.nationalLevel ? null : d.lgaId ?? null,
        d.nationalLevel ? null : d.facilityId ?? null,
        Boolean(d.nationalLevel)
      ]
    );

    // Notify the State CQI Coordinators for the applicant's state.
    // If the state has none, or the applicant works at national level
    // (no state, so no coordinators match), notify the Super Administrators.
    await client.query(
      `
      WITH coordinators AS (
        SELECT a.user_id
        FROM user_role_assignments a
        JOIN roles r ON r.id = a.role_id
        WHERE r.code = 'state_coordinator'
          AND a.scope_type = 'state'
          AND a.state_id = $2
      ),
      recipients AS (
        SELECT user_id FROM coordinators
        UNION
        SELECT a.user_id
        FROM user_role_assignments a
        JOIN roles r ON r.id = a.role_id
        WHERE r.code = 'super_admin'
          AND a.scope_type = 'national'
          AND NOT EXISTS (SELECT 1 FROM coordinators)
      )
      INSERT INTO notifications (
        user_id,
        event_code,
        title,
        body,
        link_path
      )
      SELECT
        user_id,
        'user_registration',
        'New user registration',
        $1,
        '/users?tab=pending'
      FROM recipients
      `,
      [
        d.nationalLevel
          ? `${d.fullName} has registered at national level and awaits role assignment.`
          : `${d.fullName} has registered and awaits role assignment.`,
        d.nationalLevel ? null : d.stateId
      ]
    );

    // Commit only after all operations succeed.
    await client.query('COMMIT');
    transactionOpen = false;

    return {
      success: true
    };

  } catch (error) {
    // Preserve the original duplicate-email error response.
    if (error.code === '23505') {
      return {
        error: 'Email already registered',
        status: 409
      };
    }

    throw error;

  } finally {
    try {
      // Roll back any transaction that was not committed.
      if (transactionOpen) {
        await client.query('ROLLBACK');
      }
    } finally {
      // Always release the connection to the pool.
      client.release();
    }
  }
}
