import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { facilityWithUnit, withUnit } from './helpers/orgUnits.js';

process.env.DATABASE_URL ||= 'postgres://dummy:dummy@localhost:5432/dummy';
process.env.JWT_SECRET ||= 'test-secret-that-is-at-least-32-characters-long';

const { pool } = await import('../src/config/db.js');
const { default: app } = await import('../src/app.js');

const PLAN_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = '22222222-2222-4222-8222-222222222222';
const FACILITY_ID = '33333333-3333-4333-8333-333333333333';
const LGA_ID = '44444444-4444-4444-8444-444444444444';
const STATE_ID = '55555555-5555-4555-8555-555555555555';

async function withServer(callback) {
  const server = app.listen(0);
  await new Promise(resolve => server.once('listening', resolve));

  try {
    const { port } = server.address();
    await callback(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise((resolve, reject) =>
      server.close(error => error ? reject(error) : resolve())
    );
  }
}

test('approval endpoint rejects unauthenticated requests', async () => {
  await withServer(async base => {
    const response = await fetch(
      `${base}/api/cqi/plans/${PLAN_ID}/approval`
    );

    assert.equal(response.status, 401);
  });
});

test('approval decision rejects invalid plan ID before database access', async () => {
  await withServer(async base => {
    const response = await fetch(
      `${base}/api/cqi/plans/not-a-uuid/decision`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'approve' })
      }
    );

    assert.equal(response.status, 401);
  });
});

test('authenticated user receives 400 for invalid approval plan ID', async () => {
  const jwt = (await import('jsonwebtoken')).default;

  const token = jwt.sign(
    {},
    process.env.JWT_SECRET,
    { subject: USER_ID, algorithm: 'HS256', expiresIn: '5m' }
  );

  mock.method(pool, 'query', async sql => {
    if (sql.includes('FROM users WHERE id=$1')) {
      return {
        rowCount: 1,
        rows: [{
          id: USER_ID,
          full_name: 'Test User',
          email: 'test@example.org',
          is_active: true,
          account_status: 'approved'
        }]
      };
    }

    throw new Error(`Unexpected query: ${sql}`);
  });

  try {
    await withServer(async base => {
      const response = await fetch(
        `${base}/api/cqi/plans/not-a-uuid/approval`,
        {
          headers: { Authorization: `Bearer ${token}` }
        }
      );

      assert.equal(response.status, 400);
    });
  } finally {
    mock.restoreAll();
  }
});

test('authenticated user cannot submit an invalid plan ID', async () => {
  const jwt = (await import('jsonwebtoken')).default;

  const token = jwt.sign(
    {},
    process.env.JWT_SECRET,
    { subject: USER_ID, algorithm: 'HS256', expiresIn: '5m' }
  );

  mock.method(pool, 'query', async sql => {
    if (sql.includes('FROM users WHERE id=$1')) {
      return {
        rowCount: 1,
        rows: [{
          id: USER_ID,
          full_name: 'Test User',
          email: 'test@example.org',
          is_active: true,
          account_status: 'approved'
        }]
      };
    }

    throw new Error(`Unexpected query: ${sql}`);
  });

  try {
    await withServer(async base => {
      const response = await fetch(
        `${base}/api/cqi/plans/not-a-uuid/submit`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({})
        }
      );

      assert.equal(response.status, 400);
    });
  } finally {
    mock.restoreAll();
  }
});

test('facility user cannot approve an LGA review step', async () => {
  const jwt = (await import('jsonwebtoken')).default;

  const token = jwt.sign(
    {},
    process.env.JWT_SECRET,
    { subject: USER_ID, algorithm: 'HS256', expiresIn: '5m' }
  );

  const queries = [];
  let released = false;

  mock.method(pool, 'query', async (sql) => {
    if (sql.includes('FROM users WHERE id=$1')) {
      return {
        rowCount: 1,
        rows: [{
          id: USER_ID,
          full_name: 'Facility User',
          email: 'facility@example.org',
          is_active: true,
          account_status: 'approved'
        }]
      };
    }

    if (sql.includes('FROM facilities f JOIN lgas l')) {
      return {
        rowCount: 1,
        rows: [facilityWithUnit({
          id: FACILITY_ID,
          lga_id: LGA_ID,
          state_id: STATE_ID
        })]
      };
    }

    if (sql.includes('FROM user_role_assignments')) {
      return {
        rowCount: 1,
        rows: [withUnit({
          code: 'facility_focal',
          scope_type: 'facility',
          state_id: null,
          lga_id: null,
          facility_id: FACILITY_ID
        })]
      };
    }

    throw new Error(`Unexpected pool query: ${sql}`);
  });

  mock.method(pool, 'connect', async () => ({
    async query(sql) {
      queries.push(sql);

      if (sql === 'BEGIN' || sql === 'ROLLBACK') {
        return { rowCount: 0, rows: [] };
      }

      if (sql.includes('FROM cqi_plans p')) {
        return {
          rowCount: 1,
          rows: [{
            id: PLAN_ID,
            facility_id: FACILITY_ID,
            lga_id: LGA_ID,
            state_id: STATE_ID,
            approval_status: 'submitted'
          }]
        };
      }

      if (sql.includes('FROM plan_approval_instances i')) {
        return {
          rowCount: 1,
          rows: [{
            id: '66666666-6666-4666-8666-666666666666',
            status: 'pending',
            current_step: 1,
            workflow_snapshot: {
              steps: [
                { step_order: 1, role_code: 'lga_supervisor' },
                { step_order: 2, role_code: 'state_coordinator' },
                { step_order: 3, role_code: 'gon_administrator' }
              ]
            }
          }]
        };
      }

      // Reviewers of the step (approvals/chains.js): the LGA's supervisor, not this user.
      if (sql.includes('JOIN org_unit_levels lv ON lv.id = au.level_id')) {
        return { rowCount: 1, rows: [{ user_id: '77777777-7777-4777-8777-777777777777' }] };
      }

      throw new Error(`Unexpected transaction query: ${sql}`);
    },

    release() {
      released = true;
    }
  }));

  try {
    await withServer(async base => {
      const response = await fetch(
        `${base}/api/cqi/plans/${PLAN_ID}/decision`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ action: 'approve' })
        }
      );

      assert.equal(response.status, 403);
    });

    assert.equal(
      queries.some(sql => sql.includes('INSERT INTO plan_approval_actions')),
      false
    );

    assert.equal(queries.at(-1), 'ROLLBACK');
    assert.equal(released, true);
  } finally {
    mock.restoreAll();
  }
});
