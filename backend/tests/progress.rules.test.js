import test from 'node:test';
import assert from 'node:assert/strict';
import { progressProblem, statusAfterProgress } from '../src/modules/cqi/progressRules.js';

test('a report must move the activity on: more than 0%', () => {
  assert.equal(progressProblem(0, null), 'Enter how far the activity has got: more than 0%.');
  assert.equal(progressProblem(40, null), null);
});

test('a report cannot go below the progress already accepted', () => {
  assert.equal(progressProblem(30, 40), 'This activity is already at 40%. Report 40% or more.');
  assert.equal(progressProblem(40, 40), null);
  assert.equal(progressProblem(100, 40), null);
});

test('progress must be a whole number up to 100', () => {
  assert.ok(progressProblem(101, null));
  assert.ok(progressProblem(12.5, null));
});

test('counted progress moves the status on', () => {
  assert.equal(statusAfterProgress('pending', 40), 'in_progress');
  assert.equal(statusAfterProgress('blocked', 40), 'in_progress');
  assert.equal(statusAfterProgress('in_progress', 40), null);
  assert.equal(statusAfterProgress('in_progress', 100), 'completed');
  assert.equal(statusAfterProgress('pending', 100), 'completed');
});

test('a cancelled or completed activity is left as it is', () => {
  assert.equal(statusAfterProgress('cancelled', 100), null);
  assert.equal(statusAfterProgress('cancelled', 40), null);
  assert.equal(statusAfterProgress('completed', 100), null);
});
