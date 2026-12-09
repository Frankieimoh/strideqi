import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';

process.env.DATABASE_URL ||= 'postgres://dummy:dummy@localhost:5432/dummy';
process.env.JWT_SECRET ||= 'test-secret-that-is-at-least-32-characters-long';

const { pool } = await import('../src/config/db.js');
const { default: app } = await import('../src/app.js');
const me = '22222222-2222-4222-8222-222222222222';

// Calls the Org units API as a Super Administrator or as someone else.
async function call(path, { superAdmin = true } = {}) {
  mock.method(pool, 'query', async (sql) => {
    if (sql.includes('FROM users WHERE id=$1')) return { rowCount: 1, rows: [{ id: me, is_active: true, account_status: 'approved' }] };
    if (sql.includes("r.code='super_admin'")) return { rowCount: superAdmin ? 1 : 0, rows: superAdmin ? [{}] : [] };
    if (sql.includes('FROM org_unit_levels lv ORDER BY')) return { rows: [{ id: 'l1', depth: 1, name: 'National', unit_count: 1 }] };
    if (sql.includes('u.parent_id IS NULL')) return { rows: [{ id: 'root', name: 'Nigeria', child_count: 2 }] };
    throw new Error(`Unexpected query: ${sql}`);
  });
  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  try {
    const token = jwt.sign({}, process.env.JWT_SECRET, { subject: me, algorithm: 'HS256', expiresIn: '5m' });
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/org-units${path}`, { headers: { authorization: `Bearer ${token}` } });
    return { status: res.status, body: await res.json() };
  } finally {
    await new Promise((resolve) => server.close(resolve));
    mock.restoreAll();
  }
}

test('org units: the Super Administrator reads the levels and the top of the tree', async () => {
  const levels = await call('/levels');
  assert.equal(levels.status, 200);
  assert.equal(levels.body.levels[0].name, 'National');
  const top = await call('/children');
  assert.equal(top.body.units[0].name, 'Nigeria');
});

test('org units: nobody else can read them yet', async () => {
  assert.equal((await call('/levels', { superAdmin: false })).status, 403);
});

test('org units: a bad unit id is refused', async () => {
  assert.equal((await call('/children?parent=not-a-uuid')).status, 400);
  assert.equal((await call('/not-a-uuid')).status, 400);
});
