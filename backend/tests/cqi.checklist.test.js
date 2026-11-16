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
  relevance_rationale: 'National 95-95-95 target',
  has_baseline: true
};
const goodAction = {
  id: 'a1', objective_id: 'o1', title: 'Audit VL register', assigned_to: 'u1', due_date: future,
  expected_output: 'Audited register', root_cause_ids: ['rc1']
};
const plan = { description: 'Only 72% of adults on ART were suppressed last quarter.', gap_source: 'self_assessment' };
const causes = [
  { id: 'rc1', category: 'processes', statement: 'Unsuppressed clients are not line-listed', is_priority: true },
  { id: 'rc2', category: 'clients_community', statement: 'Pill burden', is_priority: false }
];

test('complete plan passes every check', () => {
  const result = planChecklist(plan, [goodObjective], [goodAction], causes);
  assert.equal(result.ready, true);
  assert.equal(result.passed, 9);
  assert.equal(result.total, 9);
});

test('an objective without recorded baseline numbers is named', () => {
  const second = { ...goodObjective, id: 'o2', has_baseline: false };
  const result = planChecklist(plan, [goodObjective, second], [goodAction, { ...goodAction, id: 'a2', objective_id: 'o2' }], causes);
  assert.deepEqual(result.checks.find((c) => c.key === 'baselines_recorded').issues, [
    'Objective 2: enter the baseline count and where it came from on the SMART Objectives tab'
  ]);
  assert.equal(result.ready, false);
});

test('empty plan passes no check: nothing to check is not a pass', () => {
  const result = planChecklist({ description: '' }, [], [], []);
  assert.equal(result.ready, false);
  assert.equal(result.passed, 0);
  assert.deepEqual(result.checks.find((c) => c.key === 'objectives_smart').issues, ['Add a SMART objective first']);
  assert.deepEqual(result.checks.find((c) => c.key === 'activities_complete').issues, ['Add an activity first']);
  assert.deepEqual(result.checks.find((c) => c.key === 'has_priority_cause').issues, ['List the root causes on the Root Causes tab']);
});

test('causes listed but none ticked asks for priority causes', () => {
  const result = planChecklist(plan, [goodObjective], [goodAction], [{ ...causes[0], is_priority: false }]);
  assert.deepEqual(result.checks.find((c) => c.key === 'has_priority_cause').issues, ['Tick Priority on the causes your team will work on']);
});

test('names each priority cause with no activity, using its RC number', () => {
  const third = { id: 'rc3', category: 'tools_supplies', statement: 'Sample bottles run out', is_priority: true };
  const result = planChecklist(plan, [goodObjective], [goodAction], [...causes, third]);
  assert.deepEqual(result.checks.find((c) => c.key === 'causes_have_activities').issues, ['RC3 Sample bottles run out has no activity']);
  assert.equal(result.ready, false);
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
  const result = planChecklist(plan, [goodObjective, second], [goodAction, loose], causes);
  assert.deepEqual(result.checks.find((c) => c.key === 'objectives_have_activities').issues, ['Objective 2 has no activity']);
  assert.deepEqual(result.checks.find((c) => c.key === 'activities_complete').issues, [
    '"Phone reminders": add a responsible person, a due date and an expected output'
  ]);
  assert.equal(result.passed, 7);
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

test('compareVersions describes root cause changes', () => {
  const base = { plan: {}, objectives: [], actions: [{ ...goodAction, root_cause_ids: ['rc1'] }] };
  const v1 = { ...base, root_causes: causes };
  const v2 = {
    ...base,
    root_causes: [
      { ...causes[0], statement: 'Unsuppressed clients are not line-listed weekly' },
      { ...causes[1], is_priority: true },
      { id: 'rc4', category: 'tools_supplies', statement: 'Reagents run out', is_priority: true }
    ],
    actions: [{ ...goodAction, root_cause_ids: ['rc1', 'rc4'], expected_output: 'Weekly line list' }]
  };
  assert.deepEqual(compareVersions(v1, v2), [
    'Root cause "Unsuppressed clients are not line-listed" reworded to "Unsuppressed clients are not line-listed weekly".',
    'Root cause "Pill burden" marked as priority.',
    'Root cause added under Tools, supplies and equipment: "Reagents run out" (priority).',
    'Activity "Audit VL register": expected output changed.',
    'Activity "Audit VL register" now addresses different root causes.'
  ]);
});

test('compareVersions does not report cause links against a version from before root causes', () => {
  const v1 = { plan: {}, objectives: [], actions: [{ ...goodAction, root_cause_ids: undefined }] };
  const v2 = { plan: {}, objectives: [], actions: [goodAction], root_causes: causes };
  assert.deepEqual(compareVersions(v1, v2), [
    'Root cause added under Processes and methods: "Unsuppressed clients are not line-listed" (priority).',
    'Root cause added under Clients and community: "Pill burden".'
  ]);
});

test('a new plan with only its problem statement and gap source passes 2 of 9', () => {
  const result = planChecklist(plan, [], [], []);
  assert.equal(result.passed, 2);
  assert.deepEqual(result.checks.filter((c) => c.ok).map((c) => c.key), ['problem_statement', 'gap_source']);
  assert.deepEqual(result.checks.find((c) => c.key === 'causes_have_activities').issues,
    ['Mark the priority root causes first, then link an activity to each']);
});
