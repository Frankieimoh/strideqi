import test, { mock } from 'node:test';
import assert from 'node:assert/strict';

process.env.DATABASE_URL =
  process.env.DATABASE_URL ||
  'postgres://dummy:dummy@localhost:5432/dummy';

const { pool } = await import('../src/config/db.js');
const { createAssignmentHandler } =
  await import('../src/modules/assignments/controller.js');

const ADMIN_USER_ID = '11111111-1111-4111-8111-111111111111';
const TARGET_USER_ID = '22222222-2222-4222-8222-222222222222';
const STATE_ID = '33333333-3333-4333-8333-333333333333';
const LGA_ID = '44444444-4444-4444-8444-444444444444';
const FACILITY_ID = '55555555-5555-4555-8555-555555555555';
const ASSIGNMENT_ID = '66666666-6666-4666-8666-666666666666';
const ROLE_ID = '77777777-7777-4777-8777-777777777777';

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

function makeRequest(body) {
  return {
    user: { id: ADMIN_USER_ID },
    body
  };
}

function makeAssignmentRow(scopeType, scopeId = null) {
  return {
    id: ASSIGNMENT_ID,
    user_id: TARGET_USER_ID,
    role_id: ROLE_ID,
    scope_type: scopeType,
    state_id: scopeType === 'state' ? scopeId : null,
    lga_id: scopeType === 'lga' ? scopeId : null,
    facility_id: scopeType === 'facility' ? scopeId : null
  };
}

/**
 * Mock authorization, user lookup and geographic validation.
 * Transactional inserts are handled separately through pool.connect().
 */
function setupDatabase({
  isNational = true,
  userExists = true,
  isActive = true,
  accountStatus = 'approved',
  geographyValid = true,
  assignmentRow = null,
  insertError = null,
  auditError = null,
  missingRole = false
} = {}) {
  const calls = [];
  let released = false;

  mock.method(pool, 'query', async (sql) => {
    if (sql.includes('FROM user_role_assignments a JOIN roles r')) {
      return isNational
        ? {
            rowCount: 1,
            rows: [{
              code: 'national_admin',
              scope_type: 'national',
              state_id: null,
              lga_id: null,
              facility_id: null
            }]
          }
        : { rowCount: 0, rows: [] };
    }

    if (sql.includes('FROM users')) {
      return userExists
        ? {
            rowCount: 1,
            rows: [{
              id: TARGET_USER_ID,
              is_active: isActive,
              account_status: accountStatus
            }]
          }
        : { rowCount: 0, rows: [] };
    }

    if (
      sql.includes('FROM states') ||
      sql.includes('FROM lgas') ||
      sql.includes('FROM facilities')
    ) {
      return geographyValid
        ? { rowCount: 1, rows: [{ state_id: STATE_ID }] }
        : { rowCount: 0, rows: [] };
    }

    throw new Error(`Unexpected pool query: ${sql}`);
  });

  mock.method(pool, 'connect', async () => ({
    async query(sql, params) {
      calls.push({ sql, params });

      if (['BEGIN', 'COMMIT', 'ROLLBACK'].includes(sql)) {
        return { rows: [] };
      }

      if (sql.includes('INSERT INTO user_role_assignments')) {
        if (insertError) {
          throw insertError;
        }

        return {
          rowCount: missingRole ? 0 : 1,
          rows: missingRole ? [] : [assignmentRow]
        };
      }

      if (sql.includes('INSERT INTO audit_logs')) {
        if (auditError) {
          throw auditError;
        }

        return { rowCount: 1, rows: [] };
      }

      throw new Error(`Unexpected transaction query: ${sql}`);
    },

    release() {
      released = true;
    }
  }));

  return {
    calls,
    isReleased: () => released
  };
}

async function runHandler(body) {
  const res = createMockRes();
  await createAssignmentHandler(makeRequest(body), res);
  return res;
}

async function withMocks(options, callback) {
  const db = setupDatabase(options);

  try {
    await callback(db);
  } finally {
    mock.restoreAll();
  }
}

// Authorization

test('returns 403 when caller is not a national admin', async () => {
  await withMocks({ isNational: false }, async (db) => {
    const res = await runHandler({});

    assert.equal(res.statusCode, 403);
    assert.equal(db.calls.length, 0);
  });
});

// Role-scope consistency

test('rejects facility_focal with national scope', async () => {
  await withMocks({}, async () => {
    const res = await runHandler({
      user_id: TARGET_USER_ID,
      role_code: 'facility_focal',
      scope_type: 'national'
    });

    assert.equal(res.statusCode, 400);
    assert.deepEqual(res.body, {
      error: 'Role requires a different scope'
    });
  });
});

test('rejects national_admin with facility scope', async () => {
  await withMocks({}, async () => {
    const res = await runHandler({
      user_id: TARGET_USER_ID,
      role_code: 'national_admin',
      scope_type: 'facility',
      facility_id: FACILITY_ID
    });

    assert.equal(res.statusCode, 400);
    assert.deepEqual(res.body, {
      error: 'Role requires a different scope'
    });
  });
});

