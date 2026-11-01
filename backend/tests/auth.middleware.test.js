import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';

const TEST_SECRET = 'a-very-secure-test-jwt-secret-key-32-chars-long';
process.env.JWT_SECRET = TEST_SECRET;
process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgres://dummy:dummy@localhost:5432/dummy';

const { pool } = await import('../src/config/db.js');
const { requireAuth, requireNationalAdmin } = await import('../src/middleware/auth.js');

const USER_ID = '11111111-1111-4111-8111-111111111111';

function createMockRes() {
  return {
    statusCode: null,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(data) {
      this.body = data;
      return this;
    }
  };
}

// ── requireAuth ───────────────────────────────────────────────────────────────

test('requireAuth: returns 401 when Authorization header is missing', async () => {
  const req = { headers: {} };
  const res = createMockRes();
  let nextCalled = false;

  await requireAuth(req, res, () => {
    nextCalled = true;
  });

  assert.equal(res.statusCode, 401);
  assert.deepEqual(res.body, { error: 'Authentication required' });
  assert.equal(nextCalled, false);
});

test('requireAuth: returns 401 when Authorization header does not use Bearer scheme', async () => {
  const req = { headers: { authorization: 'Basic dXNlcjpwYXNz' } };
  const res = createMockRes();
  let nextCalled = false;

  await requireAuth(req, res, () => {
    nextCalled = true;
  });

  assert.equal(res.statusCode, 401);
  assert.deepEqual(res.body, { error: 'Authentication required' });
  assert.equal(nextCalled, false);
});

test('requireAuth: returns 401 for malformed JWT token', async () => {
  const req = { headers: { authorization: 'Bearer not-a-valid-token' } };
  const res = createMockRes();
  let nextCalled = false;

  await requireAuth(req, res, () => {
    nextCalled = true;
  });

  assert.equal(res.statusCode, 401);
  assert.deepEqual(res.body, { error: 'Invalid or expired token' });
  assert.equal(nextCalled, false);
});

test('requireAuth: returns 401 for expired JWT token', async () => {
  const expiredToken = jwt.sign({ sub: USER_ID }, TEST_SECRET, { algorithm: 'HS256', expiresIn: '-1s' });
  const req = { headers: { authorization: `Bearer ${expiredToken}` } };
  const res = createMockRes();
  let nextCalled = false;

  await requireAuth(req, res, () => {
    nextCalled = true;
  });

  assert.equal(res.statusCode, 401);
  assert.deepEqual(res.body, { error: 'Invalid or expired token' });
  assert.equal(nextCalled, false);
});

test('requireAuth: returns 401 when user is not found in database', async () => {
  const token = jwt.sign({ sub: USER_ID }, TEST_SECRET, { algorithm: 'HS256' });
  const req = { headers: { authorization: `Bearer ${token}` } };
  const res = createMockRes();
  let nextCalled = false;

  mock.method(pool, 'query', async () => ({ rowCount: 0, rows: [] }));

  await requireAuth(req, res, () => {
    nextCalled = true;
  });

  assert.equal(res.statusCode, 401);
  assert.deepEqual(res.body, { error: 'Invalid user' });
  assert.equal(nextCalled, false);
  mock.restoreAll();
});

test('requireAuth: returns 401 when user exists but is_active is false', async () => {
  const token = jwt.sign({ sub: USER_ID }, TEST_SECRET, { algorithm: 'HS256' });
  const req = { headers: { authorization: `Bearer ${token}` } };
  const res = createMockRes();
  let nextCalled = false;

  mock.method(pool, 'query', async () => ({
    rowCount: 1,
    rows: [{ id: USER_ID, full_name: 'Jane Doe', email: 'jane@example.com', is_active: false, account_status: 'approved' }]
  }));

  await requireAuth(req, res, () => {
    nextCalled = true;
  });

  assert.equal(res.statusCode, 401);
  assert.deepEqual(res.body, { error: 'Invalid user' });
  assert.equal(nextCalled, false);
  mock.restoreAll();
});

