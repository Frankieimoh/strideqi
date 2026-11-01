import test, { mock } from 'node:test';
import assert from 'node:assert/strict';

process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgres://dummy:dummy@localhost:5432/dummy';

const { pool } = await import('../src/config/db.js');
const { createAssignmentHandler } = await import('../src/modules/assignments/controller.js');

const ADMIN_USER_ID = '11111111-1111-4111-8111-111111111111';
const TARGET_USER_ID = '22222222-2222-4222-8222-222222222222';
const STATE_ID = '33333333-3333-4333-8333-333333333333';
const LGA_ID = '44444444-4444-4444-8444-444444444444';
const FACILITY_ID = '55555555-5555-4555-8555-555555555555';

function createMockRes() {
  return {
    statusCode: null,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    sendStatus(code) {
      this.statusCode = code;
      return this;
    },
    json(data) {
      this.body = data;
      return this;
    }
  };
}

function mockNationalAdmin(isNational) {
  mock.method(pool, 'query', async (sql) => {
    if (sql.includes('FROM user_role_assignments a JOIN roles r')) {
      return isNational
        ? { rowCount: 1, rows: [{ code: 'national_admin', scope_type: 'national', state_id: null, lga_id: null, facility_id: null }] }
        : { rowCount: 0, rows: [] };
    }
    throw new Error(`Unexpected query in auth mock: ${sql}`);
  });
}

// ── Authorization ─────────────────────────────────────────────────────────────

test('createAssignmentHandler: returns 403 when caller is not a national admin', async () => {
  mockNationalAdmin(false);

  const req = { user: { id: ADMIN_USER_ID }, body: {} };
  const res = createMockRes();

  await createAssignmentHandler(req, res);

  assert.equal(res.statusCode, 403);
  mock.restoreAll();
});

// ── Role-Scope Consistency ────────────────────────────────────────────────────

test('createAssignmentHandler: rejects facility_focal with national scope', async () => {
  mockNationalAdmin(true);

  const req = {
    user: { id: ADMIN_USER_ID },
    body: {
      user_id: TARGET_USER_ID,
      role_code: 'facility_focal',
      scope_type: 'national'
    }
  };
  const res = createMockRes();

  await createAssignmentHandler(req, res);

  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.body, { error: 'Role requires a different scope' });
  mock.restoreAll();
});

test('createAssignmentHandler: rejects national_admin with facility scope', async () => {
  mockNationalAdmin(true);

  const req = {
    user: { id: ADMIN_USER_ID },
    body: {
      user_id: TARGET_USER_ID,
      role_code: 'national_admin',
      scope_type: 'facility',
      facility_id: FACILITY_ID
    }
  };
  const res = createMockRes();

  await createAssignmentHandler(req, res);

  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.body, { error: 'Role requires a different scope' });
  mock.restoreAll();
});

test('createAssignmentHandler: rejects state_coordinator with lga scope', async () => {
  mockNationalAdmin(true);

  const req = {
    user: { id: ADMIN_USER_ID },
    body: {
      user_id: TARGET_USER_ID,
      role_code: 'state_coordinator',
      scope_type: 'lga',
      lga_id: LGA_ID
    }
  };
  const res = createMockRes();

  await createAssignmentHandler(req, res);

  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.body, { error: 'Role requires a different scope' });
  mock.restoreAll();
});

test('createAssignmentHandler: rejects lga_supervisor with state scope', async () => {
  mockNationalAdmin(true);

  const req = {
    user: { id: ADMIN_USER_ID },
    body: {
      user_id: TARGET_USER_ID,
      role_code: 'lga_supervisor',
      scope_type: 'state',
      state_id: STATE_ID
    }
  };
  const res = createMockRes();

  await createAssignmentHandler(req, res);

  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.body, { error: 'Role requires a different scope' });
  mock.restoreAll();
});

// ── Geographic ID Matching ────────────────────────────────────────────────────

test('createAssignmentHandler: rejects state scope without state_id', async () => {
  mockNationalAdmin(true);

  const req = {
    user: { id: ADMIN_USER_ID },
    body: {
      user_id: TARGET_USER_ID,
      role_code: 'state_coordinator',
      scope_type: 'state'
    }
  };
  const res = createMockRes();

  await createAssignmentHandler(req, res);

  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.body, { error: 'Exactly one matching scope ID required, or none for national' });
  mock.restoreAll();
});

