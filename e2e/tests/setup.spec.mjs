// System setup (Super Administrator, agreed 10 December 2026): one approval
// chain per state (no default chain), and roles shaped on the Roles tab.
// Each test puts things back as they were, because the tests share one database.
import { test, expect } from '@playwright/test';
import { apiAs, db, signIn } from '../lib/session.mjs';
import { PLACES } from '../lib/people.mjs';
import { createDraftPlan } from '../lib/plans.mjs';

const SHOTS = process.env.SHOTS_DIR;
const activeChain = (stateId) => db.one(
  'SELECT id FROM approval_workflows WHERE state_id = $1 AND is_active AND program_id IS NULL', [stateId]);

test('a state without a chain cannot submit plans until the Super Administrator sets one', async ({ browser }) => {
  const original = await activeChain(PLACES.ak.id);
  const ctx = await browser.newContext();
  await signIn(ctx, 'admin');
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  try {
    await page.goto('/setup');
    await expect(page.getByRole('heading', { name: 'States and their chains' })).toBeVisible();
    await expect(page.getByText('Default chain')).toHaveCount(0);
    await expect(page.getByText('1. LGA review').first()).toBeVisible();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/chains.png`, fullPage: true });

    // Akwa Ibom loses its chain: plans there cannot be submitted.
    await db.query('UPDATE approval_workflows SET is_active = false WHERE id = $1', [original.id]);
    const plan = await createDraftPlan();
    const refused = await plan.focal.call('POST', `/cqi/plans/${plan.id}/submit`);
    expect(refused.status).toBe(409);
    expect(refused.data.error).toMatch(/review steps are not set up yet/);

    await page.reload();
    await expect(page.getByText('Akwa Ibom has no approval chain.')).toBeVisible();
    await page.getByRole('button', { name: 'Set Akwa Ibom chain' }).click();
    await expect(page.getByRole('heading', { name: 'Set the Akwa Ibom chain' })).toBeVisible();
    await page.getByLabel('Start from a copy of').selectOption({ label: 'Cross River’s chain' });
    await expect(page.getByLabel('Step name')).toHaveCount(3);
    await page.getByRole('button', { name: 'Remove step 1' }).click();
    await page.getByLabel('Step name').first().fill('State check');
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/chain-editor.png`, fullPage: true });
    await page.getByRole('button', { name: 'Save chain' }).click();
    await expect(page.getByText('The Akwa Ibom chain is saved.')).toBeVisible();
    await expect(page.getByText('Akwa Ibom has no approval chain.')).toHaveCount(0);

    // The plan now goes straight to the State CQI Coordinator.
    await plan.focal.ok('POST', `/cqi/plans/${plan.id}/submit`);
    const lga = await apiAs('lga');
    expect((await lga.call('POST', `/cqi/plans/${plan.id}/decision`, { action: 'approve' })).status).toBe(403);
    await (await apiAs('coordinator')).ok('POST', `/cqi/plans/${plan.id}/decision`, { action: 'approve' });

    await page.goto(`/plans/${plan.ref}/overview`);
    const stages = page.getByRole('list', { name: 'Plan stage' });
    await expect(stages.getByRole('listitem')).toHaveCount(4);
    await expect(stages).toContainText('State check');
    await expect(stages.getByRole('listitem').nth(2)).toHaveAttribute('aria-current', 'step');
    await (await apiAs('gon')).ok('POST', `/cqi/plans/${plan.id}/decision`, { action: 'approve' });
    expect(errors).toEqual([]);
  } finally {
    await db.query('UPDATE approval_workflows SET is_active = false WHERE state_id = $1 AND is_active AND program_id IS NULL', [PLACES.ak.id]);
    await db.query('UPDATE approval_workflows SET is_active = true WHERE id = $1', [original.id]);
    await ctx.close();
  }
});

