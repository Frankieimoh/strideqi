import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';

process.env.DATABASE_URL ||= 'postgres://dummy:dummy@localhost:5432/dummy';
process.env.JWT_SECRET ||= 'test-secret-that-is-at-least-32-characters-long';

const { pool } = await import('../src/config/db.js');
const { default: app } = await import('../src/app.js');

const ids = {
  me: '22222222-2222-4222-8222-222222222222',
  facility: '33333333-3333-4333-8333-333333333333',
  plan: '11111111-1111-4111-8111-111111111111',
  result: '99999999-9999-4999-8999-999999999999'
};

// M&E verifies or returns an endline on a completed or an open plan.
async function review(action, implementationStatus, comments = '') {
  const updates = [];
  mock.method(pool, 'query', async (sql) => {
    if (sql.includes('FROM users WHERE id=$1')) {
      return { rowCount: 1, rows: [{ id: ids.me, full_name: 'M&E Officer', is_active: true, account_status: 'approved' }] };
    }
    if (sql.includes('FROM objective_results r')) return { rowCount: 1, rows: [{ id: ids.result, status: 'verified' }] };
    throw new Error(`Unexpected pool query: ${sql}`);
  });
  mock.method(pool, 'connect', async () => ({
    async query(sql, params) {
      if (['BEGIN', 'COMMIT', 'ROLLBACK'].includes(sql)) return { rowCount: 0, rows: [] };
      if (sql.includes('FROM objective_results r') && sql.includes('FOR UPDATE')) {
        return { rowCount: 1, rows: [{
          id: ids.result, plan_id: ids.plan, kind: 'endline', status: 'submitted', facility_id: ids.facility,
          approval_status: 'approved', implementation_status: implementationStatus, is_example: false, reference_no: 'CQI-AK-2026-00001'
        }] };
      }
      if (sql.includes('AS ok FROM facilities f')) return { rowCount: 1, rows: [{ ok: true }] };
      if (sql.includes('UPDATE objective_results')) { updates.push(params); return { rowCount: 1, rows: [] }; }
      if (sql.includes('INSERT INTO audit_logs') || sql.includes('INSERT INTO notifications')) return { rowCount: 1, rows: [] };
      if (sql.includes('UPDATE cqi_attachments')) return { rowCount: 0, rows: [] }; // after photos follow the endline
      if (sql.includes("r.code = 'facility_focal'")) return { rowCount: 0, rows: [] };
      throw new Error(`Unexpected transaction query: ${sql}`);
    },
    release() {}
  }));

  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  try {
    const token = jwt.sign({}, process.env.JWT_SECRET, { subject: ids.me, algorithm: 'HS256', expiresIn: '5m' });
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/cqi/results/${ids.result}/${action}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ comments })
    });
    return { status: res.status, body: await res.json(), updates };
  } finally {
    await new Promise((resolve) => server.close(resolve));
    mock.restoreAll();
  }
}

test('results: M&E can verify an endline after the plan is completed', async () => {
  const r = await review('verify', 'completed');
  assert.equal(r.status, 200);
  assert.equal(r.updates.length, 1);
  assert.equal(r.updates[0][1], 'verified');
});

test('results: M&E cannot return an endline once the plan is completed', async () => {
  const r = await review('return', 'completed', 'Check the register again');
  assert.equal(r.status, 409);
  assert.match(r.body.error, /completed/);
  assert.equal(r.updates.length, 0);
});

test('results: M&E can still return an endline on an open plan', async () => {
  const r = await review('return', 'in_progress', 'Check the register again');
  assert.equal(r.status, 200);
  assert.equal(r.updates[0][1], 'returned');
});