// ── Target User Validation ───────────────────────────────────────────────────

test('createAssignmentHandler: returns 404 when target user is not found', async () => {
  mock.method(pool, 'query', async (sql) => {
    if (sql.includes('FROM user_role_assignments a JOIN roles r')) {
      return {
        rowCount: 1,
        rows: [{ code: 'national_admin', scope_type: 'national', state_id: null, lga_id: null, facility_id: null }]
      };
    }
    if (sql.includes('FROM users')) {
      return { rowCount: 0, rows: [] };
    }
    throw new Error(`Unexpected query: ${sql}`);
  });

  const req = {
    user: { id: ADMIN_USER_ID },
    body: {
      user_id: TARGET_USER_ID,
      role_code: 'national_admin',
      scope_type: 'national'
    }
  };
  const res = createMockRes();

  await createAssignmentHandler(req, res);

  assert.equal(res.statusCode, 404);
  assert.deepEqual(res.body, { error: 'User not found' });
  mock.restoreAll();
});

test('createAssignmentHandler: returns 409 when target user is inactive', async () => {
  mock.method(pool, 'query', async (sql) => {
    if (sql.includes('FROM user_role_assignments a JOIN roles r')) {
      return {
        rowCount: 1,
        rows: [{ code: 'national_admin', scope_type: 'national', state_id: null, lga_id: null, facility_id: null }]
      };
    }
    if (sql.includes('FROM users')) {
      return {
        rowCount: 1,
        rows: [{ id: TARGET_USER_ID, is_active: false, account_status: 'approved' }]
      };
    }
    throw new Error(`Unexpected query: ${sql}`);
  });

  const req = {
    user: { id: ADMIN_USER_ID },
    body: {
      user_id: TARGET_USER_ID,
      role_code: 'national_admin',
      scope_type: 'national'
    }
  };
  const res = createMockRes();

  await createAssignmentHandler(req, res);

  assert.equal(res.statusCode, 409);
  assert.deepEqual(res.body, { error: 'User is not active and approved' });
  mock.restoreAll();
});

test('createAssignmentHandler: returns 409 when target user account_status is pending', async () => {
  mock.method(pool, 'query', async (sql) => {
    if (sql.includes('FROM user_role_assignments a JOIN roles r')) {
      return {
        rowCount: 1,
        rows: [{ code: 'national_admin', scope_type: 'national', state_id: null, lga_id: null, facility_id: null }]
      };
    }
    if (sql.includes('FROM users')) {
      return {
        rowCount: 1,
        rows: [{ id: TARGET_USER_ID, is_active: true, account_status: 'pending' }]
      };
    }
    throw new Error(`Unexpected query: ${sql}`);
  });

  const req = {
    user: { id: ADMIN_USER_ID },
    body: {
      user_id: TARGET_USER_ID,
      role_code: 'national_admin',
      scope_type: 'national'
    }
  };
  const res = createMockRes();

  await createAssignmentHandler(req, res);

  assert.equal(res.statusCode, 409);
  assert.deepEqual(res.body, { error: 'User is not active and approved' });
  mock.restoreAll();
});

test('createAssignmentHandler: returns 409 when target user account_status is rejected', async () => {
  mock.method(pool, 'query', async (sql) => {
    if (sql.includes('FROM user_role_assignments a JOIN roles r')) {
      return {
        rowCount: 1,
        rows: [{ code: 'national_admin', scope_type: 'national', state_id: null, lga_id: null, facility_id: null }]
      };
    }
    if (sql.includes('FROM users')) {
      return {
        rowCount: 1,
        rows: [{ id: TARGET_USER_ID, is_active: true, account_status: 'rejected' }]
      };
    }
    throw new Error(`Unexpected query: ${sql}`);
  });

  const req = {
    user: { id: ADMIN_USER_ID },
    body: {
      user_id: TARGET_USER_ID,
      role_code: 'national_admin',
      scope_type: 'national'
    }
  };
  const res = createMockRes();

  await createAssignmentHandler(req, res);

  assert.equal(res.statusCode, 409);
  assert.deepEqual(res.body, { error: 'User is not active and approved' });
  mock.restoreAll();
});

