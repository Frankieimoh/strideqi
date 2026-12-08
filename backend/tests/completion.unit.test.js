import test from 'node:test';
import assert from 'node:assert/strict';

process.env.DATABASE_URL ||= 'postgres://dummy:dummy@localhost:5432/dummy';
process.env.JWT_SECRET ||= 'test-secret-that-is-at-least-32-characters-long';

const { completionChecks } = await import('../src/modules/cqi/completionRoutes.js');

// A fake database client that answers the three queries completionChecks makes.
function fakeClient({ endlines, open = [], waiting = 0 }) {
  return {
    async query(sql) {
      if (sql.includes('FROM cqi_objectives')) return { rows: endlines.map((e, i) => ({ id: `o${i}`, statement: `Objective ${i}`, endline: e })) };
      if (sql.includes('FROM action_plans')) return { rows: open };
      if (sql.includes('FROM action_updates')) return { rows: [{ n: waiting }] };
      throw new Error(`unexpected query: ${sql}`);
    }
  };
}
const plan = { id: 'p1', approval_status: 'approved' };
const endlineCheck = (r) => r.checks.find((c) => c.key === 'endlines_recorded');

test('completion: an endline waiting for M&E does not hold the plan back', async () => {
  const r = await completionChecks(fakeClient({ endlines: ['submitted', 'verified'] }), plan);
  assert.equal(endlineCheck(r).ok, true);
  assert.equal(r.ready, true);
});

test('completion: a missing or returned endline still blocks', async () => {
  const r = await completionChecks(fakeClient({ endlines: [null, 'returned', 'submitted'] }), plan);
  assert.equal(r.ready, false);
  assert.deepEqual(endlineCheck(r).issues, [
    'Objective 1: record the endline on the Results tab',
    'Objective 2: M&E returned the endline; correct it on the Results tab'
  ]);
});

test('completion: the other checks are unchanged', async () => {
  const r = await completionChecks(fakeClient({ endlines: ['verified'], open: [{ reference_no: 'A-1', title: 'Train staff' }], waiting: 2 }), { ...plan, approval_status: 'draft' });
  assert.equal(r.ready, false);
  assert.deepEqual(r.checks.filter((c) => !c.ok).map((c) => c.key), ['approved', 'activities_closed', 'no_waiting_progress']);
});