test('the Super Administrator shapes roles; reviewing comes from the chains', async ({ browser }) => {
  const admin = await apiAs('admin');
  const ctx = await browser.newContext();
  await signIn(ctx, 'admin');
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  try {
    await page.goto('/setup?tab=roles');
    await expect(page.getByRole('heading', { name: 'Roles you can shape' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Roles with a fixed job' })).toBeVisible();
    const gonRow = page.getByRole('row').filter({ hasText: 'GON Administrator' });
    await expect(gonRow).toContainText('Only plans at their step');
    await expect(gonRow).toContainText('Step 3. GON final approval in Akwa Ibom, Cross River');

    // A new role.
    await page.getByRole('button', { name: 'Add a role' }).click();
    await page.getByLabel('Name').fill('Clinical Mentor');
    await page.getByLabel('LGA', { exact: true }).check();
    await page.getByRole('button', { name: 'Add role' }).click();
    await expect(page.getByText('Clinical Mentor is added.')).toBeVisible();
    await expect(page.getByRole('row').filter({ hasText: 'Clinical Mentor' })).toContainText('No step');

    // A role in a chain cannot be set to see no plans.
    await gonRow.getByRole('button', { name: 'Edit GON Administrator' }).click();
    await expect(page.getByRole('radio', { name: /^No plans/ })).toBeDisabled();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/role-editor.png`, fullPage: true });
    await page.getByRole('button', { name: 'Cancel' }).click();

    // A built-in role is shaped: the State Administrator edits facilities.
    await page.getByRole('row').filter({ hasText: 'State Administrator' }).getByRole('button', { name: /^Edit/ }).click();
    await page.getByLabel('Edit facilities in their state').check();
    await page.getByRole('button', { name: 'Save role' }).click();
    await expect(page.getByText('State Administrator is saved.')).toBeVisible();
    await expect(page.getByRole('row').filter({ hasText: 'State Administrator' })).toContainText('Also, in their state: edits facilities');

    // A fixed-job role can only be renamed.
    await page.getByRole('row').filter({ hasText: 'M&E Officer' }).getByRole('button', { name: /^Edit/ }).click();
    await expect(page.getByText('This role has a fixed job')).toBeVisible();
    await expect(page.getByText('Works at')).toHaveCount(0);
    await page.getByRole('button', { name: 'Cancel' }).click();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/roles.png`, fullPage: true });

    // The new role can be a chain step.
    await page.goto('/setup');
    await page.getByRole('button', { name: 'Edit the Cross River chain' }).click();
    await expect(page.getByRole('option', { name: 'Clinical Mentor' }).first()).toBeAttached();
    expect(errors).toEqual([]);
  } finally {
    await admin.call('PATCH', '/roles/state_admin', { can_edit_facilities: false });
    await admin.call('DELETE', '/roles/clinical_mentor');
    await ctx.close();
  }
});

test('what a role sees follows its setting: GON sees drafts only when set to all plans', async () => {
  const admin = await apiAs('admin');
  const gon = await apiAs('gon');
  const plan = await createDraftPlan();
  try {
    expect((await gon.call('GET', `/cqi/plans/${plan.id}`)).status).toBe(403);
    await admin.ok('PATCH', '/roles/gon_administrator', { plan_access: 'area' });
    expect((await gon.call('GET', `/cqi/plans/${plan.id}`)).status).toBe(200);
  } finally {
    await admin.call('PATCH', '/roles/gon_administrator', { plan_access: 'at_step' });
  }
  expect((await gon.call('GET', `/cqi/plans/${plan.id}`)).status).toBe(403);
});

test('a State CQI Coordinator sets their own state’s chain and sees the roles read only', async ({ browser }) => {
  const original = await activeChain(PLACES.ak.id);
  const coordinator = await apiAs('coordinator');
  const ctx = await browser.newContext();
  await signIn(ctx, 'coordinator');
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  try {
    await page.goto('/dashboard');
    await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('button', { name: 'System setup' }).click();
    await expect(page.getByRole('heading', { name: 'States and their chains' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Edit the Akwa Ibom chain' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Edit the Cross River chain' })).toHaveCount(0);

    await page.getByRole('button', { name: 'Edit the Akwa Ibom chain' }).click();
    await page.getByLabel('Days to decide').first().fill('7');
    await page.getByRole('button', { name: 'Save chain' }).click();
    await expect(page.getByText('The Akwa Ibom chain is saved.')).toBeVisible();
    await expect(page.getByText('LGA CQI Supervisor, LGA · 7 days').first()).toBeVisible();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/coordinator-chain.png`, fullPage: true });

    // Not another state's chain.
    const other = await coordinator.call('PUT', `/approval-chains/${PLACES.cr.id}`, {
      steps: [{ role_code: 'state_coordinator', level_code: 'state', name: 'State check', due_days: 5 }]
    });
    expect(other.status).toBe(403);

    // Roles: read only.
    await page.getByRole('tab', { name: 'Roles' }).click();
    await expect(page.getByRole('heading', { name: 'Roles you can shape' })).toBeVisible();
    await expect(page.getByText('Only the Super Administrator can change roles.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add a role' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Edit / })).toHaveCount(0);
    expect((await coordinator.call('PATCH', '/roles/gon_administrator', { plan_access: 'area' })).status).toBe(403);

    // People without the right do not get System setup.
    const lga = await apiAs('lga');
    expect((await lga.call('GET', '/approval-chains')).status).toBe(403);
    expect(errors).toEqual([]);
  } finally {
    await db.query('UPDATE approval_workflows SET is_active = false WHERE state_id = $1 AND is_active AND program_id IS NULL', [PLACES.ak.id]);
    await db.query('UPDATE approval_workflows SET is_active = true WHERE id = $1', [original.id]);
    await ctx.close();
  }
});

test('a Facility CQI Supervisor step approves where the facility has one, and is skipped where it has none', async ({ browser }) => {
  const original = await activeChain(PLACES.ak.id);
  const admin = await apiAs('admin');
  const assignment = await db.one(
    `SELECT a.id, a.role_id FROM user_role_assignments a JOIN roles r ON r.id = a.role_id WHERE r.code = 'facility_cqi_supervisor'`);
  const otherRole = await db.one(`SELECT id FROM roles WHERE code = 'facility_team_member'`);
  const ctx = await browser.newContext();
  await signIn(ctx, 'focal');
  const page = await ctx.newPage();
  try {
    await admin.ok('PUT', `/approval-chains/${PLACES.ak.id}`, { steps: [
      { role_code: 'facility_cqi_supervisor', level_code: 'facility', name: 'Facility supervisor review', due_days: 3 },
      { role_code: 'state_coordinator', level_code: 'state', name: 'State review', due_days: 5 }
    ] });

    // St Luke's has a Facility CQI Supervisor: they decide first.
    const plan = await createDraftPlan();
    await plan.focal.ok('POST', `/cqi/plans/${plan.id}/submit`);
    const coordinator = await apiAs('coordinator');
    expect((await coordinator.call('POST', `/cqi/plans/${plan.id}/decision`, { action: 'approve' })).status).toBe(403);
    const fsup = await apiAs('fsup');
    expect((await fsup.call('GET', `/cqi/plans/${plan.id}`)).status).toBe(200);
    await fsup.ok('POST', `/cqi/plans/${plan.id}/decision`, { action: 'approve' });
    await coordinator.ok('POST', `/cqi/plans/${plan.id}/decision`, { action: 'approve' });
    expect((await db.one('SELECT approval_status FROM cqi_plans WHERE id = $1', [plan.id])).approval_status).toBe('approved');

    // Without one (the supervisor now holds another role), the step is skipped and the plan starts at State review.
    await db.query('UPDATE user_role_assignments SET role_id = $2 WHERE id = $1', [assignment.id, otherRole.id]);
    const plan2 = await createDraftPlan();
    await page.goto(`/plans/${plan2.ref}/overview`);
    await expect(page.getByText('Not used at this facility: Facility supervisor review')).toBeVisible();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/facility-step-skipped.png` });
    await plan2.focal.ok('POST', `/cqi/plans/${plan2.id}/submit`);
    await coordinator.ok('POST', `/cqi/plans/${plan2.id}/decision`, { action: 'approve' });
    expect((await db.one('SELECT approval_status FROM cqi_plans WHERE id = $1', [plan2.id])).approval_status).toBe('approved');
  } finally {
    await db.query('UPDATE user_role_assignments SET role_id = $2 WHERE id = $1', [assignment.id, assignment.role_id]);
    await db.query('UPDATE approval_workflows SET is_active = false WHERE state_id = $1 AND is_active AND program_id IS NULL', [PLACES.ak.id]);
    await db.query('UPDATE approval_workflows SET is_active = true WHERE id = $1', [original.id]);
    await ctx.close();
  }
});

