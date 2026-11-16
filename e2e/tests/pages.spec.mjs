// Every main page opens for each role without errors.
import { test, expect } from '@playwright/test';
import { signIn } from '../lib/session.mjs';
import { createApprovedPlan } from '../lib/plans.mjs';

let ref;
test.beforeAll(async () => { ref = (await createApprovedPlan()).ref; });

const pages = [
  ['admin', '/dashboard', /Approval pipeline/],
  ['admin', '/users', /Users/],
  ['admin', '/locations', /Locations|Facilities/],
  ['admin', '/templates', /CQI Templates/],
  ['admin', '/reports', /Reports/],
  ['focal', '/plans', /CQI-AK-/],
  ['focal', 'PLAN/overview', /Where the plan is|Completing the plan/],
  ['focal', 'PLAN/causes', /Root causes/i],
  ['focal', 'PLAN/objectives', /Objective 1/i],
  ['focal', 'PLAN/actions', /Fixes:/],
  ['focal', 'PLAN/progress', /All activities/],
  ['focal', 'PLAN/results', /Results/],
  ['team', 'PLAN/progress', /Assigned to me|All activities/],
  ['lga', '/dashboard', /Approval pipeline|Needs your attention|attention/i],
  ['me', '/verification', /To verify/],
  ['coordinator', '/recommendations', /Recommendations/]
];

for (const [who, path, text] of pages) {
  test(`${path} opens for ${who}`, async ({ page, context }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await signIn(context, who);
    await page.goto(path.replace('PLAN', `/plans/${ref}`));
    await expect(page.locator('main')).toContainText(text);
    expect(errors, errors.join(' | ')).toEqual([]);
  });
}
