// Corrections 7, 8, 11 and 12: undo verification, who hears about a completed
// plan, the reopen message, and the labelled closing note after a reopen.
import { test, expect } from '@playwright/test';
import { apiAs, db, signIn } from '../lib/session.mjs';
import { PEOPLE } from '../lib/people.mjs';
import { createApprovedPlan } from '../lib/plans.mjs';

const pad = (n) => String(n).padStart(2, '0');
const day = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

// An approved plan that is ready to complete except for verifying its endline.
async function nearlyDonePlan() {
  const plan = await createApprovedPlan();
  const focal = await apiAs('focal');
  const me = await apiAs('me');
  const now = new Date();
  const lastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const month = `${lastMonth.getFullYear()}-${pad(lastMonth.getMonth() + 1)}`;
  const monthly = (await focal.ok('POST', `/cqi/objectives/${plan.objectiveId}/results`, {
    kind: 'monthly', month, numerator: 70, denominator: 100, source_note: 'VL register'
  })).result;
  const endline = (await focal.ok('POST', `/cqi/objectives/${plan.objectiveId}/results`, {
    kind: 'endline', period_start: day(new Date(now.getFullYear(), now.getMonth(), 1)), period_end: day(now),
    numerator: 88, denominator: 100, source_note: 'VL register'
  })).result;
  const baseline = await db.one(`SELECT id FROM objective_results WHERE objective_id = $1 AND kind = 'baseline'`, [plan.objectiveId]);
  await me.ok('POST', `/cqi/results/${baseline.id}/verify`, {});
  await me.ok('POST', `/cqi/results/${monthly.id}/verify`, {});
  for (const a of [plan.teamTask, plan.focalTask]) {
    await focal.ok('PATCH', `/cqi/actions/${a.id}/status`, { status: 'completed' });
  }
  return { ...plan, endlineId: endline.id };
}

const endlineStatus = (id) => db.one('SELECT status, reviewed_by FROM objective_results WHERE id = $1', [id]);

