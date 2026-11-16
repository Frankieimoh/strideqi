// Signing in for tests: a session row is added to the test database and its
// key placed in the browser's cookie, the same way a real sign-in ends up.
// No passwords are used or stored.
import crypto from 'node:crypto';
import { API_URL, TEST_DB_URL, pg } from './env.mjs';
import { PEOPLE } from './people.mjs';

const pool = new pg.Pool({ connectionString: TEST_DB_URL, max: 3 });

export const db = {
  query: async (sql, params = []) => (await pool.query(sql, params)).rows,
  one: async (sql, params = []) => (await pool.query(sql, params)).rows[0]
};

async function newSession(who) {
  const person = PEOPLE[who];
  if (!person) throw new Error(`No test account called ${who}`);
  const token = crypto.randomBytes(32).toString('base64url');
  const hash = crypto.createHash('sha256').update(token).digest('hex');
  await pool.query(
    `INSERT INTO user_sessions (user_id, refresh_token_hash, expires_at, last_used_at)
     VALUES ($1, $2, now() + interval '12 hours', now())`,
    [person.id, hash]
  );
  return token;
}

/** Signs a browser context in as one of the test accounts. */
export async function signIn(context, who) {
  const token = await newSession(who);
  await context.addCookies([{ name: 'cqi_session', value: token, domain: 'localhost', path: '/api/auth', httpOnly: true, sameSite: 'Strict' }]);
}

/** A small API client for one test account, for setting up data quickly. */
export async function apiAs(who) {
  const token = await newSession(who);
  const r = await fetch(`${API_URL}/auth/refresh`, {
    method: 'POST',
    headers: { Cookie: `cqi_session=${token}`, 'X-CQI-Request': '1' }
  });
  if (!r.ok) throw new Error(`Could not start an API session for ${who}: ${r.status}`);
  const { accessToken } = await r.json();
  const call = async (method, path, body) => {
    const res = await fetch(`${API_URL}${path}`, {
      method,
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    const data = await res.json().catch(() => ({}));
    return { status: res.status, data };
  };
  // ok() calls fail the test at once if the server refuses.
  const ok = async (method, path, body) => {
    const r2 = await call(method, path, body);
    if (r2.status >= 400) throw new Error(`${method} ${path} → ${r2.status}: ${JSON.stringify(r2.data)}`);
    return r2.data;
  };
  return { call, ok };
}

export const endDb = () => pool.end();