// ── Geographic Validation ─────────────────────────────────────────────────────

test('createAssignmentHandler: returns 400 when referenced state does not exist or is inactive', async () => {
  mock.method(pool, 'query', async (sql) => {
    if (sql.includes('FROM user_role_assignments a JOIN roles r')) {
      return {
        rowCount: 1,
        rows: [{ code: 'national_admin', scope_type: 'national', state_id: null, lga_id: null, facility_id: null }]
      };
    }
    if (sql.includes('FROM users')) {
      return {
        rowCount: 1,
        rows: [{ id: TARGET_USER_ID, is_active: true, account_status: 'approved' }]
      };
    }
    if (sql.includes('FROM states')) {
      return { rowCount: 0, rows: [] };
    }
    throw new Error(`Unexpected query: ${sql}`);
  });

  const req = {
    user: { id: ADMIN_USER_ID },
    body: {
      user_id: TARGET_USER_ID,
      role_code: 'state_coordinator',
      scope_type: 'state',
      state_id: STATE_ID
    }
  };
  const res = createMockRes();

  await createAssignmentHandler(req, res);

  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.body, { error: 'Invalid geographic assignment' });
  mock.restoreAll();
});

test('createAssignmentHandler: returns 400 when referenced LGA does not exist or parent state is inactive', async () => {
  mock.method(pool, 'query', async (sql) => {
    if (sql.includes('FROM user_role_assignments a JOIN roles r')) {
      return {
        rowCount: 1,
        rows: [{ code: 'national_admin', scope_type: 'national', state_id: null, lga_id: null, facility_id: null }]
      };
    }
    if (sql.includes('FROM users')) {
      return {
        rowCount: 1,
        rows: [{ id: TARGET_USER_ID, is_active: true, account_status: 'approved' }]
      };
    }
    if (sql.includes('FROM lgas')) {
      return { rowCount: 0, rows: [] };
    }
    throw new Error(`Unexpected query: ${sql}`);
  });

  const req = {
    user: { id: ADMIN_USER_ID },
    body: {
      user_id: TARGET_USER_ID,
      role_code: 'lga_supervisor',
      scope_type: 'lga',
      lga_id: LGA_ID
    }
  };
  const res = createMockRes();

  await createAssignmentHandler(req, res);

  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.body, { error: 'Invalid geographic assignment' });
  mock.restoreAll();
});

test('createAssignmentHandler: returns 400 when referenced facility does not exist or parent is inactive', async () => {
  mock.method(pool, 'query', async (sql) => {
    if (sql.includes('FROM user_role_assignments a JOIN roles r')) {
      return {
        rowCount: 1,
        rows: [{ code: 'national_admin', scope_type: 'national', state_id: null, lga_id: null, facility_id: null }]
      };
    }
    if (sql.includes('FROM users')) {
      return {
        rowCount: 1,
        rows: [{ id: TARGET_USER_ID, is_active: true, account_status: 'approved' }]
      };
    }
    if (sql.includes('FROM facilities')) {
      return { rowCount: 0, rows: [] };
    }
    throw new Error(`Unexpected query: ${sql}`);
  });

  const req = {
    user: { id: ADMIN_USER_ID },
    body: {
      user_id: TARGET_USER_ID,
      role_code: 'facility_focal',
      scope_type: 'facility',
      facility_id: FACILITY_ID
    }
  };
  const res = createMockRes();

  await createAssignmentHandler(req, res);

  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.body, { error: 'Invalid geographic assignment' });
  mock.restoreAll();
});

// ── Duplicate Assignment Handling ─────────────────────────────────────────────

