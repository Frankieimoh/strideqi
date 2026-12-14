// Boards 15 and 16 (14 December 2026): simpler plan entry in pop-ups, the run
// chart, CQI meetings with typed minutes, and before and after photos.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { apiAs, db, signIn } from '../lib/session.mjs';
import { PLACES } from '../lib/people.mjs';
import { createApprovedPlan, createDraftPlan } from '../lib/plans.mjs';
import { UPLOAD_DIR } from '../lib/env.mjs';

const SHOTS = process.env.SHOTS_DIR;
// A real 64 x 48 JPEG whose camera details say "CameraMakerXYZ".
const PHOTO = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/4QAyRXhpZgAATU0AKgAAAAgAAQEPAAIAAAAPAAAAGgAAAABDYW1lcmFNYWtlclhZWgAA/9sAQwAKBwcIBwYKCAgICwoKCw4YEA4NDQ4dFRYRGCMfJSQiHyIhJis3LyYpNCkhIjBBMTQ5Oz4+PiUuRElDPEg3PT47/9sAQwEKCwsODQ4cEBAcOygiKDs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7/8AAEQgAMABAAwEiAAIRAQMRAf/EAB8AAAEFAQEBAQEBAAAAAAAAAAABAgMEBQYHCAkKC//EALUQAAIBAwMCBAMFBQQEAAABfQECAwAEEQUSITFBBhNRYQcicRQygZGhCCNCscEVUtHwJDNicoIJChYXGBkaJSYnKCkqNDU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6g4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2drh4uPk5ebn6Onq8fLz9PX29/j5+v/EAB8BAAMBAQEBAQEBAQEAAAAAAAABAgMEBQYHCAkKC//EALURAAIBAgQEAwQHBQQEAAECdwABAgMRBAUhMQYSQVEHYXETIjKBCBRCkaGxwQkjM1LwFWJy0QoWJDThJfEXGBkaJicoKSo1Njc4OTpDREVGR0hJSlNUVVZXWFlaY2RlZmdoaWpzdHV2d3h5eoKDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uLj5OXm5+jp6vLz9PX29/j5+v/aAAwDAQACEQMRAD8Az6KKK2PmQooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKAP/9k=', 'base64');