test('one CQI Supervisor role works at LGA or facility level', async ({ browser }) => {
  const original = await activeChain(PLACES.ak.id);
  const admin = await apiAs('admin');
  const assignment = await db.one(
    `SELECT a.id, a.role_id FROM user_role_assignments a JOIN roles r ON r.id = a.role_id WHERE r.code = 'facility_cqi_supervisor'`);
  const supervisorRole = await db.one(`SELECT id FROM roles WHERE code = 'lga_supervisor'`);
  const ctx = await browser.newContext();
  try {
    // Rename the LGA CQI Supervisor and let it work at facilities too; the
    // Facility CQI Supervisor at St Luke's now holds this role there.
    await admin.ok('PATCH', '/roles/lga_supervisor', { name: 'CQI Supervisor', levels: ['lga', 'facility'] });
    await db.query('UPDATE user_role_assignments SET role_id = $2 WHERE id = $1', [assignment.id, supervisorRole.id]);
    await admin.ok('PUT', `/approval-chains/${PLACES.ak.id}`, { steps: [
      { role_code: 'lga_supervisor', level_code: 'facility', name: 'Supervisor review', due_days: 3 }
    ] });

    const plan = await createDraftPlan();
    await plan.focal.ok('POST', `/cqi/plans/${plan.id}/submit`);
    const lga = await apiAs('lga');
    expect((await lga.call('POST', `/cqi/plans/${plan.id}/decision`, { action: 'approve' })).status).toBe(403);
    const fsup = await apiAs('fsup');
    await fsup.ok('POST', `/cqi/plans/${plan.id}/decision`, { action: 'approve' });
    expect((await db.one('SELECT approval_status FROM cqi_plans WHERE id = $1', [plan.id])).approval_status).toBe('approved');

    // Their team list is the facility's team, and the dashboard uses the new name.
    const team = await fsup.ok('GET', '/me/team');
    expect(team.scope).toBe('facility');
    expect(team.team.length).toBeGreaterThan(1);
    await signIn(ctx, 'fsup');
    const page = await ctx.newPage();
    await page.goto('/dashboard');
    await expect(page.getByText(/^CQI Supervisor · St\. Luke/)).toBeVisible();
    await expect(page.getByRole('banner').getByText('CQI Supervisor', { exact: true })).toBeVisible();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/cqi-supervisor-dashboard.png` });
  } finally {
    // Chain and holder first: the role cannot drop the Facility level while a chain step uses it.
    await db.query('UPDATE user_role_assignments SET role_id = $2 WHERE id = $1', [assignment.id, assignment.role_id]);
    await db.query('UPDATE approval_workflows SET is_active = false WHERE state_id = $1 AND is_active AND program_id IS NULL', [PLACES.ak.id]);
    await db.query('UPDATE approval_workflows SET is_active = true WHERE id = $1', [original.id]);
    await admin.ok('PATCH', '/roles/lga_supervisor', { name: 'LGA CQI Supervisor', levels: ['lga'] });
    await ctx.close();
  }
});

test('the plan guide shows the review steps of the user’s own state', async ({ browser }) => {
  const original = await activeChain(PLACES.ak.id);
  const admin = await apiAs('admin');
  const ctx = await browser.newContext();
  const adminCtx = await browser.newContext();
  try {
    await admin.ok('PUT', `/approval-chains/${PLACES.ak.id}`, { steps: [
      { role_code: 'lga_supervisor', level_code: 'lga', name: 'LGA review', due_days: 4 },
      { role_code: 'state_coordinator', level_code: 'state', name: 'State review', due_days: 4 }
    ] });
    await signIn(ctx, 'focal');
    const page = await ctx.newPage();
    await page.goto('/plans');
    const step = page.getByRole('listitem').filter({ hasText: 'Review and approval' });
    await expect(step).toContainText('LGA CQI Supervisor (LGA) → State CQI Coordinator (state)');
    await expect(step).toContainText('Each reviewer has 4 days to approve or return it with comments.');
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/plan-guide-step4.png` });

    // The Super Administrator works in no single state: the step stays general.
    await signIn(adminCtx, 'admin');
    const adminPage = await adminCtx.newPage();
    await adminPage.goto('/plans');
    await expect(adminPage.getByRole('listitem').filter({ hasText: 'Review and approval' })).toContainText('Set by each state');
  } finally {
    await db.query('UPDATE approval_workflows SET is_active = false WHERE state_id = $1 AND is_active AND program_id IS NULL', [PLACES.ak.id]);
    await db.query('UPDATE approval_workflows SET is_active = true WHERE id = $1', [original.id]);
    await ctx.close();
    await adminCtx.close();
  }
});
