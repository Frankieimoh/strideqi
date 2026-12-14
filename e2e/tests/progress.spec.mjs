// Corrections 3, 4, 5 and 6: progress rules, waiting reports, automatic and
// separate status changes.
import { test, expect } from '@playwright/test';
import { apiAs, db, signIn } from '../lib/session.mjs';
import { createApprovedPlan } from '../lib/plans.mjs';

const activity = (id) => db.one(
  `SELECT a.status, (SELECT count(*)::int FROM action_updates u WHERE u.action_plan_id = a.id) AS reports,
          (SELECT json_agg(json_build_object('p', u.progress_percent, 's', u.validation_status) ORDER BY u.created_at)
             FROM action_updates u WHERE u.action_plan_id = a.id) AS list
   FROM action_plans a WHERE a.id = $1`, [id]);

test('team member reports, changes and withdraws; validation moves the status', async ({ browser }) => {
  const plan = await createApprovedPlan();
  const T = plan.teamTask.title;
  const F = plan.focalTask.title;
  const row = (page, title) => page.getByRole('listitem').filter({ has: page.getByText(title, { exact: true }) }).last();

  const teamCtx = await browser.newContext();
  await signIn(teamCtx, 'team');
  const t = await teamCtx.newPage();
  await t.goto(`/plans/${plan.ref}/progress`);
  await expect(t.getByRole('button', { name: /Change status/ })).toHaveCount(0);

  // 0% is refused.
  await row(t, T).getByRole('button', { name: 'Update progress' }).click();
  let form = t.getByRole('form', { name: `Update progress: ${T}` });
  await form.getByLabel('Progress (%)').fill('0');
  await form.getByRole('button', { name: 'Save progress' }).click();
  await expect(form.getByText('Progress must be a whole number from 1 to 100.')).toBeVisible();

  // Send 40%, change it to 45%, withdraw it.
  await form.getByLabel('Progress (%)').fill('40');
  await form.getByLabel('What was done').fill('Trained 4 of 10 staff');
  await form.getByRole('button', { name: 'Save progress' }).click();
  await expect(row(t, T).getByText('Your report of 40% is waiting for the Focal Person.')).toBeVisible();
  await expect(row(t, T).getByRole('button', { name: 'Update progress' })).toHaveCount(0);
  await row(t, T).getByRole('button', { name: 'Change my report' }).click();
  form = t.getByRole('form', { name: `Change my report: ${T}` });
  await expect(form.getByLabel('What was done')).toHaveValue('Trained 4 of 10 staff');
  await form.getByLabel('Progress (%)').fill('45');
  await form.getByRole('button', { name: 'Save changes' }).click();
  await expect(t.getByText('Report changed. It is still waiting for the Focal Person.')).toBeVisible();
  let a = await activity(plan.teamTask.id);
  expect(a.list).toEqual([{ p: 45, s: 'pending' }]);
  await row(t, T).getByRole('button', { name: 'Withdraw' }).click();
  await row(t, T).getByRole('button', { name: 'Yes, withdraw' }).click();
  await expect(t.getByText('Report withdrawn.')).toBeVisible();
  a = await activity(plan.teamTask.id);
  expect([a.reports, a.status]).toEqual([0, 'pending']);

  // Send 40% again; the server refuses a second report while one waits.
  await row(t, T).getByRole('button', { name: 'Update progress' }).click();
  form = t.getByRole('form', { name: `Update progress: ${T}` });
  await form.getByLabel('Progress (%)').fill('40');
  await form.getByLabel('What was done').fill('Trained 4 of 10 staff');
  await form.getByRole('button', { name: 'Save progress' }).click();
  await expect(row(t, T).getByText('Your report of 40% is waiting for the Focal Person.')).toBeVisible();
  const teamApi = await apiAs('team');
  expect((await teamApi.call('POST', `/cqi/actions/${plan.teamTask.id}/updates`, { progress_percent: 50 })).status).toBe(409);

  // The Focal Person validates: not started becomes in progress, with no extra report.
  const focalCtx = await browser.newContext();
  await signIn(focalCtx, 'focal');
  const f = await focalCtx.newPage();
  await f.goto(`/plans/${plan.ref}/progress`);
  await f.getByRole('button', { name: 'Validate' }).click();
  await expect(f.getByText(`Validated: ${T}.`)).toBeVisible();
  a = await activity(plan.teamTask.id);
  expect([a.status, a.reports]).toEqual(['in_progress', 1]);

  // Change status saves no progress report.
  await row(f, F).getByRole('button', { name: 'Update progress' }).click();
  await f.getByText('Put on hold, block or cancel instead').click();
  const sf = f.getByRole('form', { name: `Change status: ${F}` });
  await sf.getByLabel('Activity status').selectOption('blocked');
  await sf.getByRole('button', { name: 'Save status' }).click();
  await expect(f.getByText(`Status of "${F}" is now blocked.`)).toBeVisible();
  a = await activity(plan.focalTask.id);
  expect([a.status, a.reports]).toEqual(['blocked', 0]);

  // The Focal Person's own 100% completes the activity.
  await row(f, F).getByRole('button', { name: 'Update progress' }).click();
  form = f.getByRole('form', { name: `Update progress: ${F}` });
  await form.getByLabel('Progress (%)').fill('100');
  await form.getByLabel('What was done').fill('Nurse trained');
  await form.getByRole('button', { name: 'Save progress' }).click();
  await expect(f.getByText('Progress saved.')).toBeVisible();
  expect((await activity(plan.focalTask.id)).status).toBe('completed');

  // Below the accepted figure is refused; a validated 100% completes the activity.
  await t.reload();
  await row(t, T).getByRole('button', { name: 'Update progress' }).click();
  form = t.getByRole('form', { name: `Update progress: ${T}` });
  await expect(form.getByLabel('Progress (%)')).toHaveValue('40');
  await form.getByLabel('Progress (%)').fill('30');
  await form.getByRole('button', { name: 'Save progress' }).click();
  await expect(form.getByText('This activity is already at 40%. Report 40% or more.')).toBeVisible();
  await form.getByLabel('Progress (%)').fill('100');
  await form.getByLabel('What was done').fill('All 10 staff trained');
  await form.getByRole('button', { name: 'Save progress' }).click();
  await expect(row(t, T).getByText('Your report of 100% is waiting for the Focal Person.')).toBeVisible();
  await f.reload();
  await f.getByRole('button', { name: 'Validate' }).click();
  await expect(f.getByText(`Validated: ${T}.`)).toBeVisible();
  expect((await activity(plan.teamTask.id)).status).toBe('completed');
});

test('the server refuses 0% and ignores a status sent with a report', async () => {
  const plan = await createApprovedPlan();
  const team = await apiAs('team');
  const zero = await team.call('POST', `/cqi/actions/${plan.teamTask.id}/updates`, { progress_percent: 0 });
  expect(zero.status).toBe(400);
  const focal = await apiAs('focal');
  await focal.ok('POST', `/cqi/actions/${plan.focalTask.id}/updates`, { progress_percent: 25, status: 'cancelled' });
  expect((await activity(plan.focalTask.id)).status).toBe('in_progress');
  // Only the author can withdraw a waiting report.
  await team.ok('POST', `/cqi/actions/${plan.teamTask.id}/updates`, { progress_percent: 20 });
  const waiting = await db.one(`SELECT id FROM action_updates WHERE action_plan_id = $1 AND validation_status = 'pending'`, [plan.teamTask.id]);
  expect((await focal.call('DELETE', `/cqi/actions/${plan.teamTask.id}/updates/${waiting.id}`)).status).toBe(403);
});
