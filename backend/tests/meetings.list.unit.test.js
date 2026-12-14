import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ACTIVE_PLAN_SQL, facilitiesWithMeetings } from '../src/modules/meetings/routes.js';

const today = new Date(Date.UTC(2026, 11, 14));
const row = (over) => ({
  id: 'f1', name: 'Mercy Hospital', lga_name: 'Abak', state_name: 'Akwa Ibom', state_id: 's1',
  meeting_frequency: 'quarterly', meetings: [], active_plans: 0, ...over
});

test('only facilities with an active CQI plan are expected to meet', async () => {
  let sql = '';
  const client = { query: async (text) => { sql = text; return { rows: [row({ id: 'a', active_plans: 2 }), row({ id: 'b' })] }; } };
  const out = await facilitiesWithMeetings(client, 'u1', today);
  assert.deepEqual(out.map((f) => [f.id, f.expected]), [['a', true], ['b', false]]);
  assert.match(sql, /approval_status <> 'rejected'/);
  assert.match(sql, /implementation_status NOT IN \('completed', 'closed'\)/);
});

test('a meeting this period that does not count says what is missing', async () => {
  const meetings = [{ meeting_date: '2026-12-02', attended_count: 7, decisions: '', plans: [{ reviewed: 'October result 74%' }] }];
  const client = { query: async () => ({ rows: [row({ active_plans: 1, meetings })] }) };
  const [f] = await facilitiesWithMeetings(client, 'u1', today);
  assert.equal(f.met_this_period, false);
  assert.equal(f.incomplete_this_period, true);
  assert.deepEqual(f.missing, ['the decisions']);
});

test('a counted meeting leaves nothing missing', async () => {
  const meetings = [{ meeting_date: '2026-11-12', attended_count: 9, decisions: 'Add TB screening to the Saturday clinic.', plans: [{ reviewed: 'Result up' }] }];
  const client = { query: async () => ({ rows: [row({ active_plans: 1, meetings })] }) };
  const [f] = await facilitiesWithMeetings(client, 'u1', today);
  assert.equal(f.met_this_period, true);
  assert.deepEqual(f.missing, []);
});

test('the active plan rule skips examples', () => {
  assert.match(ACTIVE_PLAN_SQL('p'), /NOT p\.is_example/);
});