test('createAssignmentHandler: returns 409 when unique constraint uq_user_role_scope is violated', async () => {
  const duplicateError = new Error('duplicate key value violates unique constraint "uq_user_role_scope"');
  duplicateError.code = '23505';
  duplicateError.constraint = 'uq_user_role_scope';

  mock.method(pool, 'query', async (sql) => {
    if (sql.includes('FROM user_role_assignments a JOIN roles r')) {
      return {
        rowCount: 1,
        rows: [{ code: 'national_admin', scope_type: 'national', state_id: null, lga_id: null, facility_id: null }]
      };
    }
    if (sql.includes('FROM users')) {
      return {
        rowCount: 1,
        rows: [{ id: TARGET_USER_ID, is_active: true, account_status: 'approved' }]
      };
    }
    if (sql.includes('INSERT INTO user_role_assignments')) {
      throw duplicateError;
    }
    throw new Error(`Unexpected query: ${sql}`);
  });

  const req = {
    user: { id: ADMIN_USER_ID },
    body: {
      user_id: TARGET_USER_ID,
      role_code: 'national_admin',
      scope_type: 'national'
    }
  };
  const res = createMockRes();

  await createAssignmentHandler(req, res);

  assert.equal(res.statusCode, 409);
  assert.deepEqual(res.body, { error: 'Role assignment already exists' });
  mock.restoreAll();
});

test('createAssignmentHandler: rethrows unexpected unique constraint violation on different constraint', async () => {
  const unrelatedUniqueError = new Error('duplicate key value violates unique constraint "users_email_lower_unique"');
  unrelatedUniqueError.code = '23505';
  unrelatedUniqueError.constraint = 'users_email_lower_unique';

  mock.method(pool, 'query', async (sql) => {
    if (sql.includes('FROM user_role_assignments a JOIN roles r')) {
      return {
        rowCount: 1,
        rows: [{ code: 'national_admin', scope_type: 'national', state_id: null, lga_id: null, facility_id: null }]
      };
    }
    if (sql.includes('FROM users')) {
      return {
        rowCount: 1,
        rows: [{ id: TARGET_USER_ID, is_active: true, account_status: 'approved' }]
      };
    }
    if (sql.includes('INSERT INTO user_role_assignments')) {
      throw unrelatedUniqueError;
    }
    throw new Error(`Unexpected query: ${sql}`);
  });

  const req = {
    user: { id: ADMIN_USER_ID },
    body: {
      user_id: TARGET_USER_ID,
      role_code: 'national_admin',
      scope_type: 'national'
    }
  };
  const res = createMockRes();

  await assert.rejects(
    async () => {
      await createAssignmentHandler(req, res);
    },
    (err) => err === unrelatedUniqueError
  );

  mock.restoreAll();
});

test('createAssignmentHandler: rethrows unexpected database error during assignment insertion', async () => {
  const dbError = new Error('Connection terminated unexpectedly');
  dbError.code = 'ECONNRESET';

  mock.method(pool, 'query', async (sql) => {
    if (sql.includes('FROM user_role_assignments a JOIN roles r')) {
      return {
        rowCount: 1,
        rows: [{ code: 'national_admin', scope_type: 'national', state_id: null, lga_id: null, facility_id: null }]
      };
    }
    if (sql.includes('FROM users')) {
      return {
        rowCount: 1,
        rows: [{ id: TARGET_USER_ID, is_active: true, account_status: 'approved' }]
      };
    }
    if (sql.includes('INSERT INTO user_role_assignments')) {
      throw dbError;
    }
    throw new Error(`Unexpected query: ${sql}`);
  });

  const req = {
    user: { id: ADMIN_USER_ID },
    body: {
      user_id: TARGET_USER_ID,
      role_code: 'national_admin',
      scope_type: 'national'
    }
  };
  const res = createMockRes();

  await assert.rejects(
    async () => {
      await createAssignmentHandler(req, res);
    },
    (err) => err === dbError
  );

  mock.restoreAll();
});

// ── Successful Creation ───────────────────────────────────────────────────────

