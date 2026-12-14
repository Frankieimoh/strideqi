import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeStages } from '../src/modules/dashboard/service.js';

const chain = (role_code, step_order, names, extra = {}) => ({
  role_code, role_name: role_code, step_order, due_days: 5, step_names: names, states: 1, states_with_chain: 1, ...extra
});

test('the pipeline shows every chain step, with waiting plans where there are some', () => {
  const out = mergeStages(
    [chain('lga_supervisor', 1, ['LGA review']), chain('state_coordinator', 2, ['State review'])],
    [{ role_code: 'state_coordinator', role_name: 'State CQI Coordinator', step_order: 2, due_days: 7, plans: 3, over_limit: 1, longest_wait_days: 9 }]
  );
  assert.deepEqual(out.stages.map((s) => [s.role_code, s.step_name, s.plans]), [
    ['lga_supervisor', 'LGA review', 0],
    ['state_coordinator', 'State review', 3]
  ]);
  assert.equal(out.stages[1].over_limit, 1);
  assert.equal(out.states, 1);
});

test('a step named differently in two states falls back to the role name', () => {
  const out = mergeStages([chain('lga_supervisor', 1, ['LGA review', 'Supervisor check'], { states: 2, states_with_chain: 2 })], []);
  assert.equal(out.stages[0].step_name, null);
  assert.equal(out.states, 2);
});

test('plans waiting at a step no chain has now still show, in step order', () => {
  const out = mergeStages(
    [chain('state_coordinator', 2, ['State review'])],
    [{ role_code: 'gon_administrator', role_name: 'GON Administrator', step_order: 3, due_days: 5, plans: 1, over_limit: 0, longest_wait_days: 2 },
     { role_code: 'lga_supervisor', role_name: 'CQI Supervisor', step_order: 1, due_days: 5, plans: 2, over_limit: 0, longest_wait_days: 1 }]
  );
  assert.deepEqual(out.stages.map((s) => s.role_code), ['lga_supervisor', 'state_coordinator', 'gon_administrator']);
});

test('no chain in view gives no stages', () => {
  assert.deepEqual(mergeStages([], []), { stages: [], states: 0, states_with_chain: 0 });
});
