// Recommendations on a plan's Overview tab: the Focal Person answers them
// there; a supervisor follows them and can make a new one about the plan.
import { test, expect } from '@playwright/test';
import { apiAs, db, signIn } from '../lib/session.mjs';
import { PEOPLE, PLACES } from '../lib/people.mjs';
import { createApprovedPlan } from '../lib/plans.mjs';

const nextMonth = () => {
  const d = new Date(); d.setDate(d.getDate() + 20);
  return d.toISOString().slice(0, 10);
};
const statusOf = (id) => db.one('SELECT status FROM recommendations WHERE id = $1', [id]);

test('the Focal Person answers recommendations on the Overview; a supervisor adds one', async ({ browser }) => {
  const plan = await createApprovedPlan();
  const coordinator = await apiAs('coordinator');
  const me = await apiAs('me');
  const focal = await apiAs('focal');
  const r1 = (await coordinator.ok('POST', '/recommendations', {
    target_type: 'plan', plan_id: plan.id, title: 'Add a Saturday sample collection session',
    body: 'Clients who miss Tuesday clinic have no other day. Try one Saturday a month.', due_date: nextMonth()
  })).recommendation;
  const r2 = (await me.ok('POST', '/recommendations', {
    target_type: 'plan', plan_id: plan.id, title: 'Check the VL register against the EMR monthly',
    body: 'The register and the EMR differ for October. Reconcile them before reporting.'
  })).recommendation;
  await focal.ok('POST', `/recommendations/${r2.id}/acknowledge`, {});
  // One for the whole facility, counted at the bottom of the card.
  await coordinator.ok('POST', '/recommendations', {
    target_type: 'facility', facility_id: PLACES.stLukes.id, title: 'Hold a monthly CQI team meeting',
    body: 'Meet once a month to review all open CQI plans at the facility.'
  });

  const fctx = await browser.newContext();
  await signIn(fctx, 'focal');
  const f = await fctx.newPage();
  await f.goto(`/plans/${plan.ref}/overview`);
  const card = f.getByRole('region', { name: 'Recommendations for this plan' });
  await expect(card).toBeVisible();
  await expect(f.getByRole('link', { name: /Overview/ })).toContainText('1');
  await expect(f.getByText(/1 recommendation is waiting for your reply\. Reply by/)).toBeVisible();
  await expect(card.getByText(/From State Coordinator AK \(test\), State CQI Coordinator/)).toBeVisible();
  await expect(card.getByText(/still open\./)).toBeVisible();
  await f.screenshot({ path: 'test-results/recs-focal.png', fullPage: true });

  // Acknowledge, reply, and mark the other one addressed.
  const item1 = card.getByRole('listitem').filter({ hasText: r1.title });
  await item1.getByRole('button', { name: 'Acknowledge' }).click();
  await expect(card.getByText('Acknowledged. The author has been told.')).toBeVisible();
  expect((await statusOf(r1.id)).status).toBe('acknowledged');
  await expect(f.getByText(/waiting for your reply/)).toHaveCount(0);
  await item1.getByRole('button', { name: 'Reply' }).click();
  await item1.getByLabel('Your reply').fill('We will start on the first Saturday of December.');
  await item1.getByRole('button', { name: 'Send reply' }).click();
  await expect(card.getByText('Reply sent.')).toBeVisible();
  await expect(item1.getByText('We will start on the first Saturday of December.')).toBeVisible();

  const item2 = card.getByRole('listitem').filter({ hasText: r2.title });
  await item2.getByRole('button', { name: 'Mark addressed' }).click();
  await item2.getByLabel('What was done').fill('Reconciled on 28 November; the register now matches.');
  await item2.getByRole('button', { name: 'Mark addressed' }).click();
  await expect(card.getByText('Marked addressed. The author has been told.')).toBeVisible();
  expect((await statusOf(r2.id)).status).toBe('addressed');
  await expect(card.getByText('Show 1 closed recommendation')).toBeVisible();
  const told = await db.one(
    `SELECT count(*)::int AS n FROM notifications WHERE user_id = $1 AND event_code = 'recommendation.addressed'`, [PEOPLE.me.id]);
  expect(told.n).toBeGreaterThan(0);

  // The LGA Supervisor follows them read-only and makes a new one about the plan.
  const lctx = await browser.newContext();
  await signIn(lctx, 'lga');
  const l = await lctx.newPage();
  await l.goto(`/plans/${plan.ref}/overview`);
  await l.screenshot({ path: 'test-results/recs-lga.png', fullPage: true });
  const lcard = l.getByRole('region', { name: 'Recommendations for this plan' });
  await expect(lcard.getByText('The Facility Focal Person answers these. You can follow them here.')).toBeVisible();
  await expect(lcard.getByRole('button', { name: 'Acknowledge' })).toHaveCount(0);
  await expect(lcard.getByRole('link', { name: 'Open' }).first()).toBeVisible();
  await lcard.getByRole('button', { name: 'Make a recommendation about this plan' }).click();
  const form = l.getByRole('form', { name: 'New recommendation about this plan' });
  await form.getByLabel('Title').fill('Share the due list with the pharmacy');
  await form.getByLabel('What should the facility do, and why?').fill('Pharmacy staff see clients at refill and can send them for samples.');
  await form.getByRole('button', { name: 'Send recommendation' }).click();
  await expect(lcard.getByText('Recommendation sent. The Facility Focal Person has been told.')).toBeVisible();
  await expect(lcard.getByText('Share the due list with the pharmacy')).toBeVisible();
  const focalTold = await db.one(
    `SELECT count(*)::int AS n FROM notifications WHERE user_id = $1 AND (title LIKE '%Share the due list%' OR body LIKE '%Share the due list%')`,
    [PEOPLE.focal.id]);
  expect(focalTold.n).toBeGreaterThan(0);

  // Back as the Focal Person: the new one waits for a reply.
  await f.reload();
  await expect(f.getByText(/1 recommendation is waiting for your reply/)).toBeVisible();
});

test('a plan started from a recommendation shows where it came from', async ({ browser }) => {
  const lga = await apiAs('lga');
  const rec = (await lga.ok('POST', '/recommendations', {
    target_type: 'facility', facility_id: PLACES.stLukes.id, kind: 'start_project',
    title: 'Start a CQI project on viral load sample collection',
    body: 'The DQA found 62% sample collection. Please start a CQI project on it.'
  })).recommendation;
  const focal = await apiAs('focal');
  const plan = await focal.ok('POST', '/cqi/plans', {
    facility_id: PLACES.stLukes.id, title: `VL collection from a recommendation ${Date.now()}`,
    description: 'Started from the LGA recommendation after the DQA.', recommendation_id: rec.id
  });
  const ctx = await browser.newContext();
  await signIn(ctx, 'focal');
  const page = await ctx.newPage();
  await page.goto(`/plans/${plan.reference_no}/overview`);
  const card = page.getByRole('region', { name: 'Recommendations for this plan' });
  await expect(card.getByText(/This plan started from/)).toContainText(rec.title);
  await expect(card.getByText('Plan started from it')).toBeVisible();
  await expect(card.getByRole('link', { name: 'Read it' })).toHaveAttribute('href', `/recommendations?open=${rec.id}`);
});