test('createAssignmentHandler: creates national assignment for active, approved user without geographic lookup', async () => {
  const insertedRow = {
    id: '66666666-6666-4666-8666-666666666666',
    user_id: TARGET_USER_ID,
    role_id: '77777777-7777-4777-8777-777777777777',
    scope_type: 'national'
  };

  mock.method(pool, 'query', async (sql) => {
    if (sql.includes('FROM user_role_assignments a JOIN roles r')) {
      return {
        rowCount: 1,
        rows: [{ code: 'national_admin', scope_type: 'national', state_id: null, lga_id: null, facility_id: null }]
      };
    }
    if (sql.includes('FROM users')) {
      return {
        rowCount: 1,
        rows: [{ id: TARGET_USER_ID, is_active: true, account_status: 'approved' }]
      };
    }
    if (sql.includes('INSERT INTO user_role_assignments')) {
      return { rowCount: 1, rows: [insertedRow] };
    }
    throw new Error(`Unexpected query: ${sql}`);
  });

  const req = {
    user: { id: ADMIN_USER_ID },
    body: {
      user_id: TARGET_USER_ID,
      role_code: 'national_admin',
      scope_type: 'national'
    }
  };
  const res = createMockRes();

  await createAssignmentHandler(req, res);

  assert.equal(res.statusCode, 201);
  assert.deepEqual(res.body, insertedRow);
  mock.restoreAll();
});

test('createAssignmentHandler: creates valid facility assignment when user and facility are active', async () => {
  const insertedRow = {
    id: '66666666-6666-4666-8666-666666666666',
    user_id: TARGET_USER_ID,
    role_id: '77777777-7777-4777-8777-777777777777',
    scope_type: 'facility',
    facility_id: FACILITY_ID
  };

  mock.method(pool, 'query', async (sql) => {
    if (sql.includes('FROM user_role_assignments a JOIN roles r')) {
      return {
        rowCount: 1,
        rows: [{ code: 'national_admin', scope_type: 'national', state_id: null, lga_id: null, facility_id: null }]
      };
    }
    if (sql.includes('FROM users')) {
      return {
        rowCount: 1,
        rows: [{ id: TARGET_USER_ID, is_active: true, account_status: 'approved' }]
      };
    }
    if (sql.includes('FROM facilities')) {
      return {
        rowCount: 1,
        rows: [{ state_id: STATE_ID }]
      };
    }
    if (sql.includes('INSERT INTO user_role_assignments')) {
      return { rowCount: 1, rows: [insertedRow] };
    }
    throw new Error(`Unexpected query: ${sql}`);
  });

  const req = {
    user: { id: ADMIN_USER_ID },
    body: {
      user_id: TARGET_USER_ID,
      role_code: 'facility_focal',
      scope_type: 'facility',
      facility_id: FACILITY_ID
    }
  };
  const res = createMockRes();

  await createAssignmentHandler(req, res);

  assert.equal(res.statusCode, 201);
  assert.deepEqual(res.body, insertedRow);
  mock.restoreAll();
});

test('createAssignmentHandler: accepts me_officer at active state scope and creates assignment', async () => {
  const insertedRow = {
    id: '66666666-6666-4666-8666-666666666666',
    user_id: TARGET_USER_ID,
    role_id: '77777777-7777-4777-8777-777777777777',
    scope_type: 'state',
    state_id: STATE_ID
  };

  mock.method(pool, 'query', async (sql) => {
    if (sql.includes('FROM user_role_assignments a JOIN roles r')) {
      return {
        rowCount: 1,
        rows: [{ code: 'national_admin', scope_type: 'national', state_id: null, lga_id: null, facility_id: null }]
      };
    }
    if (sql.includes('FROM users')) {
      return {
        rowCount: 1,
        rows: [{ id: TARGET_USER_ID, is_active: true, account_status: 'approved' }]
      };
    }
    if (sql.includes('FROM states')) {
      return {
        rowCount: 1,
        rows: [{ state_id: STATE_ID }]
      };
    }
    if (sql.includes('INSERT INTO user_role_assignments')) {
      return { rowCount: 1, rows: [insertedRow] };
    }
    throw new Error(`Unexpected query: ${sql}`);
  });

  const req = {
    user: { id: ADMIN_USER_ID },
    body: {
      user_id: TARGET_USER_ID,
      role_code: 'me_officer',
      scope_type: 'state',
      state_id: STATE_ID
    }
  };
  const res = createMockRes();

  await createAssignmentHandler(req, res);

  assert.equal(res.statusCode, 201);
  assert.deepEqual(res.body, insertedRow);
  mock.restoreAll();
});
