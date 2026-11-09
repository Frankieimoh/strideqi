import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';

process.env.DATABASE_URL ||= 'postgres://dummy:dummy@localhost:5432/dummy';
process.env.JWT_SECRET ||= 'test-secret-that-is-at-least-32-characters-long';

const { pool } = await import('../src/config/db.js');
const { default: app } = await import('../src/app.js');

const USER_ID = '22222222-2222-4222-8222-222222222222';
const STATE_ID = '55555555-5555-4555-8555-555555555555';

function mockDatabase(roles) {
  const queries = [];

  mock.method(pool, 'query', async (sql, params = []) => {
    if (sql.includes('FROM users WHERE id=$1')) {
      return {
        rowCount: 1,
        rows: [{ id: USER_ID, full_name: 'User', email: 'u@example.org', is_active: true, account_status: 'approved' }]
      };
    }
    if (sql.includes('JOIN roles r ON r.id=a.role_id WHERE a.user_id=$1')) {
      return { rowCount: roles.length, rows: roles };
    }

    queries.push({ sql, params });

    if (sql.includes('AS states_with_plans')) {
      return { rows: [{ plans: 0, objectives: 0, actions: 0, overdue_actions: 0, accepted_progress: 0 }] };
    }
    if (sql.includes('AS pending') && sql.includes('action_updates')) return { rows: [{ pending: 0 }] };
    if (sql.includes('AS plans') && sql.includes('plan_approval_instances') && !sql.includes('visible_plans')) {
      return { rows: [{ plans: 0 }] };
    }
    if (sql.includes('user_registration_requests') && sql.includes('min(rr.created_at)')) {
      return { rows: [{ pending: 2, oldest: null }] };
    }
    if (sql.includes('NOT EXISTS (SELECT 1 FROM user_role_assignments a WHERE a.user_id = u.id)')) {
      return { rows: [{ users: 1 }] };
    }
    if (sql.includes("account_status = 'suspended'")) return { rows: [{ users: 0 }] };
    return { rows: [] };
  });

  return queries;
}

async function getSummary(query = '') {
  const token = jwt.sign({}, process.env.JWT_SECRET, { subject: USER_ID, algorithm: 'HS256', expiresIn: '5m' });
  const server = app.listen(0);
  await new Promise(resolve => server.once('listening', resolve));
  try {
    const { port } = server.address();
    const response = await fetch(`http://127.0.0.1:${port}/api/dashboard/summary${query}`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    return { status: response.status, body: await response.json() };
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
}

test('year and quarter become a period', async () => {
  const { periodOf } = await import('../src/modules/dashboard/service.js');
  assert.deepEqual(periodOf(2026, 4), ['2026-10-01', '2027-01-01']);
  assert.deepEqual(periodOf(2026, 1), ['2026-01-01', '2026-04-01']);
  assert.deepEqual(periodOf(2026), ['2026-01-01', '2027-01-01']);
  assert.deepEqual(periodOf(undefined, 2), [null, null]);
});

test('dashboard summary rejects an invalid filter', async () => {
  mockDatabase([{ code: 'super_admin', scope_type: 'national' }]);
  try {
    const { status } = await getSummary('?state_id=not-a-uuid');
    assert.equal(status, 400);
  } finally {
    mock.restoreAll();
  }
});

test('dashboard figures are scoped by user and filters in every plan query', async () => {
  const queries = mockDatabase([{ code: 'lga_supervisor', scope_type: 'lga', lga_id: 'x' }]);
  try {
    const { status, body } = await getSummary(`?state_id=${STATE_ID}`);
    assert.equal(status, 200);

    const planQueries = queries.filter(q =>
      q.sql.includes('visible_plans AS') && !q.sql.includes('AS first_year'));
    assert.ok(planQueries.length >= 4, 'KPIs, status, pipeline, facilities and trend use visible_plans');
    for (const { sql, params } of planQueries) {
      assert.match(sql, /user_role_assignments/);
      // user, state, LGA, facility, period start, period end (and, for the
      // activity query, whether to show every event)
      assert.deepEqual(params.slice(0, 6), [USER_ID, STATE_ID, null, null, null, null]);
    }

    // Filter choices list everything the user may see, so they are never
    // narrowed by the filter that is applied now.
    const years = queries.find(q => q.sql.includes('AS first_year'));
    assert.deepEqual(years.params, [USER_ID, null, null, null, null, null]);
    const places = queries.find(q => q.sql.includes('AS facility_name') && q.sql.includes('ORDER BY s.name, l.name, f.name'));
    assert.deepEqual(places.params, [USER_ID]);
    assert.ok(Array.isArray(body.options.years) && body.options.years[0] === new Date().getFullYear());

    assert.equal(body.users_by_role, null, 'LGA supervisors get no user administration figures');
    const activity = queries.find(q => q.sql.includes('FROM audit_logs'));
    assert.equal(activity.params[6], false, 'LGA supervisors see activity on their own plans only');
    assert.match(activity.sql, /entity_id IN \(SELECT id FROM visible_plans\)/);
    assert.equal(body.attention.pending_registrations, null);
  } finally {
    mock.restoreAll();
  }
});

test('State CQI Coordinator gets user administration figures for their state only', async () => {
  const queries = mockDatabase([{ code: 'state_coordinator', scope_type: 'state', state_id: STATE_ID }]);
  try {
    const { body } = await getSummary();
    assert.equal(body.attention.pending_registrations, 2);
    assert.equal(queries.find(q => q.sql.includes('FROM audit_logs')).params[6], false, 'coordinators see plan activity in scope, not every event');

    const registrations = queries.find(q => q.sql.includes('min(rr.created_at)'));
    assert.deepEqual(registrations.params, [false, [STATE_ID]]);
  } finally {
    mock.restoreAll();
  }
});

test('Super Admin gets user administration figures and recent activity', async () => {
  const queries = mockDatabase([{ code: 'super_admin', scope_type: 'national' }]);
  try {
    const { body } = await getSummary();
    assert.equal(body.attention.pending_registrations, 2);
    assert.deepEqual(body.recent_activity, []);
    assert.equal(queries.find(q => q.sql.includes('FROM audit_logs')).params[6], true, 'Super Admin sees every event');
  } finally {
    mock.restoreAll();
  }
});
