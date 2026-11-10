import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';

// Sign-in sessions (agreed 10 November 2026). After sign-in the browser holds
// only a random session key, in an HttpOnly cookie that page scripts cannot
// read, sent only to /api/auth. The server stores its SHA-256 hash. The page
// asks /api/auth/refresh for a short access token (15 minutes) and keeps that
// in memory, never in browser storage. A session ends when the user signs
// out, after SESSION_IDLE_HOURS without use (default 2), after
// SESSION_MAX_HOURS in total (default 12), when the password changes, or when
// the account is suspended.

export const COOKIE_NAME = 'cqi_session';
export const COOKIE_PATH = '/api/auth';
// Access tokens last ACCESS_TOKEN_MINUTES (default 15).
export const ACCESS_TOKEN_SECONDS = Math.round((Number(process.env.ACCESS_TOKEN_MINUTES) > 0 ? Number(process.env.ACCESS_TOKEN_MINUTES) : 15) * 60);
// Sent by our own page on refresh and sign-out. Other sites cannot add it
// without passing the CORS check, so a forged cross-site request is refused.
export const CSRF_HEADER = 'x-cqi-request';

const hours = (name, fallback) => {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};
export const idleMs = () => hours('SESSION_IDLE_HOURS', 2) * 3600 * 1000;
export const maxMs = () => hours('SESSION_MAX_HOURS', 12) * 3600 * 1000;

export const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');
export const newToken = () => crypto.randomBytes(32).toString('base64url');

/** The value of one cookie from the request's Cookie header. */
export function readCookie(req, name = COOKIE_NAME) {
  const header = req.headers?.cookie;
  if (!header) return null;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    if (part.slice(0, i).trim() === name) {
      const value = part.slice(i + 1).trim();
      try { return decodeURIComponent(value); } catch { return value; }
    }
  }
  return null;
}

/** Secure cookies need HTTPS: on in production, or when COOKIE_SECURE=true. */
export const secureCookies = () =>
  process.env.COOKIE_SECURE === 'true' || (process.env.NODE_ENV === 'production' && process.env.COOKIE_SECURE !== 'false');

export function cookieOptions(maxAgeMs) {
  return {
    httpOnly: true,
    secure: secureCookies(),
    sameSite: 'strict',
    path: COOKIE_PATH,
    maxAge: maxAgeMs
  };
}

export function setSessionCookie(res, token, expiresAt) {
  res.cookie(COOKIE_NAME, token, cookieOptions(Math.max(0, new Date(expiresAt).getTime() - Date.now())));
}

export function clearSessionCookie(res) {
  res.clearCookie(COOKIE_NAME, { ...cookieOptions(0), maxAge: undefined });
}

export function issueAccessToken(userId, sessionId) {
  return jwt.sign({ sid: sessionId }, process.env.JWT_SECRET, {
    subject: userId,
    expiresIn: ACCESS_TOKEN_SECONDS,
    algorithm: 'HS256'
  });
}

/** Starts a session for a user who has just signed in. Returns the cookie value and the row. */
export async function createSession(client, userId, userAgent) {
  const token = newToken();
  const expiresAt = new Date(Date.now() + maxMs());
  const row = (await client.query(
    `INSERT INTO user_sessions (user_id, refresh_token_hash, expires_at, last_used_at, user_agent)
     VALUES ($1, $2, $3, now(), $4) RETURNING id, expires_at`,
    [userId, hashToken(token), expiresAt, userAgent ? String(userAgent).slice(0, 200) : null]
  )).rows[0];
  return { token, session: row };
}

/**
 * Why a stored session can no longer be used, or null when it can.
 * session: { revoked_at, expires_at, last_used_at, created_at }; user: { is_active, account_status, password_changed_at }.
 */
export function sessionProblem(session, user, now = Date.now()) {
  if (!session) return 'No session';
  if (session.revoked_at) return 'Signed out';
  if (new Date(session.expires_at).getTime() <= now) return 'Session too old';
  if (new Date(session.last_used_at).getTime() + idleMs() <= now) return 'Session idle too long';
  if (!user || !user.is_active || user.account_status !== 'approved') return 'Account not active';
  if (user.password_changed_at && new Date(user.password_changed_at).getTime() > new Date(session.created_at).getTime()) {
    return 'Password changed';
  }
  return null;
}

export async function revokeUserSessions(client, userId) {
  await client.query('UPDATE user_sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [userId]);
}
