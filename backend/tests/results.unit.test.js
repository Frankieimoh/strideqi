import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isPercentUnit, monthRange, lastFullMonth, recordableKinds, resultProblems, resultValue, towardsTarget
} from '../src/modules/cqi/resultsRules.js';

const percentObjective = { unit: 'Percent' };
const ok = { kind: 'baseline', period_start: '2026-07-01', period_end: '2026-09-30', numerator: 28, denominator: 47, source_note: 'VL register' };

test('results: a percentage needs a count and its source', () => {
  assert.equal(isPercentUnit('Percent'), true);
  assert.equal(isPercentUnit('%'), true);
  assert.equal(isPercentUnit('Days'), false);
  assert.deepEqual(resultProblems(ok, percentObjective, '2026-11-10'), []);
  assert.equal(resultValue(ok, 'Percent'), 59.57);
  assert.deepEqual(resultProblems({ ...ok, numerator: null, denominator: null, source_note: '' }, percentObjective, '2026-11-10'), [
    'Enter the count, for example 28 of 47.',
    'Say where the numbers came from, for example "VL register, October 2026".'
  ]);
  assert.ok(resultProblems({ ...ok, numerator: 50 }, percentObjective, '2026-11-10').includes('The first number cannot be bigger than the second.'));
  assert.ok(resultProblems({ ...ok, period_end: '2026-06-01' }, percentObjective, '2026-11-10').includes('The end of the period is before its start.'));
  assert.ok(resultProblems({ ...ok, period_start: '2026-12-01', period_end: '2026-12-31' }, percentObjective, '2026-11-10')[0].startsWith('The period has not started yet'));
});

test('results: other units need a value', () => {
  const days = { unit: 'Days' };
  assert.deepEqual(resultProblems({ ...ok, numerator: null, denominator: null, value: null }, days, '2026-11-10'), ['Enter the value (Days).']);
  assert.equal(resultValue({ value: 14 }, 'Days'), 14);
});

test('results: months, kinds by plan state, and progress towards target', () => {
  assert.deepEqual(monthRange('2026-02'), ['2026-02-01', '2026-02-28']);
  assert.equal(monthRange('2026-13'), null);
  assert.equal(lastFullMonth(new Date(2026, 0, 15)), '2025-12');
  assert.deepEqual(recordableKinds({ approval_status: 'draft' }), ['baseline']);
  assert.deepEqual(recordableKinds({ approval_status: 'under_review' }), []);
  assert.deepEqual(recordableKinds({ approval_status: 'approved' }), ['baseline', 'monthly', 'endline']);
  assert.deepEqual(recordableKinds({ approval_status: 'approved', is_example: true }), []);
  assert.equal(towardsTarget(60, 78, 95), 51);
  assert.equal(towardsTarget(20, 10, 5), 67);
  assert.equal(towardsTarget(60, 60, 60), null);
});

test('a baseline period cannot end after today', () => {
  const base = { kind: 'baseline', period_start: '2026-11-01', period_end: '2027-03-31', numerator: 62, denominator: 90, source_note: 'VL register' };
  const problems = resultProblems(base, { unit: 'Percent' }, '2026-11-16');
  assert.ok(problems.includes('A baseline describes what already happened, so its period must end on or before today.'));
  const past = { ...base, period_start: '2026-07-01', period_end: '2026-09-30' };
  assert.deepEqual(resultProblems(past, { unit: 'Percent' }, '2026-11-16'), []);
});

test('a monthly result for the current month may end after today', () => {
  const month = { kind: 'monthly', period_start: '2026-11-01', period_end: '2026-11-30', numerator: 5, denominator: 10, source_note: 'VL register' };
  assert.deepEqual(resultProblems(month, { unit: 'Percent' }, '2026-11-16'), []);
});
