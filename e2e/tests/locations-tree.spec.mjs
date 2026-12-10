// Locations on the org unit tree (option A, agreed 10 December 2026): the
// tree shows each person their own area, each place shows what can be done
// there, and the Facilities tab filters by one Area box.
import { test, expect } from '@playwright/test';
import { signIn } from '../lib/session.mjs';

const SHOTS = process.env.SHOTS_DIR;

async function open(browser, who, path = '/locations') {
  const ctx = await browser.newContext();
  await signIn(ctx, who);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(path);
  return { ctx, page, errors };
}

test('the Super Administrator works from the tree: a state, an LGA, a facility', async ({ browser }) => {
  const { ctx, page, errors } = await open(browser, 'admin');
  try {
    await expect(page.getByRole('tab', { name: 'Org units', selected: true })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'States' })).toHaveCount(0);
    const tree = page.getByRole('region', { name: 'Places' });
    const panel = page.getByRole('region', { name: 'Chosen place' });
    await expect(panel.getByRole('heading', { name: /Nigeria/ })).toBeVisible();
    await expect(panel.getByText('Add a state')).toBeVisible();

    // A state: switch and import, as the States tab had.
    await tree.getByRole('button', { name: /^Akwa Ibom/ }).click();
    await expect(panel.getByRole('heading', { name: /Akwa Ibom/ })).toBeVisible();
    await expect(panel.getByRole('button', { name: 'Switch off' })).toBeVisible();
    await expect(panel.getByRole('button', { name: /Import/ })).toBeVisible();

    // An LGA: its facilities and a button to add one there.
    await tree.getByRole('button', { name: 'Open Akwa Ibom' }).click();
    await tree.getByRole('button', { name: /^Uyo/ }).click();
    await expect(panel.getByRole('button', { name: 'Add a facility in Uyo' })).toBeVisible();
    await expect(panel.getByRole('table', { name: 'Facilities in this LGA' })).toContainText("St. Luke's Hospital Anua");
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/tree-lga.png`, fullPage: true });
    await panel.getByRole('button', { name: 'Add a facility in Uyo' }).click();
    await expect(page.getByLabel('LGA')).toHaveValue(/.+/);

    // A facility: its details and the edit panel.
    await tree.getByRole('button', { name: 'Open Uyo' }).click();
    await tree.getByRole('button', { name: /^St\. Luke's Hospital Anua/ }).click();
    await expect(panel.getByRole('button', { name: 'Edit details' })).toBeVisible();
    await expect(panel.getByText('Facility CQI Focal Person: ')).toBeVisible();
    expect(errors).toEqual([]);
  } finally {
    await ctx.close();
  }
});

test('each person sees the tree from their own place down', async ({ browser }) => {
  for (const [who, top, other] of [['coordinator', 'Akwa Ibom', 'Cross River'], ['lga', 'Uyo', 'Eket']]) {
    const { ctx, page, errors } = await open(browser, who);
    try {
      const tree = page.getByRole('region', { name: 'Places' });
      await expect(tree.getByRole('button', { name: new RegExp(`^${top}`) })).toBeVisible();
      await expect(tree.getByRole('button', { name: new RegExp(`^${other}`) })).toHaveCount(0);
      await expect(tree.getByRole('button', { name: /^Nigeria/ })).toHaveCount(0);
      const panel = page.getByRole('region', { name: 'Chosen place' });
      if (who === 'lga') {
        await expect(panel.getByRole('button', { name: /Add a facility/ })).toHaveCount(0);
        if (SHOTS) await page.screenshot({ path: `${SHOTS}/tree-lga-staff.png`, fullPage: true });
      } else {
        await expect(panel.getByRole('button', { name: 'Switch off' })).toHaveCount(0);
      }
      expect(errors).toEqual([]);
    } finally {
      await ctx.close();
    }
  }
});

test('the Facilities tab filters by one Area box and links to the tree', async ({ browser }) => {
  const { ctx, page, errors } = await open(browser, 'admin', '/locations?tab=facilities');
  try {
    await page.getByRole('textbox', { name: /^Area/ }).fill('Eket');
    await page.getByRole('option').getByRole('button', { name: /Eket/ }).click();
    await expect(page.getByText('Area: Eket LGA')).toBeVisible();
    await expect(page.getByRole('table')).toContainText('Ikot Ebok PHC');
    await expect(page.getByRole('table')).not.toContainText("St. Luke's Hospital Anua");
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/facilities-area.png`, fullPage: true });
    await page.getByRole('table').getByRole('button', { name: 'Eket' }).first().click();
    await expect(page.getByRole('region', { name: 'Chosen place' }).getByRole('heading', { name: /Eket/ })).toBeVisible();
    expect(errors).toEqual([]);
  } finally {
    await ctx.close();
  }
});
