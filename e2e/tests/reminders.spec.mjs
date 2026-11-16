// Deadline reminders: activities due soon or late, and reviews past their
// allowed days. The test moves dates back in the test database, runs the
// same check the server runs every hour, and looks at who was told.
import { test, expect } from '@playwright/test';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { BACKEND_DIR, TEST_DB_URL } from '../lib/env.mjs';
import { db, signIn } from '../lib/session.mjs';
import { PEOPLE } from '../lib/people.mjs';
import { createApprovedPlan, createDraftPlan } from '../lib/plans.mjs';

// The backend's own reminder check, pointed at the test database.
async function runReminderCheck() {
  process.env.DATABASE_URL = TEST_DB_URL;
  const { sendDueReminders } = await import(pathToFileURL(path.join(BACKEND_DIR, 'src/modules/reminders/service.js')).href);
  return sendDueReminders();
}

// How many reminders of one kind a person got about one activity (by its ACT- reference).
const told = (who, code, activity) => db.one(
  `SELECT count(*)::int AS n FROM notifications WHERE user_id = $1 AND event_code = $2 AND title LIKE $3`,
  [PEOPLE[who].id, code, `%${activity.reference_no}`]);

test('activities due soon or late, and a review past its days, are reminded once', async ({ browser }) => {
  const plan = await createApprovedPlan();
  // The team member's activity is due in 2 days; the Focal Person's was due 1 day ago.
  await db.query(`UPDATE action_plans SET due_date = current_date + 2 WHERE id = $1`, [plan.teamTask.id]);
  await db.query(`UPDATE action_plans SET due_date = current_date - 1 WHERE id = $1`, [plan.focalTask.id]);

  // A second plan has waited 6 days at LGA review (5 allowed).
  const waiting = await createDraftPlan();
  await waiting.focal.ok('POST', `/cqi/plans/${waiting.id}/submit`);
  await db.query(
    `UPDATE plan_approval_instances SET started_at = now() - interval '6 days'
     WHERE plan_version_id IN (SELECT id FROM cqi_plan_versions WHERE plan_id = $1)`, [waiting.id]);

  await runReminderCheck();

  expect((await told('team', 'cqi.activity.due_soon', plan.teamTask)).n).toBe(1);
  expect((await told('focal', 'cqi.activity.due_soon', plan.teamTask)).n).toBe(0);
  expect((await told('focal', 'cqi.activity.overdue', plan.focalTask)).n).toBe(1);
  const review = await db.one(
    `SELECT body FROM notifications WHERE user_id = $1 AND event_code = 'cqi.review.overdue' AND title LIKE $2`,
    [PEOPLE.lga.id, `%${waiting.ref}%`]);
  expect(review.body).toContain('has waited 6 days for your LGA review');
  // The next stage's reviewers are not told yet.
  const coordinator = await db.one(
    `SELECT count(*)::int AS n FROM notifications WHERE user_id = $1 AND event_code = 'cqi.review.overdue' AND title LIKE $2`,
    [PEOPLE.coordinator.id, `%${waiting.ref}%`]);
  expect(coordinator.n).toBe(0);

  // Running the check again sends nothing new.
  await runReminderCheck();
  expect((await told('team', 'cqi.activity.due_soon', plan.teamTask)).n).toBe(1);
  expect((await told('focal', 'cqi.activity.overdue', plan.focalTask)).n).toBe(1);

  // A completed activity is not reminded.
  const done = await createApprovedPlan();
  await db.query(`UPDATE action_plans SET due_date = current_date - 3, status = 'completed' WHERE id = $1`, [done.focalTask.id]);
  await runReminderCheck();
  expect((await told('focal', 'cqi.activity.overdue', done.focalTask)).n).toBe(0);

  // The team member sees it in the bell and it opens the plan's Progress tab.
  const ctx = await browser.newContext();
  await signIn(ctx, 'team');
  const page = await ctx.newPage();
  await page.goto('/dashboard');
  await page.getByRole('button', { name: /Notifications/ }).click();
  await page.getByText(`Activity due soon: ${plan.teamTask.reference_no}`).click();
  await expect(page).toHaveURL(new RegExp(`/plans/${plan.ref}/progress`));
});
