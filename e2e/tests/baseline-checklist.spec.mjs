// Corrections 1, 2, 9 and 10: the baseline is entered once, with its
// objective; a future baseline period is refused; the submit checklist
// ticks only checks that have something to check.
import { test, expect } from '@playwright/test';
import { db, signIn } from '../lib/session.mjs';
import { PEOPLE } from '../lib/people.mjs';

const year = new Date().getFullYear();
const baselineRow = (ref) => db.one(
  `SELECT o.baseline::float8 AS b, r.value::float8 AS v, r.numerator::float8 AS n, r.status
   FROM cqi_objectives o JOIN objective_results r ON r.objective_id = o.id AND r.kind = 'baseline'
   JOIN cqi_plans p ON p.id = o.plan_id WHERE p.reference_no = $1`, [ref]);
const meAlerts = (ref) => db.one(
  `SELECT count(*)::int AS n FROM notifications WHERE user_id = $1 AND title LIKE $2`, [PEOPLE.me.id, `%${ref}%`]);

test('baseline on the objective form, checked by M&E, and an honest checklist', async ({ browser }) => {
  const focalCtx = await browser.newContext();
  await signIn(focalCtx, 'focal');
  const f = await focalCtx.newPage();

  // A new plan with only its problem and gap source passes 2 of 9 checks.
  await f.goto('/plans/new');
  await f.getByText('Start from a blank plan').click();
  const facility = f.locator('select[required]').first();
  const options = await facility.locator('option').allTextContents();
  await facility.selectOption({ label: options.find((o) => /Luke/.test(o)) });
  await f.getByLabel('Plan title').fill(`Improve viral load sample collection (checklist test ${Date.now()})`);
  await f.getByLabel(/Problem statement/).fill('In the July to September quarter, only 124 of 200 ART clients due for a viral load test (62%) had a sample collected.');
  await f.getByLabel('How was this gap found?').selectOption('dqa');
  await f.getByRole('button', { name: 'Create draft plan' }).click();
  await expect(f.getByText('2 of 9 checks passed')).toBeVisible();
  await expect(f.getByText('Add a SMART objective first').first()).toBeVisible();
  await expect(f.getByText('Add an activity first')).toBeVisible();
  const ref = (await db.one('SELECT reference_no FROM cqi_plans ORDER BY created_at DESC LIMIT 1')).reference_no;

  // The objective form works out the baseline from the count.
  await f.goto(`/plans/${ref}/objectives`);
  await f.getByRole('button', { name: 'Add objective' }).click();
  const form = f.getByRole('form', { name: 'New objective' });
  await form.getByLabel('Objective statement').fill(`Increase viral load sample collection among eligible ART clients from 62% to 90% by 31 December ${year + 1}.`);
  await form.getByLabel('Target', { exact: true }).fill('90');
  await form.getByLabel('Target date').fill(`${year + 1}-12-31`);
  await form.getByLabel('Why it is achievable').fill('The facility reached 85% last year with daily due lists.');
  await form.getByLabel('Why it matters').fill('Clients without a viral load result cannot be confirmed as suppressed.');
  await expect(form.getByText('Filled in below')).toBeVisible();
  await form.getByLabel('Count').fill('124');
  await form.getByLabel('Total').fill('200');
  await expect(form.getByText('Baseline = 62%')).toBeVisible();
  await form.getByLabel('Where did the numbers come from?').fill('VL register');

  // A baseline period that ends in the future is refused.
  await form.getByLabel('Period from').fill(`${year - 1}-10-01`);
  await form.getByLabel('to', { exact: true }).fill(`${year + 1}-03-31`);
  await form.getByRole('button', { name: 'Save objective' }).click();
  await expect(form.getByText(/must end on or before today/)).toBeVisible();

  await form.getByLabel('Period from').fill(`${year - 1}-07-01`);
  await form.getByLabel('to', { exact: true }).fill(`${year - 1}-09-30`);
  await form.getByRole('button', { name: 'Save objective' }).click();
  await expect(f.getByText('Objective added.')).toBeVisible();
  await expect(f.getByText(/Baseline from 124 of 200, .* \(VL register\), waiting for M&E/)).toBeVisible();
  expect(await baselineRow(ref)).toEqual({ b: 62, v: 62, n: 124, status: 'submitted' });
  expect((await meAlerts(ref)).n).toBe(1);

  // Editing the count changes both numbers; still one record.
  await f.getByRole('button', { name: 'Edit objective 1' }).click();
  let edit = f.getByRole('form', { name: 'Edit objective' });
  await expect(edit.getByText('Waiting for an M&E Officer to verify it.')).toBeVisible();
  await edit.getByLabel('Count').fill('130');
  await edit.getByRole('button', { name: 'Save changes' }).click();
  await expect(f.getByText('Objective updated.')).toBeVisible();
  const changed = await baselineRow(ref);
  expect([changed.b, changed.v]).toEqual([65, 65]);

  // While the plan is a draft, the Focal Person has no Results or Progress tab: the baseline lives on the objective.
  await expect(f.getByRole('link', { name: /^1 Root Causes/ })).toBeVisible();
  await expect(f.getByRole('link', { name: /^Results/ })).toHaveCount(0);
  await expect(f.getByRole('link', { name: /^Progress/ })).toHaveCount(0);
  await f.goto(`/plans/${ref}/results`);
  await expect(f.getByText('Results open once the plan is submitted.', { exact: false })).toBeVisible();

  // M&E returns it; the comment shows on the objective form; the correction goes back to M&E.
  const meCtx = await browser.newContext();
  await signIn(meCtx, 'me');
  const m = await meCtx.newPage();
  await m.goto(`/plans/${ref}/results`);
  await m.getByRole('button', { name: 'Return' }).first().click();
  await m.getByLabel('What should the facility check or correct?').fill('Please check the register count.');
  await m.getByRole('button', { name: 'Return to the facility' }).click();
  await expect.poll(async () => (await baselineRow(ref)).status).toBe('returned');

  await f.goto(`/plans/${ref}/objectives`);
  await f.getByRole('button', { name: 'Edit objective 1' }).click();
  edit = f.getByRole('form', { name: 'Edit objective' });
  await expect(edit.getByText('M&E said: Please check the register count.')).toBeVisible();
  await edit.getByLabel('Count').fill('124');
  await edit.getByRole('button', { name: 'Save changes' }).click();
  await expect(f.getByText('Objective updated.')).toBeVisible();
  expect((await baselineRow(ref)).status).toBe('submitted');
  expect((await meAlerts(ref)).n).toBe(2);

  // Once verified, the baseline fields lock; other fields still save.
  await m.reload();
  await m.getByRole('button', { name: 'Verify' }).first().click();
  await expect.poll(async () => (await baselineRow(ref)).status).toBe('verified');
  await f.reload();
  await f.getByRole('button', { name: 'Edit objective 1' }).click();
  edit = f.getByRole('form', { name: 'Edit objective' });
  await expect(edit.getByText('Verified by M&E. It can no longer be changed.')).toBeVisible();
  await expect(edit.getByLabel('Count')).toBeDisabled();
  await edit.getByLabel('Why it matters').fill('Clients without a viral load result cannot be confirmed as suppressed, so treatment cannot be adjusted.');
  await edit.getByRole('button', { name: 'Save changes' }).click();
  await expect(f.getByText('Objective updated.')).toBeVisible();

  await f.goto(`/plans/${ref}/overview`);
  await expect(f.getByText('Add at least one activity')).toBeVisible();
});
