import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';

process.env.DATABASE_URL ||= 'postgres://dummy:dummy@localhost:5432/dummy';
process.env.JWT_SECRET ||= 'test-secret-that-is-at-least-32-characters-long';

const { pool } = await import('../src/config/db.js');
const { default: app } = await import('../src/app.js');

const ids = {
  me: '22222222-2222-4222-8222-222222222222',
  newUser: '44444444-4444-4444-8444-444444444444',
  facility: '33333333-3333-4333-8333-333333333333'
};
const body = { fullName: 'Amina Bello', email: 'amina@example.org', roleCode: 'facility_focal', scopeType: 'facility', facilityId: ids.facility };

// The Super Administrator (or a State CQI Coordinator) adds a user.
async function addUser(payload, { superAdmin = true, emailTaken = false, facilityState = 's1' } = {}) {
  const writes = [];
  mock.method(pool, 'query', async (sql) => {
    if (sql.includes('FROM users WHERE id=$1')) return { rowCount: 1, rows: [{ id: ids.me, full_name: 'Admin', is_active: true, account_status: 'approved' }] };
    throw new Error(`Unexpected pool query: ${sql}`);
  });
  mock.method(pool, 'connect', async () => ({
    async query(sql, params) {
      if (['BEGIN', 'COMMIT', 'ROLLBACK'].includes(sql)) { writes.push(sql); return { rowCount: 0, rows: [] }; }
      if (sql.includes("r.code = 'super_admin' AND a.scope_type = 'national'")) {
        return { rows: superAdmin ? [{ code: 'super_admin', scope_type: 'national', state_id: null }] : [{ code: 'state_coordinator', scope_type: 'state', state_id: 's1' }] };
      }
      if (sql.includes('FROM facilities f JOIN lgas l')) {
        return { rowCount: 1, rows: [{ id: ids.facility, name: 'St. Luke', lga_id: 'l1', lga_name: 'Uyo', state_id: facilityState, state_name: 'Akwa Ibom' }] };
      }
      if (sql.includes('SELECT 1 FROM users WHERE lower(email)')) return { rowCount: emailTaken ? 1 : 0, rows: [] };
      if (sql.includes('INSERT INTO users')) { writes.push({ sql, params }); return { rows: [{ id: ids.newUser }] }; }
      if (sql.includes('UPDATE users SET password_hash')) { writes.push({ sql, params }); return { rowCount: 1, rows: [] }; }
      if (sql.includes('UPDATE user_sessions')) return { rowCount: 0, rows: [] };
      if (sql.includes('SELECT id FROM roles')) return { rows: [{ id: 'role-1' }] };
      if (sql.includes('SELECT full_name FROM users WHERE id = $1')) return { rows: [{ full_name: 'Coordinator' }] };
      if (sql.includes('INSERT INTO user_role_assignments')) {
        writes.push({ sql, params });
        return { rows: [{ id: 'as-1', user_id: ids.newUser, scope_type: params[2], state_id: params[3], lga_id: params[4], facility_id: params[5] }] };
      }
      if (sql.includes('INSERT INTO role_assignment_history') || sql.includes('INSERT INTO notifications')) return { rowCount: 1, rows: [] };
      if (sql.includes('INSERT INTO audit_logs')) { writes.push({ sql, params }); return { rowCount: 1, rows: [] }; }
      throw new Error(`Unexpected transaction query: ${sql}`);
    },
    release() {}
  }));

  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  try {
    const token = jwt.sign({}, process.env.JWT_SECRET, { subject: ids.me, algorithm: 'HS256', expiresIn: '5m' });
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/admin/users`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify(payload)
    });
    return { status: res.status, body: await res.json(), writes };
  } finally {
    await new Promise((resolve) => server.close(resolve));
    mock.restoreAll();
  }
}

test('add user: the Super Administrator adds an approved user with a role and a temporary password', async () => {
  const r = await addUser(body);
  assert.equal(r.status, 201);
  assert.match(r.body.temporaryPassword, /^[A-Za-z0-9]{4}-[A-Za-z0-9]{4}-[A-Za-z0-9]{4}$/);
  const insertUser = r.writes.find((w) => w.sql?.includes('INSERT INTO users'));
  assert.match(insertUser.sql, /'approved'/);
  const password = r.writes.find((w) => w.sql?.includes('UPDATE users SET password_hash'));
  assert.equal(password.params[2], true, 'they must choose a new password at first sign-in');
  const role = r.writes.find((w) => w.sql?.includes('INSERT INTO user_role_assignments'));
  assert.deepEqual(role.params.slice(2), ['facility', null, null, ids.facility]);
  const auditRow = r.writes.find((w) => w.sql?.includes('INSERT INTO audit_logs'));
  assert.ok(!auditRow.params.join(' ').includes(r.body.temporaryPassword), 'the audit log never holds the password');
  assert.equal(r.writes.at(-1), 'COMMIT');
});

test('add user: a State CQI Coordinator adds the roles they may give, in their own state only', async () => {
  let r = await addUser(body, { superAdmin: false });
  assert.equal(r.status, 201);
  const history = r.writes.find((w) => w.sql?.includes('INSERT INTO users'));
  assert.ok(history, 'the user is added');

  r = await addUser(body, { superAdmin: false, facilityState: 's2' });
  assert.equal(r.status, 403);
  assert.equal(r.body.error, 'You can add users in your own state only.');
  assert.equal(r.writes.some((w) => w.sql?.includes('INSERT INTO users')), false);

  r = await addUser({ ...body, roleCode: 'state_admin', scopeType: 'state', stateId: '55555555-5555-4555-8555-555555555555', facilityId: undefined }, { superAdmin: false });
  assert.equal(r.status, 403);
  assert.equal(r.writes.some((w) => w.sql?.includes('INSERT INTO users')), false);
});

test('add user: the role must fit the level, and the email must be free', async () => {
  let r = await addUser({ ...body, scopeType: 'state', stateId: '55555555-5555-4555-8555-555555555555', facilityId: undefined });
  assert.equal(r.status, 400);
  assert.match(r.body.error, /not given at that level/);
  r = await addUser(body, { emailTaken: true });
  assert.equal(r.status, 409);
  r = await addUser({ ...body, roleCode: 'super_admin', scopeType: 'national', facilityId: undefined });
  assert.equal(r.status, 400, 'nobody is made Super Administrator here');
});
