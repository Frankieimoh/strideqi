import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { facilityWithUnit, withUnit } from './helpers/orgUnits.js';

process.env.DATABASE_URL ||= 'postgres://dummy:dummy@localhost:5432/dummy';
process.env.JWT_SECRET ||= 'test-secret-that-is-at-least-32-characters-long';

const { pool } = await import('../src/config/db.js');
const { default: app } = await import('../src/app.js');

const ids = {
  user: '22222222-2222-4222-8222-222222222222',
  other: '66666666-6666-4666-8666-666666666666',
  facility: '33333333-3333-4333-8333-333333333333',
  otherFacility: '77777777-7777-4777-8777-777777777777',
  plan: '11111111-1111-4111-8111-111111111111',
  action: '88888888-8888-4888-8888-888888888888',
  lga: '44444444-4444-4444-8444-444444444444',
  state: '55555555-5555-4555-8555-555555555555'
};

const scenarios = [
  {
    name: 'assigned Team Member can submit progress',
    role: 'facility_team_member',
    assignedTo: ids.user,
    expected: 201
  },
  {
    name: 'unassigned Team Member cannot submit progress',
    role: 'facility_team_member',
    assignedTo: ids.other,
    expected: 403
  },
  {
    name: 'Team Member cannot submit across facilities',
    role: 'facility_team_member',
    assignedTo: ids.user,
    roleFacility: ids.otherFacility,
    expected: 403
  },
  {
    name: 'a status sent with a Team Member report is ignored, never applied',
    role: 'facility_team_member',
    assignedTo: ids.user,
    status: 'completed',
    expected: 201
  },
  {
    name: 'Facility Focal can submit progress',
    role: 'facility_focal',
    assignedTo: ids.other,
    expected: 201
  },
  {
    name: 'a status sent with a Focal report is ignored; 50% leaves an in-progress activity as it is',
    role: 'facility_focal',
    assignedTo: ids.other,
    status: 'completed',
    expected: 201
  },
  {
    name: 'Facility Focal can submit progress on an approved plan',
    role: 'facility_focal',
    assignedTo: ids.other,
    planStatus: 'approved',
    expected: 201
  },
  {
    name: 'Facility Focal cannot submit progress while the plan is under review',
    role: 'facility_focal',
    assignedTo: ids.other,
    planStatus: 'under_review',
    expected: 409
  },
  {
    name: 'Facility Focal cannot submit progress on a draft plan',
    role: 'facility_focal',
    assignedTo: ids.other,
    planStatus: 'draft',
    expected: 409
  },
  {
    name: 'Facility Focal cannot submit progress on a returned plan',
    role: 'facility_focal',
    assignedTo: ids.other,
    planStatus: 'revision_required',
    expected: 409
  },
  {
    name: 'Team Member cannot submit progress on a rejected plan',
    role: 'facility_team_member',
    assignedTo: ids.user,
    planStatus: 'rejected',
    expected: 409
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
      subject: ids.user,
      algorithm: 'HS256',
      expiresIn: '5m'
    });

    const role = {
      code: scenario.role,
      scope_type: 'facility',
      facility_id: scenario.roleFacility ?? ids.facility,
      lga_id: null,
      state_id: null
    };

    mock.method(pool, 'query', async sql => {
      if (sql.includes('FROM users WHERE id=$1')) {
        return {
          rowCount: 1,
          rows: [{
            id: ids.user,
            full_name: 'CQI Test User',
            email: 'cqi@example.org',
            is_active: true,
            account_status: 'approved'
          }]
        };
      }

      if (sql.includes('FROM user_role_assignments')) {
        return { rowCount: 1, rows: [withUnit(role)] };
      }

      if (sql.includes('FROM facilities f JOIN lgas l')) {
        return {
          rowCount: 1,
          rows: [facilityWithUnit({
            id: ids.facility,
            lga_id: ids.lga,
            state_id: ids.state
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
              assigned_to: scenario.assignedTo,
              status: 'in_progress'
            }]
          };
        }

        if (sql.includes('FROM cqi_plans')) {
          return {
            rowCount: 1,
            rows: [{
              id: ids.plan,
              facility_id: ids.facility,
              approval_status: scenario.planStatus ?? 'approved'
            }]
          };
        }

        // Progress already accepted, and a waiting report from this person: none.
        if (sql.includes("validation_status IN ('validated', 'self_reported')")) {
          return { rowCount: 0, rows: [] };
        }
        if (sql.includes("validation_status = 'pending'") && sql.includes('SELECT 1 FROM action_updates')) {
          return { rowCount: 0, rows: [] };
        }

        // Notifications to the Focal Person when a team member reports.
        if (sql.includes("r.code = 'facility_focal'")) {
          return { rowCount: 0, rows: [] };
        }
        if (sql.includes('INSERT INTO notifications')) {
          return { rowCount: 1, rows: [] };
        }

        if (sql.includes('INSERT INTO action_updates')) {
          return {
            rowCount: 1,
            rows: [{
              id: ids.other,
              action_plan_id: ids.action,
              updated_by: ids.user,
              progress_percent: 50
            }]
          };
        }

        if (sql.includes('UPDATE action_plans')) {
          return {
            rowCount: 1,
            rows: [{
              id: ids.action,
              status: scenario.status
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
          `${base}/api/cqi/actions/${ids.action}/updates`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json'
            },
            body: JSON.stringify({
              progress_percent: 50,
              notes: 'Activity progress recorded',
              ...(scenario.status ? { status: scenario.status } : {})
            })
          }
        );

        assert.equal(response.status, scenario.expected);

        const statements = queries.map(({ sql }) => sql);

        assert.ok(
          statements.some(sql =>
            sql.includes('FROM action_plans a') &&
            sql.includes('FOR UPDATE OF a')
          ),
          'Progress submission must lock its activity row'
        );

        const committed = statements.includes('COMMIT');
        const inserted = statements.some(sql =>
          sql.includes('INSERT INTO action_updates')
        );
        const changedStatus = statements.some(sql =>
          sql.includes('UPDATE action_plans')
        );

        assert.equal(committed, scenario.expected === 201);
        assert.equal(inserted, scenario.expected === 201);
        // A report never sets a status it was sent; 50% on an in-progress activity changes nothing.
        assert.equal(changedStatus, false);

        const progressInsert = queries.find(({ sql }) =>
          sql.includes('INSERT INTO action_updates')
        );

        if (scenario.expected === 201) {
          assert.ok(progressInsert);
          assert.match(progressInsert.sql, /validation_status/);
          assert.match(progressInsert.sql, /VALUES\s*\(\$1,\s*\$2,\s*\$3,\s*\$4,\s*\$5\)/);

          const expectedValidationStatus =
            scenario.role === 'facility_team_member'
              ? 'pending'
              : 'self_reported';

          assert.deepEqual(progressInsert.params, [
            ids.action,
            ids.user,
            50,
            'Activity progress recorded',
            expectedValidationStatus
          ]);
        } else {
          assert.equal(progressInsert, undefined);
        }
      });

      assert.equal(released, true);
    } finally {
      mock.restoreAll();
    }
  });
}