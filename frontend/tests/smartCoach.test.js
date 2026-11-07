import test from 'node:test';
import assert from 'node:assert/strict';
import { coachObjective, looksLikeGibberish } from '../src/lib/smartCoach.js';

const today = new Date('2026-11-07T10:00:00');
const good = {
  statement: 'Increase ART refill appointment adherence among adults on ART from 58% to 75% by 31 March 2027',
  baseline: '58',
  target: '75',
  unit: 'Percent',
  target_date: '2027-03-31',
  feasibility_evidence: 'Two adherence counsellors and SMS reminders are already in place.',
  relevance_rationale: 'Missed refills lead to treatment interruption and unsuppressed viral load.'
};
const coach = (changes = {}, planTitle = 'Improving ART Appointment Adherence') =>
  coachObjective({ ...good, ...changes }, { planTitle, today });
const texts = (result) => Object.values(result.criteria).flatMap((c) => c.notes.map((n) => `${n.level}: ${n.text}`));

test('a good objective has no problems or suggestions', () => {
  const result = coach();
  assert.deepEqual(texts(result), []);
  assert.equal(result.score, 5);
  assert.equal(result.suggested_statement, null);
  assert.match(result.summary, /reads as SMART/);
});

test('catches a target that does not match the statement and suggests a fix', () => {
  const result = coach({ target: '80' });
  assert.equal(result.criteria.measurable.ok, false);
  assert.ok(texts(result).some((t) => t.includes("doesn't say 80%")));
  assert.equal(result.suggested_statement, 'Increase ART refill appointment adherence among adults on ART from 58% to 80% by 31 March 2027.');
});

test('catches "reduce" with a higher target', () => {
  const result = coach({
    statement: 'Reduce missed appointments among adults on ART from 30% to 10% by 31 March 2027',
    baseline: '30',
    target: '40'
  });
  assert.ok(texts(result).some((t) => t.startsWith('problem: The statement says reduce')));
});

test('real example from the pilot: gibberish relevance note is a problem', () => {
  const result = coach({
    statement: 'Increase ART Appointment Adherence from 71% to 91 % before December 2026',
    baseline: '71.0000',
    target: '91.0000',
    target_date: '2026-12-31',
    feasibility_evidence: 'There should be visible evidence that this improvement is achieve',
    relevance_rationale: 'hdfhjfdhjfdhfdjfwsbesiudfuiuifd'
  });
  assert.equal(result.criteria.relevant.ok, false);
  assert.equal(result.criteria.measurable.ok, true, '91 % with a space still matches');
  assert.equal(result.criteria.time_bound.ok, true, 'December 2026 matches 31 Dec 2026');
  assert.ok(texts(result).some((t) => t.includes('who benefits')));
  assert.ok(texts(result).some((t) => t.includes('20 points in about 2 months')));
});

test('vague wording with no numbers gets tips and a filled-in suggestion', () => {
  const result = coach({ statement: 'Improve appointment adherence at the facility this year' });
  const all = texts(result).join(' | ');
  assert.match(all, /need a number/);
  assert.match(all, /Put the numbers in the statement/);
  assert.match(all, /Put the date in the statement/);
  assert.equal(result.suggested_statement, 'Increase appointment adherence at the facility this year among [which clients] from 58% to 75% by 31 March 2027.');
});

test('flags an objective that does not fit the plan title', () => {
  const result = coach({}, 'Improve TB screening');
  assert.ok(texts(result).some((t) => t.includes('no key words with the plan title "Improve TB screening"')));
  assert.equal(result.criteria.relevant.ok, true, 'a tip, not a problem');
});

test('statement date different from the target date is a problem', () => {
  const result = coach({ statement: 'Increase ART refill appointment adherence among adults on ART from 58% to 75% by December 2026' });
  assert.equal(result.criteria.time_bound.ok, false);
});

test('past dates, equal values and out-of-range percentages are problems', () => {
  assert.equal(coach({ target_date: '2026-01-31' }).criteria.time_bound.ok, false);
  assert.equal(coach({ target: '58' }).criteria.measurable.ok, false);
  assert.equal(coach({ target: '120' }).criteria.measurable.ok, false);
});

test('very fast change and 100% targets get a tip', () => {
  const fast = coach({ statement: 'Increase ART refill appointment adherence among adults on ART from 20% to 90% by 31 December 2026', baseline: '20', target: '90', target_date: '2026-12-31' });
  assert.ok(texts(fast).some((t) => t.includes('70 points')));
  const full = coach({ statement: 'Increase ART refill appointment adherence among adults on ART from 58% to 100% by 31 March 2027', target: '100' });
  assert.ok(texts(full).some((t) => t.includes('95%')));
});

test('placeholders and short notes are caught', () => {
  assert.equal(coach({ feasibility_evidence: 'N/A' }).criteria.achievable.ok, true, 'rule passes, coach tips');
  assert.ok(texts(coach({ feasibility_evidence: 'N/A' })).some((t) => t.startsWith('tip: The "why it is achievable" note is very short')));
  assert.equal(coach({ feasibility_evidence: '' }).criteria.achievable.ok, false);
});

test('gibberish detector', () => {
  assert.equal(looksLikeGibberish('hdfhjfdhjfdhfdjfwsbesiudfuiuifd'), true);
  assert.equal(looksLikeGibberish('Missed refills lead to treatment interruption.'), false);
  assert.equal(looksLikeGibberish('Strengths: PMTCT, HTS and VL tracking'), false);
});
