import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { meetingGaps, meetingSchema, periodFor } from '../src/modules/meetings/rules.js';
import { parseDataUrl, storeFile, stripJpegMetadata } from '../src/modules/evidence/files.js';
import { photoWindow, missingSpots } from '../src/modules/evidence/routes.js';
import { planChecklist } from '../src/modules/cqi/checklist.js';
import { photoSpotsFromTemplate, templateContentSchema } from '../src/modules/cqi/templates.js';

// A tiny JPEG: SOI, APP0 (JFIF), APP1 (EXIF with a fake GPS text), COM, then SOS and data, EOI.
function jpegWithExif() {
  const seg = (marker, body) => {
    const len = Buffer.alloc(2);
    len.writeUInt16BE(body.length + 2);
    return Buffer.concat([Buffer.from([0xff, marker]), len, body]);
  };
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    seg(0xe0, Buffer.from('JFIF\0\x01\x01')),
    seg(0xe1, Buffer.from('Exif\0\0GPS 4.9N 8.3E')),
    seg(0xfe, Buffer.from('taken at St Luke')),
    seg(0xdb, Buffer.from([0, 1, 2, 3])),
    Buffer.from([0xff, 0xda, 0x00, 0x04, 0x01, 0x02, 0x10, 0x20, 0x30, 0xff, 0xd9])
  ]);
}

test('meetings: a meeting counts once attendance, what was reviewed and decisions are filled', () => {
  assert.deepEqual(meetingGaps({ attended_count: 0, plans: [], decisions: '' }), ['how many attended', 'what was reviewed', 'the decisions']);
  assert.deepEqual(meetingGaps({ attended_count: 8, plans: [{ reviewed: 'VL coverage, 72%' }], decisions: 'Keep the phone reminders.' }), []);
  assert.deepEqual(meetingGaps({ attended_count: 8, plans: [{ reviewed: 'x' }], decisions: 'ok' }), ['the decisions']);
});

test('meetings: periods are calendar months or quarters', () => {
  const day = new Date(Date.UTC(2026, 11, 14));
  assert.deepEqual(periodFor('quarterly', day), { start: '2026-10-01', end: '2026-12-31', label: 'Oct to Dec 2026' });
  assert.deepEqual(periodFor('monthly', day), { start: '2026-12-01', end: '2026-12-31', label: 'Dec 2026' });
  assert.equal(periodFor('quarterly', new Date(Date.UTC(2027, 1, 28))).start, '2027-01-01');
});

test('meetings: the form is checked', () => {
  const ok = meetingSchema.safeParse({
    facility_id: '33333333-3333-4333-8333-333333333333', meeting_date: '2026-12-10', meeting_type: 'quarterly',
    attended_count: 9, roles_present: ['Nurse'], decisions: 'Keep going.', plans: [], action_points: [{ text: 'Print due lists', person: 'Grace' }]
  });
  assert.equal(ok.success, true);
  assert.equal(ok.data.action_points[0].make_activity, false);
  const bad = meetingSchema.safeParse({ facility_id: 'x', meeting_date: '10/12/2026', meeting_type: 'weekly' });
  assert.equal(bad.success, false);
});

test('files: only real JPEG photos, or PDF where allowed, up to 4 MB', () => {
  const jpeg = jpegWithExif();
  assert.equal(parseDataUrl(`data:image/jpeg;base64,${jpeg.toString('base64')}`).mime, 'image/jpeg');
  assert.match(parseDataUrl(`data:image/png;base64,${jpeg.toString('base64')}`).problem, /photo/);
  assert.match(parseDataUrl(`data:image/jpeg;base64,${Buffer.from('<html>').toString('base64')}`).problem, /not a real/);
  const pdf = Buffer.from('%PDF-1.4 sheet');
  assert.match(parseDataUrl(`data:application/pdf;base64,${pdf.toString('base64')}`).problem, /photo/);
  assert.equal(parseDataUrl(`data:application/pdf;base64,${pdf.toString('base64')}`, ['image/jpeg', 'application/pdf']).mime, 'application/pdf');
  assert.match(parseDataUrl('not a file').problem, /did not arrive/);
});

