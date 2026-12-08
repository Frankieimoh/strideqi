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
  facility: '33333333-3333-4333-8333-333333333333',
  plan: '11111111-1111-4111-8111-111111111111',
  action: '88888888-8888-4888-8888-888888888888',
  lga: '44444444-4444-4444-8444-444444444444',
  state: '55555555-5555-4555-8555-555555555555'
};

test('action list separates reported, validated and pending progress', async () => {
  const token = jwt.sign({}, process.env.JWT_SECRET, {
    subject: ids.user,
    algorithm: 'HS256',
    expiresIn: '5m'
  });

  let actionQuery = '';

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

    if (sql.includes('FROM cqi_plans')) {
      return {
        rowCount: 1,
        rows: [{
          id: ids.plan,
          facility_id: ids.facility,
          approval_status: 'draft'
        }]
      };
    }

    if (sql.includes('FROM user_role_assignments')) {
      return {
        rowCount: 1,
        rows: [withUnit({
          code: 'facility_team_member',
          scope_type: 'facility',
          facility_id: ids.facility,
          lga_id: null,
          state_id: null
        })]
      };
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

    if (sql.includes('FROM action_plans a')) {
      actionQuery = sql;

      return {
        rowCount: 1,
        rows: [{
          id: ids.action,
          plan_id: ids.plan,
          title: 'Test action',
          progress_percent: 30,
          validated_progress_percent: 20,
          pending_progress_percent: 30,
          latest_progress_validation_status: 'pending'
        }]
      };
    }

    throw new Error(`Unexpected pool query: ${sql}`);
  });

  const server = app.listen(0);

  try {
    await new Promise(resolve => server.once('listening', resolve));

    const { port } = server.address();

    const response = await fetch(
      `http://127.0.0.1:${port}/api/cqi/plans/${ids.plan}/actions`,
      {
        headers: {
          Authorization: `Bearer ${token}`
        }
      }
    );

    assert.equal(response.status, 200);

    const actions = await response.json();

    assert.equal(actions.length, 1);
    assert.equal(actions[0].progress_percent, 30);
    assert.equal(actions[0].validated_progress_percent, 20);
    assert.equal(actions[0].pending_progress_percent, 30);
    assert.equal(actions[0].latest_progress_validation_status, 'pending');

    assert.match(actionQuery, /validated_progress_percent/);
    assert.match(actionQuery, /pending_progress_percent/);
    assert.match(actionQuery, /latest_progress_validation_status/);
    assert.match(actionQuery, /validation_status/);
    assert.match(actionQuery, /self_reported/);
    assert.match(actionQuery, /validated/);
    assert.match(actionQuery, /pending/);
  } finally {
    await new Promise((resolve, reject) =>
      server.close(error => error ? reject(error) : resolve())
    );

    mock.restoreAll();
  }
});
