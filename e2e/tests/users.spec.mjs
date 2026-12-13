// Users screen: Manage user and Add user open as pop-up windows, and a State
// CQI Coordinator can add users in their own state (11 December 2026).
import { test, expect } from '@playwright/test';
import { apiAs, db, signIn } from '../lib/session.mjs';
import { PEOPLE, PLACES } from '../lib/people.mjs';

const SHOTS = process.env.SHOTS_DIR;

test('Manage user opens as a pop-up window and closes with Escape', async ({ browser }) => {
  const ctx = await browser.newContext();
  await signIn(ctx, 'admin');
  const page = await ctx.newPage();
  try {
    await page.goto('/users');
    await page.getByRole('button', { name: `Manage ${PEOPLE.team.name}` }).click();
    const dialog = page.getByRole('dialog', { name: `Manage user: ${PEOPLE.team.name}` });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText('Current roles')).toBeVisible();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/manage-user-popup.png` });
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();

    // The close button in the corner works too.
    await page.getByRole('button', { name: `Manage ${PEOPLE.team.name}` }).click();
    await dialog.getByRole('button', { name: 'Close' }).first().click();
    await expect(dialog).toBeHidden();
  } finally {
    await ctx.close();
  }
});

test('a State CQI Coordinator adds users in their own state, with the roles they may give', async ({ browser }) => {
  const ctx = await browser.newContext();
  await signIn(ctx, 'coordinator');
  const page = await ctx.newPage();
  try {
    await page.goto('/users');
    await page.getByRole('button', { name: 'Add user' }).click();
    const dialog = page.getByRole('dialog', { name: 'Add user' });
    await expect(dialog).toBeVisible();
    const roleOptions = await dialog.getByLabel('Role').locator('option').allTextContents();
    expect(roleOptions).toContain('Facility CQI Team Member');
    expect(roleOptions).not.toContain('State Administrator');
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/add-user-popup.png` });
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();

    // The form comes in three numbered parts (mockup board 12). Where they
    // work shows from the start and asks for a role first; the coordinator's
    // own state is filled in and locked; a role with two levels asks which.
    await page.getByRole('button', { name: 'Add user' }).click();
    await expect(dialog.getByText('Pick a role first. Then choose the state, LGA or facility it covers.')).toBeVisible();
    await expect(dialog.getByText(/You can add these roles in your state:/)).toBeVisible();
    const uiStamp = Date.now();
    await dialog.getByLabel('Full name').fill('Added M&E Officer (test)');
    await dialog.getByLabel('Email address (they sign in with this)').fill(`added.${uiStamp}.me@example.org`);
    await dialog.getByLabel('Phone number (optional)').fill('0805 123 4567');
    await dialog.locator('#add-user-role').selectOption('me_officer');
    await expect(dialog.getByText('Checks baselines and results against the registers.', { exact: false })).toBeVisible();
    await dialog.getByRole('radio', { name: 'One LGA' }).check();
    const state = dialog.getByLabel('State (your state)');
    await expect(state).toBeDisabled();
    await expect(state.locator('option:checked')).toHaveText('Akwa Ibom');
    await dialog.locator('#add-user-lga').selectOption({ label: 'Uyo' });
    await expect(dialog.getByText('They will work with every facility in this LGA.')).toBeVisible();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/add-user-three-parts.png` });
    await dialog.getByRole('button', { name: 'Add user' }).click();
    await expect(page.getByRole('heading', { name: 'User added' })).toBeVisible();
    const saved = await db.one(
      `SELECT u.phone, a.scope_type, a.lga_id FROM users u JOIN user_role_assignments a ON a.user_id = u.id WHERE u.email = $1`,
      [`added.${uiStamp}.me@example.org`]);
    expect(saved).toMatchObject({ phone: '0805 123 4567', scope_type: 'lga', lga_id: PLACES.uyo.id });
    await page.getByRole('button', { name: 'Done' }).click();

    const coordinator = await apiAs('coordinator');
    const stamp = Date.now();
    const person = (place, roleCode = 'facility_team_member') => ({
      fullName: 'Added Team Member (test)', email: `added.${stamp}.${place}@example.org`,
      roleCode, scopeType: 'facility', facilityId: PLACES[place].id
    });
    const added = await coordinator.call('POST', '/admin/users', person('stLukes'));
    expect(added.status).toBe(201);
    expect(added.data.temporaryPassword).toBeTruthy();

    const otherState = await coordinator.call('POST', '/admin/users', person('calabarGh'));
    expect(otherState.status).toBe(403);
    expect(otherState.data.error).toBe('You can add users in your own state only.');

    const stateAdmin = await coordinator.call('POST', '/admin/users', {
      fullName: 'Not Allowed (test)', email: `added.${stamp}.sa@example.org`,
      roleCode: 'state_admin', scopeType: 'state', stateId: PLACES.ak.id
    });
    expect(stateAdmin.status).toBe(403);

    // Someone without a role-giving role still cannot add users.
    const lga = await apiAs('lga');
    expect((await lga.call('POST', '/admin/users', person('stLukes'))).status).toBe(403);
  } finally {
    await ctx.close();
  }
});