test('requireAuth: returns 401 when user account_status is not approved', async () => {
  const token = jwt.sign({ sub: USER_ID }, TEST_SECRET, { algorithm: 'HS256' });
  const req = { headers: { authorization: `Bearer ${token}` } };
  const res = createMockRes();
  let nextCalled = false;

  mock.method(pool, 'query', async () => ({
    rowCount: 1,
    rows: [{ id: USER_ID, full_name: 'Jane Doe', email: 'jane@example.com', is_active: true, account_status: 'pending' }]
  }));

  await requireAuth(req, res, () => {
    nextCalled = true;
  });

  assert.equal(res.statusCode, 401);
  assert.deepEqual(res.body, { error: 'Invalid user' });
  assert.equal(nextCalled, false);
  mock.restoreAll();
});

test('requireAuth: succeeds, attaches req.user, and calls next() for active and approved user', async () => {
  const token = jwt.sign({ sub: USER_ID }, TEST_SECRET, { algorithm: 'HS256' });
  const req = { headers: { authorization: `Bearer ${token}` } };
  const res = createMockRes();
  let nextCalled = false;
  const userRow = {
    id: USER_ID,
    full_name: 'Jane Doe',
    email: 'jane@example.com',
    is_active: true,
    account_status: 'approved'
  };

  mock.method(pool, 'query', async (sql, params) => {
    assert.match(sql, /FROM users WHERE id=\$1/);
    assert.deepEqual(params, [USER_ID]);
    return { rowCount: 1, rows: [userRow] };
  });

  await requireAuth(req, res, () => {
    nextCalled = true;
  });

  assert.equal(res.statusCode, null);
  assert.equal(nextCalled, true);
  assert.deepEqual(req.user, userRow);
  mock.restoreAll();
});

test('requireAuth: forwards database errors to next(err)', async () => {
  const token = jwt.sign({ sub: USER_ID }, TEST_SECRET, { algorithm: 'HS256' });
  const req = { headers: { authorization: `Bearer ${token}` } };
  const res = createMockRes();
  const dbError = new Error('Database connection failed');
  let forwardedError = null;

  mock.method(pool, 'query', async () => {
    throw dbError;
  });

  await requireAuth(req, res, (err) => {
    forwardedError = err;
  });

  assert.equal(forwardedError, dbError);
  mock.restoreAll();
});

// ── requireNationalAdmin ──────────────────────────────────────────────────────

test('requireNationalAdmin: calls next() when user has national_admin role', async () => {
  const req = { user: { id: USER_ID } };
  const res = createMockRes();
  let nextCalled = false;

  mock.method(pool, 'query', async (sql, params) => {
    assert.match(sql, /FROM user_role_assignments/);
    assert.match(sql, /national_admin/);
    assert.deepEqual(params, [USER_ID]);
    return { rowCount: 1, rows: [{ '?column?': 1 }] };
  });

  await new Promise((resolve) => {
    requireNationalAdmin(req, res, () => {
      nextCalled = true;
      resolve();
    });
  });

  assert.equal(nextCalled, true);
  assert.equal(res.statusCode, null);
  mock.restoreAll();
});

test('requireNationalAdmin: returns 403 when user does not have national_admin role', async () => {
  const req = { user: { id: USER_ID } };
  const res = createMockRes();
  let nextCalled = false;

  mock.method(pool, 'query', async () => ({ rowCount: 0, rows: [] }));

  await new Promise((resolve) => {
    // res.json is synchronous in our mock, but requireNationalAdmin uses a promise
    const origJson = res.json.bind(res);
    res.json = (data) => {
      origJson(data);
      resolve();
    };
    requireNationalAdmin(req, res, () => {
      nextCalled = true;
      resolve();
    });
  });

  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 403);
  assert.deepEqual(res.body, { error: 'Insufficient permissions' });
  mock.restoreAll();
});

test('requireNationalAdmin: forwards database errors to next(err)', async () => {
  const req = { user: { id: USER_ID } };
  const res = createMockRes();
  const dbError = new Error('Database query failure');
  let forwardedError = null;

  mock.method(pool, 'query', async () => {
    throw dbError;
  });

  await new Promise((resolve) => {
    requireNationalAdmin(req, res, (err) => {
      forwardedError = err;
      resolve();
    });
  });

  assert.equal(forwardedError, dbError);
  mock.restoreAll();
});

