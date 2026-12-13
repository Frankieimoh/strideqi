// Verification and Recommendations follow the Org Units (13 December 2026,
// mockup boards 13 and 14): one Area box, the whole place on each card, a
// "Verifies results" tick on Roles, recommendations seen by every role that
// sees plans in the area, and an LGA's recommendation answered one level up
// when nobody holds the LGA's role there.
import { test, expect } from '@playwright/test';
import { apiAs, db, signIn } from '../lib/session.mjs';
import { PEOPLE, PLACES } from '../lib/people.mjs';
import { createApprovedPlan } from '../lib/plans.mjs';

const SHOTS = process.env.SHOTS_DIR;

test('Verification: the Area box narrows the list, and a role given "Verifies results" can verify', async ({ browser }) => {
  const plan = await createApprovedPlan();
  const ctx = await browser.newContext();
  await signIn(ctx, 'admin');
  const page = await ctx.newPage();
  try {
    await page.goto('/verification');
    await page.getByLabel('Area').fill('Uyo');
    await page.getByRole('option').filter({ hasText: 'Uyo' }).first().getByRole('button').click();
    await expect(page.getByText(/^Area: Uyo/)).toBeVisible();
    const card = page.getByRole('listitem').filter({ hasText: plan.ref });
    await expect(card.getByText(`Akwa Ibom › Uyo › ${PLACES.stLukes.name}`)).toBeVisible();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/verification-area.png` });

    // Another LGA: this plan's result is not in it.
    await page.getByLabel(/^Area/).fill('Eket');
    await page.getByRole('option').filter({ hasText: 'Eket' }).first().getByRole('button').click();
    await expect(page.getByText(/^Area: Eket/)).toBeVisible();
    await expect(page.getByRole('listitem').filter({ hasText: plan.ref })).toHaveCount(0);
  } finally {
    await ctx.close();
  }

  // The LGA CQI Supervisor cannot verify, until the role is given the tick.
  const admin = await apiAs('admin');
  const lga = await apiAs('lga');
  expect((await lga.call('GET', '/verification/queue')).status).toBe(403);
  try {
    await admin.ok('PATCH', '/roles/lga_supervisor', { can_verify_results: true });
    const queue = await lga.ok('GET', '/verification/queue');
    expect(queue.some((r) => r.reference_no === plan.ref)).toBe(true);
    // Facility-level holders never verify.
    const bad = await admin.call('PATCH', '/roles/facility_cqi_supervisor', { can_verify_results: true });
    expect(bad.status).toBe(400);
  } finally {
    await admin.ok('PATCH', '/roles/lga_supervisor', { can_verify_results: false });
  }
});

test('Recommendations: an LGA with no CQI Supervisor goes to the State CQI Coordinator; Area box; plan viewers see them', async ({ browser }) => {
  const me = await apiAs('me');
  const stamp = Date.now();
  const rec = (await me.ok('POST', '/recommendations', {
    target_type: 'lga', lga_id: PLACES.eket.id, title: `Start VL sample collection project in Eket (${stamp})`,
    body: 'Several Eket facilities collect fewer than half of the due viral load samples.'
  })).recommendation;

  // Eket has no CQI Supervisor, so the State CQI Coordinator answers it and is told.
  const coordinator = await apiAs('coordinator');
  const forMe = await coordinator.ok('GET', '/recommendations?view=for_me');
  const mine = forMe.find((r) => r.id === rec.id);
  expect(mine).toMatchObject({ answered_up: true, responds: true });
  const told = await db.one(`SELECT count(*)::int AS n FROM notifications WHERE user_id = $1 AND body LIKE $2`, [PEOPLE.coordinator.id, `%${stamp}%`]);
  expect(told.n).toBe(1);
  // The Uyo supervisor does not answer it.
  const lga = await apiAs('lga');
  expect((await lga.ok('GET', '/recommendations?view=for_me')).some((r) => r.id === rec.id)).toBe(false);

  // A role that sees plans in its area sees recommendations there too; GON
  // (plans only at its step) does not, until its plan access is "area".
  const gon = await apiAs('gon');
  expect((await gon.ok('GET', '/recommendations?view=all')).some((r) => r.id === rec.id)).toBe(false);
  await db.query(`UPDATE roles SET plan_access = 'area' WHERE code = 'gon_administrator'`);
  try {
    expect((await gon.ok('GET', '/recommendations?view=all')).some((r) => r.id === rec.id)).toBe(true);
  } finally {
    await db.query(`UPDATE roles SET plan_access = 'at_step' WHERE code = 'gon_administrator'`);
  }

  const ctx = await browser.newContext();
  await signIn(ctx, 'coordinator');
  const page = await ctx.newPage();
  try {
    await page.goto('/recommendations?view=all');
    const row = page.getByRole('listitem').filter({ hasText: rec.title });
    await expect(row.getByText(/Answered by the State CQI Coordinator, because Eket has no .* yet\./)).toBeVisible();
    await page.getByLabel('Area').fill('Uyo');
    await page.getByRole('option').filter({ hasText: 'Uyo' }).first().getByRole('button').click();
    await expect(page.getByText(/^Area: Uyo/)).toBeVisible();
    await expect(page.getByRole('listitem').filter({ hasText: rec.title })).toHaveCount(0);
    await page.getByLabel(/^Area/).fill('Eket');
    await page.getByRole('option').filter({ hasText: 'Eket' }).first().getByRole('button').click();
    await expect(page.getByRole('listitem').filter({ hasText: rec.title })).toBeVisible();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/recommendations-area.png` });
  } finally {
    await ctx.close();
  }
});
