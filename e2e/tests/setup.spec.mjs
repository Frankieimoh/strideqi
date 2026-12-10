// System setup (Super Administrator, built 9 December 2026): approval chains
// per state and roles. Each test puts things back as they were, because the
// tests share one database.
import { test, expect } from '@playwright/test';
import { apiAs, signIn } from '../lib/session.mjs';
import { PLACES } from '../lib/people.mjs';
import { createDraftPlan } from '../lib/plans.mjs';

const SHOTS = process.env.SHOTS_DIR;

test('a state gets its own approval chain, and new plans follow it', async ({ browser }) => {
  const admin = await apiAs('admin');
  const ctx = await browser.newContext();
  await signIn(ctx, 'admin');
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  try {
    await page.goto('/setup');
    await expect(page.getByRole('heading', { name: 'System setup' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Default chain' })).toBeVisible();
    await expect(page.getByText('1. LGA review')).toBeVisible();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/chains.png`, fullPage: true });

    // Akwa Ibom: State CQI Coordinator, then GON. No LGA step.
    const row = page.getByRole('listitem').filter({ hasText: 'Akwa Ibom' }).filter({ has: page.getByRole('button', { name: 'Give its own chain' }) });
    await row.getByRole('button', { name: 'Give its own chain' }).click();
    await expect(page.getByRole('heading', { name: 'Akwa Ibom chain' })).toBeVisible();
    await page.getByRole('button', { name: 'Remove step 1' }).click();
    await page.getByLabel('Step name').first().fill('State check');
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/chain-editor.png`, fullPage: true });
    await page.getByRole('button', { name: 'Save chain' }).click();
    await expect(page.getByText('The Akwa Ibom chain is saved.')).toBeVisible();
    await expect(page.getByText('Own chain: State check → GON final approval')).toBeVisible();

    // A plan submitted now goes straight to the State CQI Coordinator.
    const plan = await createDraftPlan();
    await plan.focal.ok('POST', `/cqi/plans/${plan.id}/submit`);
    const lga = await apiAs('lga');
    expect((await lga.call('POST', `/cqi/plans/${plan.id}/decision`, { action: 'approve' })).status).toBe(403);
    await (await apiAs('coordinator')).ok('POST', `/cqi/plans/${plan.id}/decision`, { action: 'approve' });

    await page.goto(`/plans/${plan.ref}/overview`);
    const stages = page.getByRole('list', { name: 'Plan stage' });
    await expect(stages.getByRole('listitem')).toHaveCount(4);
    await expect(stages).toContainText('State check');
    await expect(stages.getByRole('listitem').nth(2)).toHaveAttribute('aria-current', 'step');
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/plan-stage.png` });
    await (await apiAs('gon')).ok('POST', `/cqi/plans/${plan.id}/decision`, { action: 'approve' });

    // Back to the default.
    await page.goto('/setup');
    const own = page.getByRole('listitem').filter({ hasText: 'Own chain: State check' });
    await own.getByRole('button', { name: 'Use the default' }).click();
    await own.getByRole('button', { name: 'Yes, use the default' }).click();
    await expect(page.getByText('The state now uses the default chain')).toBeVisible();
    expect(errors).toEqual([]);
  } finally {
    await admin.call('DELETE', `/approval-chains/${PLACES.ak.id}`);
    await ctx.close();
  }
});

test('the Super Administrator adds a role and renames a built-in one', async ({ browser }) => {
  const admin = await apiAs('admin');
  const ctx = await browser.newContext();
  await signIn(ctx, 'admin');
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  try {
    await page.goto('/setup?tab=roles');
    await expect(page.getByRole('heading', { name: 'Built-in roles' })).toBeVisible();
    await page.getByRole('button', { name: 'Add a role' }).click();
    await page.getByLabel('Name').fill('Clinical Mentor');
    await page.getByLabel('LGA').check();
    await page.getByLabel(/Be a step in an approval chain/).check();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/role-editor.png`, fullPage: true });
    await page.getByRole('button', { name: 'Add role' }).click();
    await expect(page.getByText('Clinical Mentor is added.')).toBeVisible();
    await expect(page.getByText('Sees the plans in their area, can be an approval step.')).toBeVisible();

    // Built-in: only the name and description change.
    const lgaRow = page.getByRole('listitem').filter({ hasText: 'Reviews plans from the facilities in their LGA' });
    await lgaRow.getByRole('button', { name: 'Edit' }).click();
    await expect(page.getByText('What it can do is fixed')).toBeVisible();
    await expect(page.getByLabel('LGA')).toHaveCount(0);
    await page.getByLabel('Name').fill('LGA CQI Lead');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('LGA CQI Lead is saved.')).toBeVisible();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/roles.png`, fullPage: true });

    // The new role can be a chain step.
    await page.goto('/setup');
    await page.getByRole('button', { name: 'Edit default chain' }).click();
    await expect(page.getByRole('option', { name: 'Clinical Mentor' }).first()).toBeAttached();
    expect(errors).toEqual([]);
  } finally {
    await admin.call('PATCH', '/roles/lga_supervisor', { name: 'LGA CQI Supervisor' });
    await admin.call('DELETE', '/roles/clinical_mentor');
    await ctx.close();
  }
});
