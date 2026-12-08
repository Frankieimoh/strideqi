import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { facilityWithUnit, withUnit } from './helpers/orgUnits.js';

process.env.DATABASE_URL ||= 'postgres://dummy:dummy@localhost:5432/dummy';
process.env.JWT_SECRET ||= 'test-secret-that-is-at-least-32-characters-long';

const { pool } = await import('../src/config/db.js');
const { default: app } = await import('../src/app.js');

const USER_ID = '22222222-2222-4222-8222-222222222222';
const FACILITY_ID = '33333333-3333-4333-8333-333333333333';
const LGA_ID = '44444444-4444-4444-8444-444444444444';
const STATE_ID = '55555555-5555-4555-8555-555555555555';

const scenarios = [
  {
    name: 'Facility Focal Person can create a plan for their facility',
    role: { code: 'facility_focal', scope_type: 'facility', facility_id: FACILITY_ID },
    expected: 201
  },
  {
    name: 'LGA Supervisor cannot create a plan',
    role: { code: 'lga_supervisor', scope_type: 'lga', lga_id: LGA_ID },
    expected: 403
  },
  {
    name: 'State CQI Coordinator cannot create a plan',
    role: { code: 'state_coordinator', scope_type: 'state', state_id: STATE_ID },
    expected: 403
  },
  {
    name: 'Super Administrator cannot create a plan',
    role: { code: 'super_admin', scope_type: 'national' },
    expected: 403
  },
  {
    name: 'Team Member cannot create a plan',
    role: { code: 'facility_team_member', scope_type: 'facility', facility_id: FACILITY_ID },
    expected: 403
  }
];

for (const scenario of scenarios) {
  test(scenario.name, async () => {
    const inserts = [];

    const handler = async (sql, params) => {
      if (['BEGIN', 'COMMIT', 'ROLLBACK'].includes(sql)) return { rowCount: 0, rows: [] };

      if (sql.includes('FROM users WHERE id=$1')) {
        return {
          rowCount: 1,
          rows: [{
            id: USER_ID,
            full_name: 'CQI Test User',
            email: 'cqi@example.org',
            is_active: true,
            account_status: 'approved'
          }]
        };
      }

      if (sql.includes('FROM facilities f JOIN lgas l')) {
        return { rowCount: 1, rows: [facilityWithUnit({ id: FACILITY_ID, lga_id: LGA_ID, state_id: STATE_ID })] };
      }

      if (sql.includes('FROM user_role_assignments')) {
        return {
          rowCount: 1,
          rows: [withUnit({ state_id: null, lga_id: null, facility_id: null, ...scenario.role })]
        };
      }

      if (sql.includes('INSERT INTO cqi_plans')) {
        inserts.push(params);
        return { rowCount: 1, rows: [{ id: 'new-plan', title: params[3] }] };
      }

      throw new Error(`Unexpected query: ${sql}`);
    };

    mock.method(pool, 'query', handler);
    // Plan creation runs in a transaction on its own connection.
    mock.method(pool, 'connect', async () => ({ query: handler, release() {} }));

    const token = jwt.sign({}, process.env.JWT_SECRET, {
      subject: USER_ID,
      algorithm: 'HS256',
      expiresIn: '5m'
    });

    const server = app.listen(0);
    await new Promise(resolve => server.once('listening', resolve));

    try {
      const { port } = server.address();
      const response = await fetch(`http://127.0.0.1:${port}/api/cqi/plans`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ facility_id: FACILITY_ID, title: 'Improve viral load testing' })
      });

      assert.equal(response.status, scenario.expected);
      assert.equal(inserts.length, scenario.expected === 201 ? 1 : 0);
    } finally {
      await new Promise(resolve => server.close(resolve));
      mock.restoreAll();
    }
  });
}
