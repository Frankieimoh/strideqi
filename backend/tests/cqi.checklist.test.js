import test from 'node:test';
import assert from 'node:assert/strict';
import { planChecklist, compareVersions } from '../src/modules/cqi/checklist.js';

const future = `${new Date().getUTCFullYear() + 1}-06-30`;

const goodObjective = {
  id: 'o1',
  statement: 'Increase viral load suppression among adults on ART',
  baseline: '72.0000',
  target: '90.0000',
  unit: 'Percent',
  target_date: future,
  feasibility_evidence: 'Sample transport is in place',
  relevance_rationale: 'National 95-95-95 target'
};
const goodAction = { id: 'a1', objective_id: 'o1', title: 'Audit VL register', assigned_to: 'u1', due_date: future };
const plan = { description: 'Only 72% of adults on ART were suppressed last quarter.' };

test('complete plan passes every check', () => {
  const result = planChecklist(plan, [goodObjective], [goodAction]);
  assert.equal(result.ready, true);
  assert.equal(result.passed, 5);
});

test('empty plan fails only the problem statement and objective checks', () => {
  const result = planChecklist({ description: '' }, [], []);
  assert.equal(result.ready, false);
  const failed = result.checks.filter((c) => !c.ok).map((c) => c.key);
  assert.deepEqual(failed, ['problem_statement', 'has_objective']);
  assert.equal(result.checks.find((c) => c.key === 'objectives_smart').ok, true);
});

test('names the objective that needs a baseline, using screen order', () => {
  const second = { ...goodObjective, id: 'o2', baseline: null };
  const result = planChecklist(plan, [goodObjective, second], [goodAction, { ...goodAction, id: 'a2', objective_id: 'o2' }]);
  const smart = result.checks.find((c) => c.key === 'objectives_smart');
  assert.equal(smart.ok, false);
  assert.match(smart.issues[0], /^Objective 2: add a baseline, target and unit/);
});

test('flags objectives without activities and activities without owner or due date', () => {
  const second = { ...goodObjective, id: 'o2' };
  const loose = { id: 'a2', objective_id: 'o1', title: 'Phone reminders', assigned_to: null, due_date: null };
  const result = planChecklist(plan, [goodObjective, second], [goodAction, loose]);
  assert.deepEqual(result.checks.find((c) => c.key === 'objectives_have_activities').issues, ['Objective 2 has no activity']);
  assert.deepEqual(result.checks.find((c) => c.key === 'activities_complete').issues, ['"Phone reminders": add an owner and a due date']);
  assert.equal(result.passed, 3);
});

test('objectives with no activities at all asks for an activity', () => {
  const result = planChecklist(plan, [goodObjective], []);
  assert.deepEqual(result.checks.find((c) => c.key === 'objectives_have_activities').issues, ['Add at least one activity']);
});

test('compareVersions describes what changed between submissions', () => {
  const v1 = {
    plan: { title: 'VL plan', description: 'Gap' },
    objectives: [{ ...goodObjective, baseline: null }],
    actions: [{ ...goodAction, assigned_to: null }, { id: 'a9', title: 'Old idea', objective_id: 'o1' }]
  };
  const v2 = {
    plan: { title: 'VL plan', description: 'Gap' },
    objectives: [goodObjective],
    actions: [goodAction, { id: 'a3', title: 'Phone reminders', objective_id: 'o1' }]
  };
  assert.deepEqual(compareVersions(v1, v2), [
    'Objective 1: baseline added (was empty, now 72).',
    'Activity "Audit VL register": responsible person added.',
    'Activity "Phone reminders" added.',
    'Activity "Old idea" removed.'
  ]);
});

test('compareVersions treats equal numbers as unchanged and handles a missing version', () => {
  const v = { plan: {}, objectives: [{ ...goodObjective, baseline: 72 }], actions: [] };
  assert.deepEqual(compareVersions(v, { ...v, objectives: [{ ...goodObjective, baseline: '72.0000' }] }), []);
  assert.deepEqual(compareVersions(null, v), []);
});

test('compareVersions reads old timestamp snapshots as the same local day', () => {
  const midnight = new Date(2027, 5, 30);
  const v1 = { plan: {}, objectives: [{ ...goodObjective, target_date: midnight.toISOString() }], actions: [] };
  const v2 = { plan: {}, objectives: [{ ...goodObjective, target_date: '2027-06-30' }], actions: [] };
  assert.deepEqual(compareVersions(v1, v2), []);
});
