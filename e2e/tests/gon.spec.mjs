// The GON Administrator's view (agreed 16 November 2026): read-only access to
// every plan in their state that reached GON review, a dashboard section, and
// team members told about their activities only once a plan is approved.
import { test, expect } from '@playwright/test';
import { apiAs, db, signIn } from '../lib/session.mjs';
import { PEOPLE } from '../lib/people.mjs';
import { createApprovedPlan, createDraftPlan } from '../lib/plans.mjs';

const assignedNotices = (ref) => db.one(
  `SELECT count(*)::int AS n FROM notifications WHERE user_id = $1 AND event_code = 'cqi.action.assigned' AND title LIKE $2`,
  [PEOPLE.team.id, `%${ref}%`]);

test('team members hear about their activities when the plan is approved, not before', async () => {
  const draft = await createDraftPlan();
  expect((await assignedNotices(draft.ref)).n).toBe(0);
  const approved = await createApprovedPlan();
  const notice = await db.one(
    `SELECT title, body, link_path FROM notifications WHERE user_id = $1 AND event_code = 'cqi.action.assigned' AND title LIKE $2`,
    [PEOPLE.team.id, `%${approved.ref}%`]);
  expect(notice.title).toBe(`Plan approved: ${approved.ref}`);
  expect(notice.body).toContain('You can now report progress on "Print a list of clients due for viral load each morning"');
  expect(notice.link_path).toBe(`/plans/${approved.ref}/progress`);
});

test('GON sees plans that reached GON review, read-only, with a dashboard section', async ({ browser }) => {
  const approved = await createApprovedPlan();
  // A plan still at LGA review: GON must not see it.
  const early = await createDraftPlan();
  await early.focal.ok('POST', `/cqi/plans/${early.id}/submit`);
  // A plan waiting for GON now.
  const waiting = await createDraftPlan();
  await waiting.focal.ok('POST', `/cqi/plans/${waiting.id}/submit`);
  for (const who of ['lga', 'coordinator']) await (await apiAs(who)).ok('POST', `/cqi/plans/${waiting.id}/decision`, { action: 'approve' });

  const gon = await apiAs('gon');
  expect((await gon.call('GET', `/cqi/plans/${approved.id}`)).status).toBe(200);
  expect((await gon.call('GET', `/cqi/plans/${waiting.id}`)).status).toBe(200);
  expect((await gon.call('GET', `/cqi/plans/${early.id}`)).status).toBe(403);
  // GON of another state sees none of them.
  const gonCr = await apiAs('gonCr');
  expect((await gonCr.call('GET', `/cqi/plans/${approved.id}`)).status).toBe(403);

  const ctx = await browser.newContext();
  await signIn(ctx, 'gon');
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));

  // Dashboard section.
  await page.goto('/dashboard');
  const section = page.getByRole('region', { name: 'GON final approval' });
  await expect(section).toBeVisible();
  await expect(section.getByText('Waiting for your approval')).toBeVisible();
  await expect(section.getByText(/approved · \d+ returned · \d+ not approved/)).toBeVisible();
  await expect(section.getByRole('link', { name: approved.ref })).toBeVisible();
  await expect(section.getByText(early.ref)).toHaveCount(0);

  // Plans list: approved and waiting plans, not the early one.
  await page.goto('/plans');
  await expect(page.getByText(approved.ref).first()).toBeVisible();
  await expect(page.getByText(waiting.ref).first()).toBeVisible();
  await expect(page.getByText(early.ref)).toHaveCount(0);

  // An approved plan opens read-only, results included.
  await page.goto(`/plans/${approved.ref}/progress`);
  await expect(page.getByText('All activities')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Update progress' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Change status/ })).toHaveCount(0);
  await page.goto(`/plans/${approved.ref}/results`);
  await expect(page.getByRole('article', { name: 'Objective 1' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Verify|Add a monthly result/ })).toHaveCount(0);
  expect(errors, errors.join(' | ')).toEqual([]);
});