test('rejects state_coordinator with lga scope', async () => {
  await withMocks({}, async () => {
    const res = await runHandler({
      user_id: TARGET_USER_ID,
      role_code: 'state_coordinator',
      scope_type: 'lga',
      lga_id: LGA_ID
    });

    assert.equal(res.statusCode, 400);
    assert.deepEqual(res.body, {
      error: 'Role requires a different scope'
    });
  });
});

test('rejects lga_supervisor with state scope', async () => {
  await withMocks({}, async () => {
    const res = await runHandler({
      user_id: TARGET_USER_ID,
      role_code: 'lga_supervisor',
      scope_type: 'state',
      state_id: STATE_ID
    });

    assert.equal(res.statusCode, 400);
    assert.deepEqual(res.body, {
      error: 'Role requires a different scope'
    });
  });
});

// Geographic ID matching

test('rejects state scope without state_id', async () => {
  await withMocks({}, async () => {
    const res = await runHandler({
      user_id: TARGET_USER_ID,
      role_code: 'state_coordinator',
      scope_type: 'state'
    });

    assert.equal(res.statusCode, 400);
    assert.deepEqual(res.body, {
      error:
        'Exactly one matching scope ID required, or none for national'
    });
  });
});

// Target user validation

test('returns 404 when target user is not found', async () => {
  await withMocks({ userExists: false }, async (db) => {
    const res = await runHandler({
      user_id: TARGET_USER_ID,
      role_code: 'national_admin',
      scope_type: 'national'
    });

    assert.equal(res.statusCode, 404);
    assert.deepEqual(res.body, { error: 'User not found' });
    assert.equal(db.calls.length, 0);
  });
});

test('returns 409 when target user is inactive', async () => {
  await withMocks({ isActive: false }, async (db) => {
    const res = await runHandler({
      user_id: TARGET_USER_ID,
      role_code: 'national_admin',
      scope_type: 'national'
    });

    assert.equal(res.statusCode, 409);
    assert.deepEqual(res.body, {
      error: 'User is not active and approved'
    });
    assert.equal(db.calls.length, 0);
  });
});

test('returns 409 when target user account_status is pending', async () => {
  await withMocks({ accountStatus: 'pending' }, async () => {
    const res = await runHandler({
      user_id: TARGET_USER_ID,
      role_code: 'national_admin',
      scope_type: 'national'
    });

    assert.equal(res.statusCode, 409);
    assert.deepEqual(res.body, {
      error: 'User is not active and approved'
    });
  });
});

test('returns 409 when target user account_status is rejected', async () => {
  await withMocks({ accountStatus: 'rejected' }, async () => {
    const res = await runHandler({
      user_id: TARGET_USER_ID,
      role_code: 'national_admin',
      scope_type: 'national'
    });

    assert.equal(res.statusCode, 409);
    assert.deepEqual(res.body, {
      error: 'User is not active and approved'
    });
  });
});

// Geographic validation

test('returns 400 when referenced state is invalid', async () => {
  await withMocks({ geographyValid: false }, async (db) => {
    const res = await runHandler({
      user_id: TARGET_USER_ID,
      role_code: 'state_coordinator',
      scope_type: 'state',
      state_id: STATE_ID
    });

    assert.equal(res.statusCode, 400);
    assert.deepEqual(res.body, {
      error: 'Invalid geographic assignment'
    });
    assert.equal(db.calls.length, 0);
  });
});

test('returns 400 when referenced LGA is invalid', async () => {
  await withMocks({ geographyValid: false }, async () => {
    const res = await runHandler({
      user_id: TARGET_USER_ID,
      role_code: 'lga_supervisor',
      scope_type: 'lga',
      lga_id: LGA_ID
    });

    assert.equal(res.statusCode, 400);
    assert.deepEqual(res.body, {
      error: 'Invalid geographic assignment'
    });
  });
});

test('returns 400 when referenced facility is invalid', async () => {
  await withMocks({ geographyValid: false }, async () => {
    const res = await runHandler({
      user_id: TARGET_USER_ID,
      role_code: 'facility_focal',
      scope_type: 'facility',
      facility_id: FACILITY_ID
    });

    assert.equal(res.statusCode, 400);
    assert.deepEqual(res.body, {
      error: 'Invalid geographic assignment'
    });
  });
});

// Duplicate assignment handling

test('returns 409 when uq_user_role_scope is violated', async () => {
  const error = new Error('Duplicate assignment');
  error.code = '23505';
  error.constraint = 'uq_user_role_scope';

  await withMocks({ insertError: error }, async (db) => {
    const res = await runHandler({
      user_id: TARGET_USER_ID,
      role_code: 'national_admin',
      scope_type: 'national'
    });

    assert.equal(res.statusCode, 409);
    assert.deepEqual(res.body, {
      error: 'Role assignment already exists'
    });

    assert.equal(db.calls.at(-1).sql, 'ROLLBACK');
    assert.equal(db.isReleased(), true);
  });
});

