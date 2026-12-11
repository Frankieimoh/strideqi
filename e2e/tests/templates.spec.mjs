// CQI Templates: ready-made templates open as a pop-up, and a plan started
// from one comes with targets, due dates and suggested owners (11 December 2026).
import { test, expect } from '@playwright/test';
import { apiAs, db, signIn } from '../lib/session.mjs';

const SHOTS = process.env.SHOTS_DIR;

test('a ready-made template opens as a pop-up and starts a plan with targets and due dates', async ({ browser }) => {
  // Migration 032 adds the ready-made TB screening as a draft: publish it.
  const admin = await apiAs('admin');
  const manage = await admin.ok('GET', '/cqi/templates/manage');
  const tb = manage.find((t) => t.title === 'TB screening');
  expect(tb.content.duration_weeks).toBe(8);
  if (tb.draft) await admin.ok('POST', `/cqi/templates/${tb.id}/publish`);

  // The Super Administrator opens it and sees the editor's new fields.
  const adminCtx = await browser.newContext();
  await signIn(adminCtx, 'admin');
  const adminPage = await adminCtx.newPage();
  await adminPage.goto('/templates');
  await adminPage.getByRole('button', { name: 'Open TB screening', exact: true }).click();
  const view = adminPage.getByRole('dialog', { name: 'TB screening', exact: true });
  await expect(view).toBeVisible();
  await view.getByRole('button', { name: /Activities and timeline/ }).click();
  await expect(view.getByText('Weeks 2–8')).toBeVisible();
  await view.getByRole('button', { name: 'Edit' }).click();
  const editor = adminPage.getByRole('dialog', { name: 'Edit: TB screening' });
  await expect(editor.getByLabel('Plan length in weeks')).toHaveValue('8');
  await expect(editor.getByLabel('Suggested person in charge').first()).toHaveValue('Facility in-charge');
  await adminPage.keyboard.press('Escape');
  await expect(editor).toBeHidden();
  await adminCtx.close();

  // The Focal Person opens it from the library and starts a plan.
  const ctx = await browser.newContext();
  await signIn(ctx, 'focal');
  const page = await ctx.newPage();
  try {
    await page.goto('/templates');
    await page.getByRole('button', { name: 'Open TB screening', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'TB screening', exact: true });
    await dialog.getByRole('button', { name: /Objectives and measures/ }).click();
    await expect(dialog.getByText('Attendees screened for TB', { exact: true })).toBeVisible();
    await expect(dialog.getByText('95% within 8 weeks')).toBeVisible();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/template-popup.png` });

    await dialog.getByRole('button', { name: 'Start a plan from this template' }).click();
    await expect(page).toHaveURL(/\/plans\/new\?template=/);
    await expect(page.getByRole('radio', { name: /^Standard template.*TB screening(?! at)/ })).toHaveAttribute('aria-checked', 'true');
    await page.getByLabel('Plan start date').fill('2026-12-14');
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/template-new-plan.png`, fullPage: true });
    await page.getByRole('button', { name: 'Create draft plan' }).click();
    await expect(page).toHaveURL(/\/plans\/CQI-.*\/overview/);
    const ref = decodeURIComponent(page.url().match(/plans\/([^/]+)\/overview/)[1]);

    const plan = await db.one('SELECT id FROM cqi_plans WHERE reference_no = $1', [ref]);
    const objectives = (await db.query(
      `SELECT statement, target::float AS target, to_char(target_date, 'YYYY-MM-DD') AS target_date, baseline,
              numerator_definition, data_source FROM cqi_objectives WHERE plan_id = $1 ORDER BY statement`, [plan.id]));
    const screened = objectives.find((o) => o.statement.startsWith('Increase the proportion of OPD'));
    expect(screened.target).toBe(95);
    expect(screened.target_date).toBe('2027-02-07');
    expect(screened.baseline).toBeNull();
    expect(screened.numerator_definition).toBe('Attendees screened for TB');

    const actions = (await db.query(
      `SELECT title, to_char(due_date, 'YYYY-MM-DD') AS due_date, suggested_owner, assigned_to
       FROM action_plans WHERE plan_id = $1`, [plan.id]));
    const screener = actions.find((a) => a.title.startsWith('Place a trained TB screener'));
    expect(screener.due_date).toBe('2026-12-20');
    expect(screener.suggested_owner).toBe('Facility in-charge');
    expect(screener.assigned_to).toBeNull();

    // The plan shows the suggestion and how the objective is measured.
    await page.goto(`/plans/${ref}/actions`);
    await expect(page.getByText('No responsible person yet (suggested: Facility in-charge)')).toBeVisible();
    await page.goto(`/plans/${ref}/objectives`);
    await expect(page.getByText(/How it is measured/).first()).toBeVisible();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/template-plan-objectives.png` });
  } finally {
    await ctx.close();
  }
});
