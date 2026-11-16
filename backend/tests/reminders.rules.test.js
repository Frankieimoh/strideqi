import test from 'node:test';
import assert from 'node:assert/strict';
import { activityReminder, daysUntil, reviewReminder } from '../src/modules/reminders/rules.js';

test('days until a due date, across months and years', () => {
  assert.equal(daysUntil('2026-11-19', '2026-11-16'), 3);
  assert.equal(daysUntil('2026-11-15', '2026-11-16'), -1);
  assert.equal(daysUntil('2027-01-01', '2026-12-31'), 1);
});

test('an activity is due soon from 3 days before until its due date', () => {
  assert.equal(activityReminder('2026-11-20', '2026-11-16'), null);
  assert.deepEqual(activityReminder('2026-11-19', '2026-11-16'), { key: 'soon', days: 3 });
  assert.deepEqual(activityReminder('2026-11-16', '2026-11-16'), { key: 'soon', days: 0 });
});

test('a late activity is reminded on its first late day, then once a week', () => {
  assert.deepEqual(activityReminder('2026-11-15', '2026-11-16'), { key: 'overdue-0', late: 1 });
  assert.equal(activityReminder('2026-11-09', '2026-11-16').key, 'overdue-0');
  assert.equal(activityReminder('2026-11-08', '2026-11-16').key, 'overdue-1');
  assert.equal(activityReminder(null, '2026-11-16'), null);
});

test('a review is reminded once its days have passed, then every 3 days', () => {
  const since = '2026-11-01T09:00:00Z';
  assert.equal(reviewReminder(since, 5, new Date('2026-11-06T08:00:00Z')), null);
  assert.deepEqual(reviewReminder(since, 5, new Date('2026-11-06T10:00:00Z')), { key: 'late-0', waited: 5 });
  assert.equal(reviewReminder(since, 5, new Date('2026-11-09T10:00:00Z')).key, 'late-1');
});
