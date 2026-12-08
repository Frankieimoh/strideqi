import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { withUnit } from './helpers/orgUnits.js';

process.env.DATABASE_URL ||= 'postgres://dummy:dummy@localhost:5432/dummy';
process.env.JWT_SECRET ||= 'test-secret-that-is-at-least-32-characters-long';

const { pool } = await import('../src/config/db.js');
const { default: app } = await import('../src/app.js');

const ids = {
  reviewer: '22222222-2222-4222-8222-222222222222',
  submitter: '66666666-6666-4666-8666-666666666666',
  facility: '33333333-3333-4333-8333-333333333333',
  otherFacility: '77777777-7777-4777-8777-777777777777',
  plan: '11111111-1111-4111-8111-111111111111',
  action: '88888888-8888-4888-8888-888888888888',
  update: '99999999-9999-4999-8999-999999999999'
};

const scenarios = [
  {
    name: 'Facility Focal validates pending Team Member progress',
    role: 'facility_focal',
    decision: 'validated',
    expected: 200
  },
  {
    name: 'Facility Focal returns progress with feedback',
    role: 'facility_focal',
    decision: 'returned',
    notes: 'Please attach supporting evidence.',
    expected: 200
  },
  {
    name: 'Team Member cannot review progress',
    role: 'facility_team_member',
    decision: 'validated',
    expected: 403
  },
  {
    name: 'Facility Focal cannot review another facility',
    role: 'facility_focal',
    roleFacility: ids.otherFacility,
    decision: 'validated',
    expected: 403
  },
  {
    name: 'Facility Focal cannot review own progress',
    role: 'facility_focal',
    submitter: ids.reviewer,
    decision: 'validated',
    expected: 403
  },
  {
    name: 'Already validated progress cannot be reviewed again',
    role: 'facility_focal',
    currentStatus: 'validated',
    decision: 'returned',
    notes: 'Second review attempt',
    expected: 409
  },
  {
    name: 'Returned progress cannot be reviewed again',
    role: 'facility_focal',
    currentStatus: 'returned',
    decision: 'validated',
    expected: 409
  },
  {
    name: 'Returned progress requires feedback',
    role: 'facility_focal',
    decision: 'returned',
    expected: 400
  },
  {
    name: 'Invalid review decision is rejected',
    role: 'facility_focal',
    decision: 'pending',
    expected: 400
  }
];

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

for (const scenario of scenarios) {
  test(scenario.name, async () => {
    const queries = [];
    let released = false;

    const token = jwt.sign({}, process.env.JWT_SECRET, {
      subject: ids.reviewer,
      algorithm: 'HS256',
      expiresIn: '5m'
    });

    mock.method(pool, 'query', async sql => {
      if (sql.includes('FROM users WHERE id=$1')) {
        return {
          rowCount: 1,
          rows: [{
            id: ids.reviewer,
            full_name: 'CQI Facility Focal',
            email: 'focal@example.org',
            is_active: true,
            account_status: 'approved'
          }]
        };
      }

      if (sql.includes('FROM user_role_assignments')) {
        return {
          rowCount: 1,
          rows: [withUnit({
            code: scenario.role,
            scope_type: 'facility',
            facility_id: scenario.roleFacility ?? ids.facility,
            lga_id: null,
            state_id: null
          })]
        };
      }

      throw new Error(`Unexpected pool query: ${sql}`);
    });

    mock.method(pool, 'connect', async () => ({
      async query(sql, params) {
        queries.push({ sql, params });

        if (['BEGIN', 'COMMIT', 'ROLLBACK'].includes(sql)) {
          return { rowCount: 0, rows: [] };
        }

        if (sql.includes('FROM action_plans a')) {
          return {
            rowCount: 1,
            rows: [{
              id: ids.action,
              plan_id: ids.plan,
              facility_id: ids.facility,
              approval_status: 'approved'
            }]
          };
        }

        if (sql.includes('FROM action_updates') && sql.includes('FOR UPDATE')) {
          return {
            rowCount: 1,
            rows: [{
              id: ids.update,
              action_plan_id: ids.action,
              updated_by: scenario.submitter ?? ids.submitter,
              validation_status: scenario.currentStatus ?? 'pending'
            }]
          };
        }

        // Notification to the person who reported the progress.
        if (sql.includes('SELECT reference_no FROM cqi_plans')) {
          return { rowCount: 1, rows: [{ reference_no: 'CQI-AK-2026-00001' }] };
        }
        if (sql.includes('INSERT INTO notifications')) {
          return { rowCount: 1, rows: [] };
        }

        if (sql.includes('UPDATE action_updates')) {
          return {
            rowCount: 1,
            rows: [{
              id: ids.update,
              action_plan_id: ids.action,
              validation_status: params[0],
              reviewed_by: params[1],
              review_notes: params[2]
            }]
          };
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
          `${base}/api/cqi/actions/${ids.action}/updates/${ids.update}/review`,
          {
            method: 'PATCH',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json'
            },
            body: JSON.stringify({
              validation_status: scenario.decision,
              ...(scenario.notes ? { review_notes: scenario.notes } : {})
            })
          }
        );

        assert.equal(response.status, scenario.expected);

        const statements = queries.map(({ sql }) => sql);
        const committed = statements.includes('COMMIT');
        const reviewed = statements.some(sql =>
          sql.includes('UPDATE action_updates')
        );

        assert.equal(committed, scenario.expected === 200);
        assert.equal(reviewed, scenario.expected === 200);

        if (scenario.expected === 200) {
          assert.ok(statements.some(sql =>
            sql.includes('FROM action_updates') &&
            sql.includes('FOR UPDATE')
          ));

          const reviewQuery = queries.find(({ sql }) =>
            sql.includes('UPDATE action_updates')
          );

          assert.deepEqual(reviewQuery.params, [
            scenario.decision,
            ids.reviewer,
            scenario.notes ?? null,
            ids.update,
            ids.action
          ]);

          const body = await response.json();
          assert.equal(body.update.validation_status, scenario.decision);
        }
      });

      assert.equal(released, ![400].includes(scenario.expected));
    } finally {
      mock.restoreAll();
    }
  });
}