test('files: the place a photo was taken and other metadata are removed', async () => {
  const clean = stripJpegMetadata(jpegWithExif());
  const text = clean.toString('latin1');
  assert.ok(!text.includes('GPS'));
  assert.ok(!text.includes('Exif'));
  assert.ok(!text.includes('St Luke'));
  assert.ok(text.includes('JFIF'));
  assert.deepEqual([...clean.subarray(-2)], [0xff, 0xd9]);

  const dir = await mkdtemp(path.join(os.tmpdir(), 'cqi-up-'));
  process.env.UPLOAD_DIR = dir;
  try {
    const saved = await storeFile({ mime: 'image/jpeg', buffer: jpegWithExif() });
    assert.match(saved.key, /^[0-9a-f-]{36}\.jpg$/);
    const onDisk = await readFile(path.join(dir, saved.key));
    assert.ok(!onDisk.toString('latin1').includes('GPS'));
  } finally {
    delete process.env.UPLOAD_DIR;
    await rm(dir, { recursive: true, force: true });
  }
});

test('photos: before while writing, after while the plan runs', () => {
  assert.equal(photoWindow({ approval_status: 'draft' }, 'before'), null);
  assert.match(photoWindow({ approval_status: 'approved' }, 'before'), /being written/);
  assert.match(photoWindow({ approval_status: 'draft' }, 'after'), /approved/);
  assert.equal(photoWindow({ approval_status: 'approved', implementation_status: 'in_progress' }, 'after'), null);
  assert.match(photoWindow({ approval_status: 'approved', implementation_status: 'completed' }, 'after'), /locked/);
  const spots = [{ key: 'bins', label: 'Waste bins' }, { key: 'sharps', label: 'Sharps box' }];
  assert.deepEqual(missingSpots(spots, [{ purpose: 'before', spot_key: 'bins' }], 'before'), [spots[1]]);
});

test('photos: the submit checklist asks for a before photo of every spot, only when the plan has spots', () => {
  const plan = { description: 'x'.repeat(30), gap_source: 'dqa', photo_spots: [{ key: 'bins', label: 'Waste bins' }] };
  const withSpots = planChecklist(plan, [], [], [], []);
  const check = withSpots.checks.find((c) => c.key === 'before_photos');
  assert.deepEqual(check.issues, ['Add a before photo: Waste bins']);
  assert.equal(planChecklist(plan, [], [], [], ['bins']).checks.find((c) => c.key === 'before_photos').ok, true);
  assert.equal(planChecklist({ ...plan, photo_spots: null }).checks.some((c) => c.key === 'before_photos'), false);
});

test('templates: "Numbers and photos" needs at least one photo spot', () => {
  const base = { causes: [], objectives: [], activities: [] };
  assert.equal(templateContentSchema.safeParse({ ...base, evidence: 'numbers_and_photos' }).success, false);
  const content = { ...base, evidence: 'numbers_and_photos', photo_spots: [{ key: 'bins', label: 'Waste segregation bins' }] };
  assert.equal(templateContentSchema.safeParse(content).success, true);
  assert.deepEqual(photoSpotsFromTemplate(content), [{ key: 'bins', label: 'Waste segregation bins' }]);
  assert.equal(photoSpotsFromTemplate({ ...base }), null);
});

test('run chart: the report uses the same shift rule as the page', async () => {
  const { runSignal } = await import('../src/modules/cqi/resultsRules.js');
  assert.equal(runSignal([60]).text, 'Too few verified numbers');
  const flat = runSignal([60, 62, 61]);
  assert.equal(flat.median, 61);
  assert.equal(flat.text, 'No shift yet');
  // Six months in a row above the median of all the verified numbers.
  const up = runSignal([60, 61, 59, 58, 57, 80, 81, 82, 83, 84, 85, 62]);
  assert.equal(up.shift.side, 'above');
  assert.equal(up.shift.count, 6);
  assert.match(up.text, /^Shift: 6 points above/);
});