test('rethrows unexpected unique constraint violation', async () => {
  const error = new Error('Unexpected unique constraint');
  error.code = '23505';
  error.constraint = 'users_email_lower_unique';

  await withMocks({ insertError: error }, async (db) => {
    await assert.rejects(
      runHandler({
        user_id: TARGET_USER_ID,
        role_code: 'national_admin',
        scope_type: 'national'
      }),
      (err) => err === error
    );

    assert.equal(db.calls.at(-1).sql, 'ROLLBACK');
    assert.equal(db.isReleased(), true);
  });
});

test('rethrows unexpected database error', async () => {
  const error = new Error('Connection terminated unexpectedly');
  error.code = 'ECONNRESET';

  await withMocks({ insertError: error }, async (db) => {
    await assert.rejects(
      runHandler({
        user_id: TARGET_USER_ID,
        role_code: 'national_admin',
        scope_type: 'national'
      }),
      (err) => err === error
    );

    assert.equal(db.calls.at(-1).sql, 'ROLLBACK');
    assert.equal(db.isReleased(), true);
  });
});

// Successful creation

test('creates national assignment and audit log', async () => {
  const row = makeAssignmentRow('national');

  await withMocks({ assignmentRow: row }, async (db) => {
    const res = await runHandler({
      user_id: TARGET_USER_ID,
      role_code: 'national_admin',
      scope_type: 'national'
    });

    assert.equal(res.statusCode, 201);
    assert.deepEqual(res.body, row);

    assert.equal(db.calls[0].sql, 'BEGIN');
    assert.match(
      db.calls[1].sql,
      /INSERT INTO user_role_assignments/
    );
    assert.match(db.calls[2].sql, /INSERT INTO audit_logs/);
    assert.equal(db.calls[3].sql, 'COMMIT');

    assert.equal(db.calls[2].params[0], ADMIN_USER_ID);
    assert.equal(db.calls[2].params[1], ASSIGNMENT_ID);
    assert.equal(db.isReleased(), true);
  });
});

test('creates valid facility assignment and audit log', async () => {
  const row = makeAssignmentRow('facility', FACILITY_ID);

  await withMocks({ assignmentRow: row }, async (db) => {
    const res = await runHandler({
      user_id: TARGET_USER_ID,
      role_code: 'facility_focal',
      scope_type: 'facility',
      facility_id: FACILITY_ID
    });

    assert.equal(res.statusCode, 201);
    assert.deepEqual(res.body, row);

    assert.match(db.calls[2].sql, /INSERT INTO audit_logs/);
    assert.equal(db.calls[3].sql, 'COMMIT');

    const metadata = JSON.parse(db.calls[2].params[2]);
    assert.equal(metadata.facilityId, FACILITY_ID);
    assert.equal(db.isReleased(), true);
  });
});

test('creates me_officer assignment at active state scope', async () => {
  const row = makeAssignmentRow('state', STATE_ID);

  await withMocks({ assignmentRow: row }, async (db) => {
    const res = await runHandler({
      user_id: TARGET_USER_ID,
      role_code: 'me_officer',
      scope_type: 'state',
      state_id: STATE_ID
    });

    assert.equal(res.statusCode, 201);
    assert.deepEqual(res.body, row);

    assert.match(db.calls[2].sql, /INSERT INTO audit_logs/);
    assert.equal(db.calls[3].sql, 'COMMIT');
    assert.equal(db.isReleased(), true);
  });
});

// Audit failure handling

test('rolls back assignment when audit logging fails', async () => {
  const row = makeAssignmentRow('national');
  const auditError = new Error('Audit log insertion failed');

  await withMocks(
    { assignmentRow: row, auditError },
    async (db) => {
      await assert.rejects(
        runHandler({
          user_id: TARGET_USER_ID,
          role_code: 'national_admin',
          scope_type: 'national'
        }),
        (err) => err === auditError
      );

      assert.equal(db.calls[0].sql, 'BEGIN');
      assert.match(
        db.calls[1].sql,
        /INSERT INTO user_role_assignments/
      );
      assert.match(db.calls[2].sql, /INSERT INTO audit_logs/);
      assert.equal(db.calls[3].sql, 'ROLLBACK');
      assert.equal(db.isReleased(), true);
    }
  );
});

// Missing role handling

test('returns 400 and rolls back when role does not exist', async () => {
  await withMocks({ missingRole: true }, async (db) => {
    const res = await runHandler({
      user_id: TARGET_USER_ID,
      role_code: 'national_admin',
      scope_type: 'national'
    });

    assert.equal(res.statusCode, 400);
    assert.equal(db.calls.at(-1).sql, 'ROLLBACK');
    assert.equal(db.isReleased(), true);
  });
});
