import test from 'node:test';
import assert from 'node:assert/strict';
import { templateContentSchema, publishProblems, planRowsFromTemplate, templateCounts, endOfWeek } from '../src/modules/cqi/templates.js';

const content = {
  summary: 'For facilities where too few adults on ART are virally suppressed.',
  suggested_title: 'Improve viral load suppression among adults on ART',
  problem_prompt: 'What share of adults on ART had a suppressed result last quarter?',
  objectives: [
    { key: 'o1', statement: 'Increase viral load suppression among adults on ART', unit: 'Percent', relevance_rationale: 'Suppression stops transmission.' },
    { key: 'o2', statement: 'Increase viral load testing coverage among adults on ART' }
  ],
  activities: [
    { title: 'Run enhanced adherence counselling', objective_key: 'o1' },
    { title: 'Track samples to the lab weekly', description: 'Use the sample log.', objective_key: 'o2' },
    { title: 'Monthly CQI team meeting' }
  ]
};

test('valid content gets defaults filled in', () => {
  const parsed = templateContentSchema.parse(content);
  assert.equal(parsed.objectives[1].unit, 'Percent');
  assert.equal(parsed.objectives[1].guidance, '');
  assert.equal(parsed.activities[2].objective_key, null);
});

test('rejects an activity pointing to a missing objective, and duplicate keys', () => {
  const bad = templateContentSchema.safeParse({ ...content, activities: [{ title: 'Orphan task', objective_key: 'o9' }] });
  assert.equal(bad.success, false);
  assert.match(JSON.stringify(bad.error.issues), /does not exist/);
  const dup = templateContentSchema.safeParse({ ...content, objectives: [content.objectives[0], { ...content.objectives[1], key: 'o1' }] });
  assert.equal(dup.success, false);
});

test('a complete template can be published; gaps are named', () => {
  assert.deepEqual(publishProblems(templateContentSchema.parse(content)), []);
  const thin = templateContentSchema.parse({ objectives: [{ key: 'o1', statement: 'Increase something useful' }] });
  assert.deepEqual(publishProblems(thin), [
    'Add a short summary so focal persons know when to use this template.',
    'Objective 1 has no suggested activity.'
  ]);
  assert.deepEqual(publishProblems(templateContentSchema.parse({})), [
    'Add a short summary so focal persons know when to use this template.',
    'Add at least one suggested objective.'
  ]);
});

test('plan rows copy wording and links but no facility facts', () => {
  const rows = planRowsFromTemplate(content);
  assert.equal(rows.objectives.length, 2);
  assert.deepEqual(Object.keys(rows.objectives[0]).sort(), [
    'data_source', 'denominator_definition', 'key', 'numerator_definition', 'relevance_rationale', 'statement', 'target', 'target_date', 'unit'
  ]);
  assert.equal('baseline' in rows.objectives[0], false, 'the baseline is always the facility\u2019s own');
  assert.equal(rows.objectives[1].relevance_rationale, null);
  assert.deepEqual(rows.activities.map((a) => a.objective_key), ['o1', 'o2', null]);
  assert.equal(rows.activities[1].description, 'Use the sample log.');
});

test('counts', () => {
  assert.deepEqual(templateCounts(content), { causes: 0, objectives: 2, activities: 3 });
  assert.deepEqual(templateCounts('not content'), { causes: 0, objectives: 0, activities: 0 });
});

test('template causes: activities must point to causes that exist, and copy to plan rows', () => {
  const withCauses = {
    ...content,
    causes: [{ key: 'c1', category: 'processes', statement: 'Due list not printed' }],
    activities: content.activities.map((a, i) => ({ ...a, cause_keys: i === 0 ? ['c1'] : [], expected_output: 'Output', frequency: 'weekly' }))
  };
  const rows = planRowsFromTemplate(withCauses);
  assert.deepEqual(rows.causes, [{ key: 'c1', category: 'processes', statement: 'Due list not printed' }]);
  assert.deepEqual(rows.activities[0].cause_keys, ['c1']);
  assert.equal(rows.activities[0].frequency, 'weekly');
  assert.equal(templateCounts(withCauses).causes, 1);

  const broken = { ...withCauses, activities: [{ ...withCauses.activities[0], cause_keys: ['c9'] }] };
  const parsed = templateContentSchema.safeParse(broken);
  assert.equal(parsed.success, false);
  assert.match(JSON.stringify(parsed.error.issues), /points to cause \\"c9\\"/);

  const badCategory = { ...withCauses, causes: [{ key: 'c1', category: 'weather', statement: 'Rain' }] };
  assert.equal(templateContentSchema.safeParse(badCategory).success, false);
});

test('ready-made template: target, due dates and owner hints come from the start date and weeks', () => {
  const ready = {
    ...content,
    duration_weeks: 6,
    objectives: [
      { ...content.objectives[0], numerator: 'Clients suppressed', denominator: 'Clients with a result', data_source: 'EMR', measure_frequency: 'monthly', target: 95 },
      content.objectives[1]
    ],
    activities: [
      { title: 'Line list', objective_key: 'o1', week_from: 1, week_to: 1, suggested_owner: 'Data officer' },
      { title: 'Follow up', objective_key: 'o2', week_from: 2, week_to: 6 },
      { title: 'No weeks given' }
    ],
    pdsa_ideas: [{ title: 'Warm handover', plan: 'Try it', study: 'Count', act: 'Keep' }],
    safeguards: 'Testing stays voluntary.'
  };
  const rows = planRowsFromTemplate(ready, { startDate: '2026-12-14' });
  assert.equal(rows.objectives[0].target, 95);
  assert.equal(rows.objectives[0].target_date, '2027-01-24', 'end of week 6');
  assert.equal(rows.objectives[0].numerator_definition, 'Clients suppressed');
  assert.equal(rows.objectives[1].target, null);
  assert.equal(rows.objectives[1].target_date, null, 'no target, no target date');
  assert.deepEqual(rows.activities.map((a) => a.due_date), ['2026-12-20', '2027-01-24', null]);
  assert.equal(rows.activities[0].suggested_owner, 'Data officer');

  // Without a start date nothing is dated.
  const undated = planRowsFromTemplate(ready);
  assert.equal(undated.activities[0].due_date, null);
  assert.equal(undated.objectives[0].target_date, null);

  assert.equal(endOfWeek('2026-12-14', 1), '2026-12-20');

  const late = templateContentSchema.safeParse({ ...ready, activities: [{ title: 'Too late', week_from: 5, week_to: 8 }] });
  assert.equal(late.success, false);
  assert.match(JSON.stringify(late.error.issues), /ends after the plan/);
  const backwards = templateContentSchema.safeParse({ ...ready, activities: [{ title: 'Backwards', week_from: 3, week_to: 2 }] });
  assert.equal(backwards.success, false);
});
