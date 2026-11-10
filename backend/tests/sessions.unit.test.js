import test from 'node:test';
import assert from 'node:assert/strict';
import { cookieOptions, hashToken, newToken, readCookie, sessionProblem } from '../src/modules/auth/sessions.js';

const now = Date.parse('2026-11-10T12:00:00Z');
const hoursAgo = (h) => new Date(now - h * 3600 * 1000).toISOString();
const good = { revoked_at: null, created_at: hoursAgo(3), last_used_at: hoursAgo(0.5), expires_at: hoursAgo(-9) };
const user = { is_active: true, account_status: 'approved', password_changed_at: hoursAgo(100) };

test('sessions: cookie reading and the stored hash', () => {
  assert.equal(readCookie({ headers: { cookie: 'a=1; cqi_session=abc%2Bdef; b=2' } }), 'abc+def');
  assert.equal(readCookie({ headers: {} }), null);
  const token = newToken();
  assert.ok(token.length >= 40);
  assert.equal(hashToken(token).length, 64);
  assert.notEqual(hashToken(token), token);
});

test('sessions: the cookie is HttpOnly, SameSite=Strict and only sent to /api/auth', () => {
  const o = cookieOptions(1000);
  assert.equal(o.httpOnly, true);
  assert.equal(o.sameSite, 'strict');
  assert.equal(o.path, '/api/auth');
});

test('sessions: when a session can no longer be used', () => {
  assert.equal(sessionProblem(good, user, now), null);
  assert.equal(sessionProblem(null, user, now), 'No session');
  assert.equal(sessionProblem({ ...good, revoked_at: hoursAgo(1) }, user, now), 'Signed out');
  assert.equal(sessionProblem({ ...good, expires_at: hoursAgo(1) }, user, now), 'Session too old');
  assert.equal(sessionProblem({ ...good, last_used_at: hoursAgo(3) }, user, now), 'Session idle too long');
  assert.equal(sessionProblem(good, { ...user, account_status: 'suspended', is_active: false }, now), 'Account not active');
  assert.equal(sessionProblem(good, { ...user, password_changed_at: hoursAgo(1) }, now), 'Password changed');
});
