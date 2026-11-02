import test, { mock } from 'node:test';
import assert from 'node:assert/strict';

process.env.DATABASE_URL =
  process.env.DATABASE_URL ||
  'postgres://dummy:dummy@localhost:5432/dummy';

const { pool } = await import('../src/config/db.js');
const { createAssignmentWithAudit } =
  await import('../src/modules/assignments/service.js');

const actorId = '11111111-1111-4111-8111-111111111111';
const userId = '22222222-2222-4222-8222-222222222222';
const assignmentId = '66666666-6666-4666-8666-666666666666';

const assignmentData = {
  user_id: userId,
  role_code: 'national_admin',
  scope_type: 'national'
};

function setupClient({ failAt = null, noRole = false } = {}) {
  const calls = [];
  let released = false;

  const client = {
    async query(sql, params) {
      calls.push({ sql, params });

      if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
        return { rows: [] };
      }

      if (sql.includes('INSERT INTO user_role_assignments')) {
        if (failAt === 'assignment') {
          throw new Error('Assignment insert failed');
        }

        return {
          rows: noRole
            ? []
            : [{ id: assignmentId, user_id: userId }]
        };
      }

      if (sql.includes('INSERT INTO audit_logs')) {
        if (failAt === 'audit') {
          throw new Error('Audit insert failed');
        }

        return { rows: [] };
      }

      throw new Error(`Unexpected SQL: ${sql}`);
    },

    release() {
      released = true;
    }
  };

  mock.method(pool, 'connect', async () => client);

  return {
    calls,
    isReleased: () => released
  };
}

test('commits assignment and audit together', async () => {
  const db = setupClient();

  try {
    const result = await createAssignmentWithAudit(
      assignmentData,
      actorId
    );

    assert.equal(result.id, assignmentId);

    const sql = db.calls.map((call) => call.sql);

    assert.equal(sql[0], 'BEGIN');
    assert.match(sql[1], /INSERT INTO user_role_assignments/);
    assert.match(sql[2], /INSERT INTO audit_logs/);
    assert.equal(sql[3], 'COMMIT');

    const audit = db.calls[2];

    assert.equal(audit.params[0], actorId);
    assert.equal(audit.params[1], assignmentId);

    const metadata = JSON.parse(audit.params[2]);

    assert.equal(metadata.userId, userId);
    assert.equal(metadata.roleCode, 'national_admin');
    assert.equal(metadata.scopeType, 'national');
    assert.equal(metadata.assignmentId, assignmentId);

    assert.equal(db.isReleased(), true);
  } finally {
    mock.restoreAll();
  }
});

test('rolls back when audit insertion fails', async () => {
  const db = setupClient({ failAt: 'audit' });

  try {
    await assert.rejects(
      createAssignmentWithAudit(assignmentData, actorId),
      /Audit insert failed/
    );

    const sql = db.calls.map((call) => call.sql);

    assert.equal(sql[0], 'BEGIN');
    assert.match(sql[1], /INSERT INTO user_role_assignments/);
    assert.match(sql[2], /INSERT INTO audit_logs/);
    assert.equal(sql[3], 'ROLLBACK');
    assert.equal(sql.includes('COMMIT'), false);
    assert.equal(db.isReleased(), true);
  } finally {
    mock.restoreAll();
  }
});

test('rolls back when assignment insertion fails', async () => {
  const db = setupClient({ failAt: 'assignment' });

  try {
    await assert.rejects(
      createAssignmentWithAudit(assignmentData, actorId),
      /Assignment insert failed/
    );

    const sql = db.calls.map((call) => call.sql);

    assert.equal(sql[0], 'BEGIN');
    assert.match(sql[1], /INSERT INTO user_role_assignments/);
    assert.equal(sql[2], 'ROLLBACK');
    assert.equal(sql.includes('COMMIT'), false);
    assert.equal(db.isReleased(), true);
  } finally {
    mock.restoreAll();
  }
});

test('rolls back and returns null when role is missing', async () => {
  const db = setupClient({ noRole: true });

  try {
    const result = await createAssignmentWithAudit(
      assignmentData,
      actorId
    );

    assert.equal(result, null);

    const sql = db.calls.map((call) => call.sql);

    assert.equal(sql[0], 'BEGIN');
    assert.match(sql[1], /INSERT INTO user_role_assignments/);
    assert.equal(sql[2], 'ROLLBACK');
    assert.equal(sql.some((s) => s.includes('audit_logs')), false);
    assert.equal(db.isReleased(), true);
  } finally {
    mock.restoreAll();
  }
});
