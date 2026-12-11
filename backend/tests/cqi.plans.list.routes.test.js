import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';

process.env.DATABASE_URL ||= 'postgres://dummy:dummy@localhost:5432/dummy';
process.env.JWT_SECRET ||= 'test-secret-that-is-at-least-32-characters-long';

const { pool } = await import('../src/config/db.js');
const { default: app } = await import('../src/app.js');

const userId = '22222222-2222-4222-8222-222222222222';
const plans = [
  { id: '11111111-1111-4111-8111-111111111111', title: 'Plan A' },
  { id: '33333333-3333-4333-8333-333333333333', title: 'Plan B' }
];

test('plan list filters by user scope in SQL before applying the limit', async () => {
  const queries = [];

  mock.method(pool, 'query', async (sql, params) => {
    if (sql.includes('FROM users WHERE id=$1')) {
      return {
        rowCount: 1,
        rows: [{
          id: userId,
          full_name: 'CQI Test User',
          email: 'cqi@example.org',
          is_active: true,
          account_status: 'approved'
        }]
      };
    }

    queries.push({ sql, params });

    if (sql.includes('FROM cqi_plans p')) {
      return { rowCount: plans.length, rows: plans };
    }

    throw new Error(`Unexpected query: ${sql}`);
  });

  const token = jwt.sign({}, process.env.JWT_SECRET, {
    subject: userId,
    algorithm: 'HS256',
    expiresIn: '5m'
  });

  const server = app.listen(0);
  await new Promise(resolve => server.once('listening', resolve));

  try {
    const { port } = server.address();
    const response = await fetch(`http://127.0.0.1:${port}/api/cqi/plans`, {
      headers: { Authorization: `Bearer ${token}` }
    });

    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), plans);

    assert.equal(queries.length, 1, 'Plan list must use a single query, not one per plan');

    const [{ sql, params }] = queries;
    // The second parameter is the optional ?reference= lookup.
    assert.deepEqual(params, [userId, null]);
    assert.match(sql, /user_role_assignments/);
    assert.match(sql, /NOT p\.is_example/, 'The training example plan stays out of the normal list');

    const whereAt = sql.search(/WHERE \(\s+\$2::text IS NULL/);
    const scopeAt = sql.indexOf('user_role_assignments', whereAt);
    const limitAt = sql.lastIndexOf('LIMIT');
    assert.ok(whereAt > -1 && scopeAt > whereAt && limitAt > scopeAt, 'Scope filter must come before LIMIT');
    assert.match(sql, /plan_access = 'at_step'/, 'Roles that see plans at their step (GON) must see plans at their review step');
  } finally {
    await new Promise(resolve => server.close(resolve));
    mock.restoreAll();
  }
});
