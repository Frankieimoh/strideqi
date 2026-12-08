
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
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

test('facility focal can edit a returned CQI plan', async () => {
  const token = jwt.sign(
    {},
    process.env.JWT_SECRET,
    {
      subject: USER_ID,
      algorithm: 'HS256',
      expiresIn: '5m'
    }
  );

  mock.method(pool, 'query', async sql => {
    if (sql.includes('FROM users WHERE id=$1')) {
      return {
        rowCount: 1,
        rows: [{
          id: USER_ID,
          full_name: 'Facility Focal Person',
          email: 'focal@example.org',
          is_active: true,
          account_status: 'approved'
        }]
      };
    }

    if (sql.includes('FROM cqi_plans')) {
      return {
        rowCount: 1,
        rows: [{
          id: PLAN_ID,
          facility_id: FACILITY_ID,
          approval_status: 'revision_required',
          title: 'Improve Viral Load Coverage',
          description: 'Original description'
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
          facility_id: FACILITY_ID,
          lga_id: null,
          state_id: null
        })]
      };
    }

    if (sql.includes('UPDATE cqi_plans')) {
      return {
        rowCount: 1,
        rows: [{
          id: PLAN_ID,
          title: 'Improve Viral Load Coverage',
          description: 'Updated after reviewer feedback',
          approval_status: 'revision_required'
        }]
      };
    }

    throw new Error(`Unexpected query: ${sql}`);
  });

  try {
    await withServer(async base => {
      const response = await fetch(
        `${base}/api/cqi/plans/${PLAN_ID}`,
        {
          method: 'PUT',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            title: 'Improve Viral Load Coverage',
            description: 'Updated after reviewer feedback'
          })
        }
      );

      assert.equal(response.status, 200);
    });
  } finally {
    mock.restoreAll();
  }
});

// CQI EDITING AUTHORIZATION REGRESSION TESTS

for (const scenario of [
  {
    name: 'LGA supervisor cannot edit returned CQI plan',
    role: 'lga_supervisor',
    scope: 'lga',
    status: 'revision_required',
    expected: 403
  },
  {
    name: 'State coordinator cannot edit draft CQI plan',
    role: 'state_coordinator',
    scope: 'state',
    status: 'draft',
    expected: 403
  },
  {
    name: 'Facility focal cannot edit submitted CQI plan',
    role: 'facility_focal',
    scope: 'facility',
    status: 'submitted',
    expected: 409
  },
  {
    name: 'Facility focal cannot edit approved CQI plan',
    role: 'facility_focal',
    scope: 'facility',
    status: 'approved',
    expected: 409
  }
]) {
  test(scenario.name, async () => {
    const token = jwt.sign(
      {},
      process.env.JWT_SECRET,
      {
        subject: USER_ID,
        algorithm: 'HS256',
        expiresIn: '5m'
      }
    );

    mock.method(pool, 'query', async sql => {
      if (sql.includes('FROM users WHERE id=$1')) {
        return {
          rowCount: 1,
          rows: [{
            id: USER_ID,
            full_name: 'Test CQI User',
            email: 'test@example.org',
            is_active: true,
            account_status: 'approved'
          }]
        };
      }

      if (sql.includes('FROM cqi_plans')) {
        return {
          rowCount: 1,
          rows: [{
            id: PLAN_ID,
            facility_id: FACILITY_ID,
            approval_status: scenario.status,
            title: 'Improve Viral Load Coverage',
            description: 'Original description'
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
            code: scenario.role,
            scope_type: scenario.scope,
            facility_id:
              scenario.scope === 'facility' ? FACILITY_ID : null,
            lga_id:
              scenario.scope === 'lga' ? LGA_ID : null,
            state_id:
              scenario.scope === 'state' ? STATE_ID : null
          })]
        };
      }

      if (sql.includes('UPDATE cqi_plans')) {
        throw new Error(
          'Unauthorized CQI plan update was attempted'
        );
      }

      throw new Error(`Unexpected query: ${sql}`);
    });

    try {
      await withServer(async base => {
        const response = await fetch(
          `${base}/api/cqi/plans/${PLAN_ID}`,
          {
            method: 'PUT',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json'
            },
            body: JSON.stringify({
              title: 'Improve Viral Load Coverage',
              description: 'Unauthorized change'
            })
          }
        );

        assert.equal(response.status, scenario.expected);
      });
    } finally {
      mock.restoreAll();
    }
  });
}
