import test from 'node:test';
import assert from 'node:assert/strict';
import { smartReview } from '../src/modules/cqi/smart.js';

const validObjective = () => ({
  statement: 'Increase HIV viral load suppression from 80% to 95%',
  baseline: 80,
  target: 95,
  unit: '%',
  feasibility_evidence: 'Trained staff and available resources',
  relevance_rationale: 'Improves HIV treatment outcomes',
  target_date: '2099-12-31'
});

test('returns all five SMART checks', () => {
  const result = smartReview(validObjective());

  assert.deepEqual(Object.keys(result.checks), [
    'specific',
    'measurable',
    'achievable',
    'relevant',
    'time_bound'
  ]);
});

test('valid objective receives score of 5', () => {
  const result = smartReview(validObjective());

  assert.equal(result.score, 5);
  assert.equal(result.advisory, true);
});

test('short objective fails specific check', () => {
  const result = smartReview({
    ...validObjective(),
    statement: 'Improve care'
  });

  assert.equal(result.checks.specific, false);
  assert.equal(result.score, 4);
});

test('missing measurement fails measurable check', () => {
  const result = smartReview({
    ...validObjective(),
    target: null
  });

  assert.equal(result.checks.measurable, false);
});

test('missing feasibility evidence fails achievable check', () => {
  const result = smartReview({
    ...validObjective(),
    feasibility_evidence: ''
  });

  assert.equal(result.checks.achievable, false);
});

test('missing relevance rationale fails relevant check', () => {
  const result = smartReview({
    ...validObjective(),
    relevance_rationale: ''
  });

  assert.equal(result.checks.relevant, false);
});

test('past target date fails time-bound check', () => {
  const result = smartReview({
    ...validObjective(),
    target_date: '2020-01-01'
  });

  assert.equal(result.checks.time_bound, false);
});

test('invalid calendar date fails time-bound check', () => {
  const result = smartReview({
    ...validObjective(),
    target_date: '2099-02-30'
  });

  assert.equal(result.checks.time_bound, false);
});