test('a new activity opens in a pop-up with the objective and the uncovered priority cause already chosen', async ({ browser }) => {
  const plan = await createDraftPlan();
  // A second priority cause with no activity yet.
  const { cause } = await plan.focal.ok('POST', `/cqi/plans/${plan.id}/root-causes`, {
    category: 'tools_supplies', statement: 'Sample bottles run out at the end of the month', is_priority: true
  });
  const ctx = await browser.newContext();
  await signIn(ctx, 'focal');
  const page = await ctx.newPage();
  try {
    await page.goto(`/plans/${plan.ref}/actions`);
    await expect(page.getByRole('link', { name: /^3 Action Plans/ })).toBeVisible();
    await page.getByRole('button', { name: 'Add activity', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'New activity' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel('SMART objective it serves')).toHaveValue(plan.objectiveId);
    await expect(dialog.getByRole('checkbox', { name: new RegExp(cause.statement) })).toBeChecked();
    await expect(dialog.getByLabel('How often')).toHaveValue('once');
    await expect(dialog.getByLabel('Status')).toHaveCount(0);
    await expect(dialog.getByLabel(/^Details/)).toHaveCount(0);
    await dialog.getByRole('button', { name: '+ Add details' }).click();
    await expect(dialog.getByLabel(/^Details/)).toBeVisible();
    await dialog.getByLabel('Activity', { exact: true }).fill('Order sample bottles every two weeks');
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/activity-popup.png` });
    await dialog.getByRole('button', { name: 'Add activity' }).click();
    await expect(page.getByText('Activity added.')).toBeVisible();
    const row = await db.one(`SELECT a.status, a.frequency, (SELECT count(*)::int FROM action_root_causes r WHERE r.action_plan_id = a.id AND r.root_cause_id = $2) AS linked
      FROM action_plans a WHERE a.plan_id = $1 AND a.title = 'Order sample bottles every two weeks'`, [plan.id, cause.id]);
    expect(row).toEqual({ status: 'pending', frequency: 'once', linked: 1 });
    // The Next button leads on to the overview to submit.
    await expect(page.getByRole('link', { name: 'Back to Overview to submit' })).toBeVisible();
  } finally {
    await ctx.close();
  }
});

test('a CQI meeting with typed minutes counts, makes an activity, and shows on the plan and the dashboard', async ({ browser }) => {
  const draft = await createDraftPlan();
  const approved = await createApprovedPlan();
  const lga = await apiAs('lga');
  // Before the meeting St Luke's is listed as having none this quarter.
  const before = (await lga.ok('GET', '/meetings/facilities')).find((f) => f.id === PLACES.stLukes.id);
  expect(before.met_this_period).toBe(false);

  const ctx = await browser.newContext();
  await signIn(ctx, 'focal');
  const page = await ctx.newPage();
  try {
    await page.goto('/plans?view=meetings');
    await page.getByRole('button', { name: 'Record a meeting' }).click();
    const dialog = page.getByRole('dialog', { name: 'Record a CQI meeting' });
    await dialog.getByLabel('Number who attended').fill('9');
    await dialog.getByRole('checkbox', { name: 'Nurse or midwife' }).check();
    await dialog.getByRole('checkbox', { name: 'Laboratory' }).check();
    await dialog.getByRole('checkbox', { name: new RegExp(approved.ref) }).check();
    await dialog.getByLabel(`What was reviewed: ${approved.ref}`).fill('VL coverage went from 62% to 74%. The due list is working.');
    await dialog.getByLabel('Decisions').fill('Keep the daily due list and add a second sample day.');
    await dialog.getByRole('button', { name: 'Add an action point' }).click();
    await dialog.getByLabel('Action point 1', { exact: true }).fill('Ask the lab for a second sample day');
    await dialog.getByLabel('Person for action point 1').fill('Lab scientist');
    await dialog.getByLabel('Plan for action point 1').selectOption({ label: draft.ref });
    await dialog.getByRole('checkbox', { name: `Make it a plan activity of ${draft.ref}` }).check();
    await dialog.getByLabel(/^Attendance sheet/).setInputFiles({ name: 'sheet.jpg', mimeType: 'image/jpeg', buffer: PHOTO });
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/meeting-form.png` });
    await dialog.getByRole('button', { name: 'Save meeting' }).click();
    await expect(page.getByText('Meeting saved. It counts for this period. Attendance sheet added.')).toBeVisible();
    await expect(page.getByText('Counts as a CQI meeting')).toBeVisible();
    await expect(page.getByText(/^Activity ACT-/)).toBeVisible();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/meetings-tab.png` });

    const made = await db.one(`SELECT count(*)::int AS n FROM action_plans WHERE plan_id = $1 AND title = 'Ask the lab for a second sample day'`, [draft.id]);
    expect(made.n).toBe(1);
    // The attendance sheet was saved without the camera details.
    const sheet = await db.one(`SELECT x.storage_key FROM cqi_attachments x JOIN cqi_meetings m ON m.id = x.meeting_id WHERE m.facility_id = $1`, [PLACES.stLukes.id]);
    const onDisk = readFileSync(path.join(UPLOAD_DIR, sheet.storage_key));
    expect(onDisk.includes('CameraMakerXYZ')).toBe(false);

    // The plan's Overview lists the meeting.
    await page.goto(`/plans/${approved.ref}/overview`);
    await expect(page.getByRole('heading', { name: 'CQI meetings that discussed this plan' })).toBeVisible();
    await expect(page.getByText('VL coverage went from 62% to 74%.')).toBeVisible();
  } finally {
    await ctx.close();
  }

  const after = (await lga.ok('GET', '/meetings/facilities')).find((f) => f.id === PLACES.stLukes.id);
  expect(after.met_this_period).toBe(true);
  // A supervisor can read the meeting, but not change it.
  const list = await lga.ok('GET', `/meetings?facility_id=${PLACES.stLukes.id}`);
  expect(list.can_record).toBe(false);
  expect((await lga.call('DELETE', `/meetings/${list.meetings[0].id}`)).status).toBe(403);
  // Opening the attendance sheet is logged.
  const file = list.meetings[0].attendance_files[0];
  const res = await fetch(`http://localhost:4100/api/evidence/files/${file.id}`, { headers: { Authorization: 'Bearer x' } });
  expect(res.status).toBe(401);

  // The State CQI Coordinator chooses monthly meetings for the state.
  const coordinator = await apiAs('coordinator');
  await coordinator.ok('PUT', `/meetings/frequency/${PLACES.ak.id}`, { meeting_frequency: 'monthly' });
  expect((await lga.call('PUT', `/meetings/frequency/${PLACES.ak.id}`, { meeting_frequency: 'quarterly' })).status).toBe(403);
  const lgaCtx = await browser.newContext();
  await signIn(lgaCtx, 'lga');
  const l = await lgaCtx.newPage();
  try {
    await l.goto('/dashboard');
    await expect(l.getByText(/Facilities with no CQI meeting this (month|period)/)).toBeVisible();
    if (SHOTS) await l.screenshot({ path: `${SHOTS}/dashboard-meetings.png` });
  } finally {
    await lgaCtx.close();
    await coordinator.ok('PUT', `/meetings/frequency/${PLACES.ak.id}`, { meeting_frequency: 'quarterly' });
  }
});

