import { pool } from '../../config/db.js';
import bcrypt from 'bcryptjs';

// Insert a new user row created directly by a National Administrator.
// Returns the safe public columns of the created user.
//
// NOTE: Users created via this route are inserted with the column
// defaults from the database migrations — is_active defaults to true
// and account_status defaults to 'pending'. This means the user cannot
// log in (requireAuth rejects non-approved accounts) until an
// administrator also approves the account. This behaviour is preserved
// exactly from the original routes.js; it is a known inconsistency to
// be addressed in a future task.
export async function createUser(fullName, email, password) {
  const passwordHash = await bcrypt.hash(password, 12);

  const result = await pool.query(
    `INSERT INTO users (full_name, email, password_hash)
     VALUES ($1, $2, $3)
     RETURNING id, full_name, email, is_active, created_at`,
    [fullName, email, passwordHash]
  );

  return result.rows[0];
}

// Return the most recently created users, newest first.
// Hard-coded LIMIT 100 is preserved from the original implementation.
export async function listUsers() {
  const result = await pool.query(
    `SELECT id, full_name, email, is_active, created_at
     FROM users
     ORDER BY created_at DESC
     LIMIT 100`
  );

  return result.rows;
}