test('undo verification, completion notices, reopen and complete again', async ({ browser }) => {
  const plan = await nearlyDonePlan();

  // M&E verifies the endline, then undoes it with a reason.
  const meCtx = await browser.newContext();
  await signIn(meCtx, 'me');
  const m = await meCtx.newPage();
  await m.goto(`/plans/${plan.ref}/results`);
  await m.getByRole('button', { name: 'Verify' }).click();
  await expect.poll(async () => (await endlineStatus(plan.endlineId)).status).toBe('verified');
  await m.reload();
  await expect(m.getByRole('button', { name: 'Undo verification' })).toHaveCount(3);
  await m.getByRole('button', { name: 'Undo verification' }).last().click();
  await m.getByRole('button', { name: 'Undo verification' }).last().click();
  await expect(m.getByText('Say why the verification is being undone (at least 10 characters).')).toBeVisible();
  await m.getByLabel('Why are you undoing the verification?').fill('I verified the wrong month by mistake');
  await m.getByRole('button', { name: 'Undo verification' }).last().click();
  await expect(m.getByText('Verification undone. The result is waiting for verification again.')).toBeVisible();
  expect(await endlineStatus(plan.endlineId)).toEqual({ status: 'submitted', reviewed_by: null });
  const audit = await db.one(`SELECT metadata FROM audit_logs WHERE event_code = 'cqi.result.unverified' AND entity_id = $1`, [plan.endlineId]);
  expect(audit.metadata.reason).toBe('I verified the wrong month by mistake');
  expect(audit.metadata).not.toHaveProperty('value');
  const told = await db.one(`SELECT body FROM notifications WHERE user_id = $1 AND event_code = 'cqi.result.unverified' ORDER BY created_at DESC LIMIT 1`, [PEOPLE.focal.id]);
  expect(told.body).toContain('wrong month');

  // The Verified list on the Verification page also offers it.
  await m.goto('/verification');
  await m.getByRole('tab', { name: /^Verified/ }).click();
  await expect(m.getByRole('button', { name: 'Undo verification' }).first()).toBeVisible();

  await m.goto(`/plans/${plan.ref}/results`);
  await m.getByRole('button', { name: 'Verify' }).click();
  await expect.poll(async () => (await endlineStatus(plan.endlineId)).status).toBe('verified');

  // Complete the plan; check who is told.
  const before = new Date();
  const focalCtx = await browser.newContext();
  await signIn(focalCtx, 'focal');
  const f = await focalCtx.newPage();
  await f.goto(`/plans/${plan.ref}/overview`);
  await f.getByRole('button', { name: 'Complete this plan' }).click();
  await f.getByLabel('Closing note').fill('Daily due lists raised collection from 62% to 88%. We will keep the daily list.');
  await f.getByRole('button', { name: 'Complete the plan' }).click();
  await expect(f.getByText('Plan completed')).toBeVisible();
  const names = (await db.query(
    `SELECT u.full_name FROM notifications n JOIN users u ON u.id = n.user_id
     WHERE n.event_code = 'cqi.plan.completed' AND n.created_at >= $1 AND n.title LIKE $2`, [before, `%${plan.ref}%`]
  )).map((r) => r.full_name);
  for (const who of ['lga', 'coordinator', 'gon', 'me', 'team']) expect(names).toContain(PEOPLE[who].name);
  for (const who of ['focal', 'gonCr', 'admin']) expect(names).not.toContain(PEOPLE[who].name);

  // No undo once completed.
  await m.reload();
  await expect(m.getByText(/Verified/).first()).toBeVisible();
  await expect(m.getByRole('button', { name: 'Undo verification' })).toHaveCount(0);

  // Only the State CQI Coordinator or Super Administrator can reopen; the message says so.
  const gon = await apiAs('gon');
  const refused = await gon.call('POST', `/cqi/plans/${plan.id}/reopen`, { reason: 'Trying as GON administrator' });
  expect(refused.status).toBe(403);
  expect(refused.data.error).toBe('Only the State CQI Coordinator of this state or the Super Administrator can reopen a plan.');

  // The coordinator reopens; the earlier note is labelled with its date and the reason.
  const cCtx = await browser.newContext();
  await signIn(cCtx, 'coordinator');
  const c = await cCtx.newPage();
  await c.goto(`/plans/${plan.ref}/overview`);
  await c.getByRole('button', { name: 'Reopen this plan' }).click();
  await c.getByLabel('Why does this plan need reopening?').fill('The endline month needs to be checked again');
  await c.getByRole('button', { name: 'Reopen the plan' }).click();
  await expect(c.getByText('Reason: The endline month needs to be checked again')).toBeVisible();
  await f.reload();
  await expect(f.getByText('Reason: The endline month needs to be checked again')).toBeVisible();
  await expect(f.getByText(/Closing note from the earlier completion on \d+ \w+ \d{4}/)).toBeVisible();
  await expect(f.getByText('Completing the plan again replaces this note.')).toBeVisible();
  const reopened = await db.one(`SELECT body FROM notifications WHERE user_id = $1 AND event_code = 'cqi.plan.reopened' ORDER BY created_at DESC LIMIT 1`, [PEOPLE.focal.id]);
  expect(reopened.body.startsWith(`${PEOPLE.coordinator.name} reopened the plan`)).toBe(true);

  // Undo is possible again; completing again clears the reopen details.
  await m.reload();
  await expect(m.getByRole('button', { name: 'Undo verification' })).toHaveCount(3);
  await f.getByRole('button', { name: 'Complete this plan' }).click();
  await f.getByLabel('Closing note').fill('Rechecked the endline month; the 88% stands. Daily due list continues.');
  await f.getByRole('button', { name: 'Complete the plan' }).click();
  await expect(f.getByText('Plan completed')).toBeVisible();
  const p = await db.one('SELECT reopened_at, reopen_reason, previous_completed_at, closing_note FROM cqi_plans WHERE id = $1', [plan.id]);
  expect([p.reopened_at, p.reopen_reason, p.previous_completed_at]).toEqual([null, null, null]);
  expect(p.closing_note.startsWith('Rechecked')).toBe(true);
  await expect(f.getByText(/earlier completion/)).toHaveCount(0);
});