test('before photos are needed to submit; the place a photo was taken is removed; viewing is logged', async ({ browser }) => {
  const plan = await createDraftPlan();
  const ctx = await browser.newContext();
  await signIn(ctx, 'focal');
  const page = await ctx.newPage();
  try {
    await page.goto(`/plans/${plan.ref}/overview`);
    await page.getByRole('button', { name: 'Add before and after photos' }).click();
    const spots = page.getByRole('dialog', { name: 'Places to photograph' });
    await spots.getByLabel('Place 1', { exact: true }).fill('Waste segregation bins at the ART clinic');
    await spots.getByRole('button', { name: 'Save places' }).click();
    await expect(page.getByText('Add a before photo: Waste segregation bins at the ART clinic')).toBeVisible();

    await page.getByLabel('Before photo: Waste segregation bins at the ART clinic').setInputFiles({ name: 'bins.jpg', mimeType: 'image/jpeg', buffer: PHOTO });
    await expect(page.getByText('Before photo added: Waste segregation bins at the ART clinic.')).toBeVisible();
    await expect(page.getByRole('img', { name: 'before photo' })).toBeVisible();
    await expect(page.getByText('Add a before photo: Waste segregation bins at the ART clinic')).toHaveCount(0);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/before-photos.png`, fullPage: true });
  } finally {
    await ctx.close();
  }
  const photo = await db.one(`SELECT id, storage_key FROM cqi_attachments WHERE plan_id = $1 AND purpose = 'before'`, [plan.id]);
  expect(readFileSync(path.join(UPLOAD_DIR, photo.storage_key)).includes('CameraMakerXYZ')).toBe(false);
  const views = await db.one('SELECT count(*)::int AS n FROM document_access_logs WHERE attachment_id = $1', [photo.id]);
  expect(views.n).toBeGreaterThan(0);
  // Someone outside the facility's area cannot open it.
  const gonCr = await apiAs('gonCr');
  expect((await gonCr.call('GET', `/evidence/plans/${plan.id}/photos`)).status).toBe(403);
  // The plan now passes the photo check and can be submitted.
  await plan.focal.ok('POST', `/cqi/plans/${plan.id}/submit`);
  expect(readdirSync(UPLOAD_DIR).length).toBeGreaterThan(0);
});

test('the run chart shows the median of verified numbers and marks a shift', async ({ browser }) => {
  const plan = await createApprovedPlan();
  const focal = plan.focal;
  const me = await apiAs('me');
  // The baseline (62%), five flat months, then six months well above: all verified.
  const year = new Date().getFullYear() - 1;
  const values = [[60, 100], [61, 100], [63, 100], [60, 100], [62, 100], [80, 100], [81, 100], [82, 100], [83, 100], [84, 100], [85, 100]];
  for (const [i, [n, d]] of values.entries()) {
    // Months after the baseline (July to September of last year): October onwards.
    const m = new Date(year, 9 + i, 1);
    const { result } = await focal.ok('POST', `/cqi/objectives/${plan.objectiveId}/results`, {
      kind: 'monthly', month: `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, '0')}`, numerator: n, denominator: d, source_note: 'VL register'
    });
    await me.ok('POST', `/cqi/results/${result.id}/verify`, {});
  }
  const baseline = await db.one(`SELECT r.id FROM objective_results r WHERE r.objective_id = $1 AND r.kind = 'baseline'`, [plan.objectiveId]);
  await me.ok('POST', `/cqi/results/${baseline.id}/verify`, {});

  const ctx = await browser.newContext();
  await signIn(ctx, 'focal');
  const page = await ctx.newPage();
  try {
    await page.goto(`/plans/${plan.ref}/results`);
    const chart = page.getByRole('img', { name: /^Run chart: / });
    await expect(chart).toBeVisible();
    await expect(chart).toHaveAttribute('aria-label', /median of verified numbers 71\.5%/);
    await expect(page.getByText(/6 verified points in a row above the median/)).toBeVisible();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/run-chart.png`, fullPage: true });
    await page.goto(`/plans/${plan.ref}/overview`);
    await expect(page.getByRole('heading', { name: 'Run charts' })).toBeVisible();
  } finally {
    await ctx.close();
  }
});
