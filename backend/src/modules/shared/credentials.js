import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';

// Rules for email and password changes, shared by self-service and administrators.

export const PASSWORD_MIN = 12;
export const PASSWORD_MAX = 128;

// Returns a sentence saying what is wrong with a new password, or null when it is fine.
export function passwordProblem(password, { email = '', current = '' } = {}) {
  if (typeof password !== 'string' || password.length < PASSWORD_MIN) return `Use at least ${PASSWORD_MIN} characters.`;
  if (password.length > PASSWORD_MAX) return `Use at most ${PASSWORD_MAX} characters.`;
  if (current && password === current) return 'The new password must be different from the current one.';
  if (email && password.toLowerCase().includes(email.split('@')[0].toLowerCase()) && email.split('@')[0].length >= 4) {
    return 'Do not use your email name in the password.';
  }
  return null;
}

// A one-time password an administrator reads out or sends to the user.
// No 0/O or 1/l/I, so it can be read over the phone without mistakes.
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
export function temporaryPassword() {
  const pick = () => ALPHABET[crypto.randomInt(ALPHABET.length)];
  const group = () => Array.from({ length: 4 }, pick).join('');
  return `${group()}-${group()}-${group()}`;
}

// Saves a new password. Sessions started before now stop working.
export async function setPassword(client, userId, password, { mustChange = false } = {}) {
  const hash = await bcrypt.hash(password, 12);
  await client.query(
    `UPDATE users SET password_hash = $2, must_change_password = $3, password_changed_at = now(), updated_at = now() WHERE id = $1`,
    [userId, hash, mustChange]
  );
  // A new password ends every sign-in session for the account.
  await client.query('UPDATE user_sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [userId]);
}

// A session token is refused when it was issued before the last password change.
// iat is in whole seconds, so compare at that precision.
export function issuedBeforePasswordChange(iatSeconds, passwordChangedAt) {
  if (!passwordChangedAt || typeof iatSeconds !== 'number') return false;
  return iatSeconds < Math.floor(new Date(passwordChangedAt).getTime() / 1000);
}

export const emailInUse = async (client, email, exceptUserId) =>
  (await client.query('SELECT 1 FROM users WHERE lower(email) = lower($1) AND id <> $2', [email, exceptUserId])).rowCount > 0;

// Dummy hash so a wrong email takes as long as a wrong password.
export const DUMMY_HASH = '$2a$12$eImiTXuWVxfM37uY4JANjQe6N.nF0bTY1uV8YtL3rm0P6C1WbQ2Hu';
