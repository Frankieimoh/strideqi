import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';

process.env.DATABASE_URL ||= 'postgres://dummy:dummy@localhost:5432/dummy';
process.env.JWT_SECRET ||= 'test-secret-that-is-at-least-32-characters-long';

const { pool } = await import('../src/config/db.js');
const { default: app } = await import('../src/app.js');
const me = '22222222-2222-4222-8222-222222222222';
const myUnit = '33333333-3333-4333-8333-333333333333';

// Calls the Org units API as someone whose roles sit at the given units
// (none = a facility person, who does not use this page).
async function call(path, { assignments = [{ org_unit_id: myUnit, code: 'lga_supervisor', scope_type: 'lga' }] } = {}) {
  const seen = [];
  mock.method(pool, 'query', async (sql, params) => {
    seen.push({ sql, params });
    if (sql.includes('FROM users WHERE id=$1')) return { rowCount: 1, rows: [{ id: me, is_active: true, account_status: 'approved' }] };
    if (sql.includes("a.scope_type <> 'facility'")) return { rows: assignments };
    if (sql.includes('FROM org_unit_levels lv ORDER BY')) return { rows: [{ id: 'l1', depth: 3, name: 'LGA', unit_count: 1 }] };
    if (sql.includes('NOT (u.ancestor_ids && $1::uuid[])')) return { rows: [{ id: myUnit, name: 'Uyo', child_count: 2 }] };
    throw new Error(`Unexpected query: ${sql}`);
  });
  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  try {
    const token = jwt.sign({}, process.env.JWT_SECRET, { subject: me, algorithm: 'HS256', expiresIn: '5m' });
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/org-units${path}`, { headers: { authorization: `Bearer ${token}` } });
    return { status: res.status, body: await res.json(), seen };
  } finally {
    await new Promise((resolve) => server.close(resolve));
    mock.restoreAll();
  }
}

test('org units: someone at an LGA gets the tree from their LGA down', async () => {
  const levels = await call('/levels');
  assert.equal(levels.status, 200);
  assert.equal(levels.body.levels[0].name, 'LGA');
  assert.deepEqual(levels.seen.at(-1).params, [[myUnit]], 'counts only their area');
  const top = await call('/children');
  assert.equal(top.body.units[0].name, 'Uyo');
  assert.deepEqual(top.seen.at(-1).params, [[myUnit]]);
});

test('org units: facility staff do not use the tree', async () => {
  assert.equal((await call('/levels', { assignments: [] })).status, 403);
});

test('org units: a bad unit id is refused', async () => {
  assert.equal((await call('/children?parent=not-a-uuid')).status, 400);
  assert.equal((await call('/not-a-uuid')).status, 400);
});
