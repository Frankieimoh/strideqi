import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../../config/db.js';
import { requireAuth } from '../../middleware/auth.js';
import { audit } from '../shared/admin.js';
import { asyncRoute, canAccessFacility, canViewPlan } from '../shared/scope.js';
import { MAX_PHOTO_SPOTS } from '../cqi/templates.js';
import { logFileAccess, parseDataUrl, readStoredFile, removeStoredFile, storeFile } from './files.js';

// Before and after photos on a plan, and meeting attendance sheets (board 16).
// Mounted before the app's 1 MB JSON limit, with its own 6 MB limit, because
// a photo arrives as a data URL.
//   GET    /api/evidence/plans/:planId/photos       photo spots and photo list (no file data)
//   PUT    /api/evidence/plans/:planId/photo-spots  Focal Person turns photos on or off, names the spots
//   POST   /api/evidence/plans/:planId/photos       Focal Person adds a before or after photo
//   POST   /api/evidence/meetings/:id/attendance    Focal Person adds an attendance sheet photo or PDF
//   GET    /api/evidence/files/:id                  the file itself; every view is logged
//   DELETE /api/evidence/files/:id                  Focal Person removes a file not yet verified

const router = Router();
router.use(requireAuth);

const uuid = z.string().uuid();
export const MAX_PER_SPOT = 3;
export const MAX_ATTENDANCE_FILES = 3;
const EDITABLE = ['draft', 'revision_required'];
const COMPLETED = ['completed', 'closed'];

async function isFocalOf(client, userId, facilityId) {
  const r = await client.query(
    `SELECT 1 FROM user_role_assignments a JOIN roles r ON r.id = a.role_id
     WHERE a.user_id = $1 AND r.code = 'facility_focal' AND a.scope_type = 'facility' AND a.facility_id = $2`,
    [userId, facilityId]
  );
  return r.rowCount > 0;
}

const loadPlan = async (client, id) => (await client.query(
  `SELECT p.id, p.facility_id, p.is_example, p.approval_status, p.implementation_status, p.photo_spots,
          p.template_version_id, v.content->>'evidence' AS template_evidence
   FROM cqi_plans p LEFT JOIN cqi_template_versions v ON v.id = p.template_version_id WHERE p.id = $1`,
  [id]
)).rows[0] || null;

/** When each kind of photo can be added: before while writing the plan, after while it runs. */
export function photoWindow(plan, purpose) {
  if (purpose === 'before') {
    return EDITABLE.includes(plan.approval_status) ? null : 'Before photos are added while the plan is being written.';
  }
  if (plan.approval_status !== 'approved') return 'After photos are added once the plan is approved.';
  if (COMPLETED.includes(plan.implementation_status)) return 'The plan is completed, so its photos are locked.';
  return null;
}

/** What is missing, in plain words: the spots with no photo for this purpose. */
export function missingSpots(spots, photos, purpose) {
  const have = new Set(photos.filter((p) => p.purpose === purpose).map((p) => p.spot_key));
  return (spots || []).filter((s) => !have.has(s.key));
}

export async function planPhotos(client, planId) {
  return (await client.query(
    `SELECT x.id, x.purpose, x.spot_key, x.caption, x.mime_type, x.size_bytes, x.uploaded_at,
            u.full_name AS uploaded_by_name, x.verified_at, vu.full_name AS verified_by_name
     FROM cqi_attachments x LEFT JOIN users u ON u.id = x.uploaded_by LEFT JOIN users vu ON vu.id = x.verified_by
     WHERE x.plan_id = $1 AND x.purpose IN ('before', 'after') ORDER BY x.uploaded_at, x.id`,
    [planId]
  )).rows;
}

router.get('/plans/:planId/photos', asyncRoute(async (req, res) => {
  if (!uuid.safeParse(req.params.planId).success) return res.status(400).json({ error: 'Invalid plan ID' });
  const plan = await loadPlan(pool, req.params.planId);
  if (!plan) return res.sendStatus(404);
  if (!(await canViewPlan(req.user.id, plan))) return res.sendStatus(403);
  const photos = await planPhotos(pool, plan.id);
  const focal = await isFocalOf(pool, req.user.id, plan.facility_id);
  res.json({
    spots: plan.photo_spots || [],
    template_requires: plan.template_evidence === 'numbers_and_photos',
    photos,
    can_add_before: focal && !plan.is_example && !photoWindow(plan, 'before'),
    can_add_after: focal && !plan.is_example && !photoWindow(plan, 'after'),
    can_change_spots: focal && !plan.is_example && EDITABLE.includes(plan.approval_status),
    missing_before: missingSpots(plan.photo_spots, photos, 'before'),
    missing_after: missingSpots(plan.photo_spots, photos, 'after')
  });
}));

const spotsBody = z.object({
  spots: z.array(z.object({
    key: z.string().regex(/^[a-z0-9_]{1,60}$/).optional(),
    label: z.string().trim().min(3, 'Name each photo spot in a few words.').max(120)
  })).max(MAX_PHOTO_SPOTS).nullable()
});

const keyFor = (label, used) => {
  const base = label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 50) || 'spot';
  let key = base;
  for (let n = 2; used.has(key); n += 1) key = `${base}_${n}`;
  used.add(key);
  return key;
};

router.put('/plans/:planId/photo-spots', asyncRoute(async (req, res) => {
  if (!uuid.safeParse(req.params.planId).success) return res.status(400).json({ error: 'Invalid plan ID' });
  const body = spotsBody.safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: body.error.issues[0].message });
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const plan = await loadPlan(c, req.params.planId);
    if (!plan) { await c.query('ROLLBACK'); return res.sendStatus(404); }
    if (plan.is_example || !(await isFocalOf(c, req.user.id, plan.facility_id))) {
      await c.query('ROLLBACK');
      return res.status(403).json({ error: 'Only the facility\'s CQI Focal Person sets the photo spots.' });
    }
    if (!EDITABLE.includes(plan.approval_status)) {
      await c.query('ROLLBACK');
      return res.status(409).json({ error: 'Photo spots are set while the plan is being written.' });
    }
    const wanted = body.data.spots && body.data.spots.length ? body.data.spots : null;
    if (!wanted && plan.template_evidence === 'numbers_and_photos') {
      await c.query('ROLLBACK');
      return res.status(400).json({ error: 'This plan\'s template asks for before and after photos, so keep at least one spot.' });
    }
    const used = new Set();
    const spots = wanted ? wanted.map((s) => {
      if (s.key && !used.has(s.key)) { used.add(s.key); return { key: s.key, label: s.label }; }
      return { key: keyFor(s.label, used), label: s.label };
    }) : null;
    // A spot that is taken away loses its before photos too.
    const gone = (plan.photo_spots || []).filter((s) => !(spots || []).some((n) => n.key === s.key)).map((s) => s.key);
    const files = gone.length ? (await c.query(
      `DELETE FROM cqi_attachments WHERE plan_id = $1 AND spot_key = ANY($2::text[]) RETURNING storage_key`, [plan.id, gone]
    )).rows : [];
    await c.query('UPDATE cqi_plans SET photo_spots = $2::jsonb, updated_at = now() WHERE id = $1', [plan.id, spots ? JSON.stringify(spots) : null]);
    await audit(c, req.user.id, 'cqi.photo_spots_set', 'cqi_plan', plan.id, { spots: spots ? spots.length : 0, removed_photos: files.length });
    await c.query('COMMIT');
    await Promise.all(files.map((f) => removeStoredFile(f.storage_key)));
    res.json({ spots: spots || [], message: spots ? 'Photo spots saved.' : 'Photos turned off for this plan.' });
  } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
}));

const photoBody = z.object({
  purpose: z.enum(['before', 'after']),
  spot_key: z.string().regex(/^[a-z0-9_]{1,60}$/),
  caption: z.string().trim().max(300).optional().nullable(),
  data_url: z.string().max(7_000_000)
});

router.post('/plans/:planId/photos', asyncRoute(async (req, res) => {
  if (!uuid.safeParse(req.params.planId).success) return res.status(400).json({ error: 'Invalid plan ID' });
  const body = photoBody.safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: 'Choose a photo and the spot it shows.' });
  const file = parseDataUrl(body.data.data_url, ['image/jpeg']);
  if (file.problem) return res.status(400).json({ error: file.problem });
  const c = await pool.connect();
  let stored = null;
  try {
    await c.query('BEGIN');
    const plan = await loadPlan(c, req.params.planId);
    if (!plan) { await c.query('ROLLBACK'); return res.sendStatus(404); }
    if (plan.is_example || !(await isFocalOf(c, req.user.id, plan.facility_id))) {
      await c.query('ROLLBACK');
      return res.status(403).json({ error: 'Only the facility\'s CQI Focal Person adds photos.' });
    }
    const spot = (plan.photo_spots || []).find((s) => s.key === body.data.spot_key);
    if (!spot) { await c.query('ROLLBACK'); return res.status(400).json({ error: 'That photo spot is not on this plan.' }); }
    const closed = photoWindow(plan, body.data.purpose);
    if (closed) { await c.query('ROLLBACK'); return res.status(409).json({ error: closed }); }
    await c.query('SELECT id FROM cqi_plans WHERE id = $1 FOR UPDATE', [plan.id]);
    const count = (await c.query(
      'SELECT count(*)::int AS n FROM cqi_attachments WHERE plan_id = $1 AND purpose = $2 AND spot_key = $3',
      [plan.id, body.data.purpose, spot.key]
    )).rows[0].n;
    if (count >= MAX_PER_SPOT) {
      await c.query('ROLLBACK');
      return res.status(409).json({ error: `Each spot takes at most ${MAX_PER_SPOT} ${body.data.purpose} photos. Remove one first.` });
    }
    stored = await storeFile(file);
    const row = (await c.query(
      `INSERT INTO cqi_attachments (plan_id, storage_key, original_filename, mime_type, size_bytes, uploaded_by, purpose, spot_key, caption)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
      [plan.id, stored.key, `${body.data.purpose}-${spot.key}.jpg`, file.mime, stored.size, req.user.id,
        body.data.purpose, spot.key, body.data.caption || null]
    )).rows[0];
    await audit(c, req.user.id, 'cqi.photo_added', 'cqi_plan', plan.id, { attachment_id: row.id, purpose: body.data.purpose, spot_key: spot.key });
    await c.query('COMMIT');
    res.status(201).json({ id: row.id, message: `${body.data.purpose === 'before' ? 'Before' : 'After'} photo added: ${spot.label}.` });
  } catch (e) {
    await c.query('ROLLBACK');
    if (stored) await removeStoredFile(stored.key);
    throw e;
  } finally { c.release(); }
}));

const attendanceBody = z.object({ data_url: z.string().max(7_000_000), filename: z.string().trim().max(200).optional() });

router.post('/meetings/:id/attendance', asyncRoute(async (req, res) => {
  if (!uuid.safeParse(req.params.id).success) return res.status(400).json({ error: 'Invalid meeting ID' });
  const body = attendanceBody.safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: 'Choose a photo or PDF of the attendance sheet.' });
  const file = parseDataUrl(body.data.data_url, ['image/jpeg', 'application/pdf']);
  if (file.problem) return res.status(400).json({ error: file.problem });
  const c = await pool.connect();
  let stored = null;
  try {
    await c.query('BEGIN');
    const m = (await c.query('SELECT id, facility_id FROM cqi_meetings WHERE id = $1 FOR UPDATE', [req.params.id])).rows[0];
    if (!m) { await c.query('ROLLBACK'); return res.sendStatus(404); }
    if (!(await isFocalOf(c, req.user.id, m.facility_id))) {
      await c.query('ROLLBACK');
      return res.status(403).json({ error: 'Only the facility\'s CQI Focal Person adds the attendance sheet.' });
    }
    const n = (await c.query('SELECT count(*)::int AS n FROM cqi_attachments WHERE meeting_id = $1', [m.id])).rows[0].n;
    if (n >= MAX_ATTENDANCE_FILES) {
      await c.query('ROLLBACK');
      return res.status(409).json({ error: `A meeting takes at most ${MAX_ATTENDANCE_FILES} attendance files. Remove one first.` });
    }
    stored = await storeFile(file);
    const ext = file.mime === 'application/pdf' ? 'pdf' : 'jpg';
    const row = (await c.query(
      `INSERT INTO cqi_attachments (meeting_id, storage_key, original_filename, mime_type, size_bytes, uploaded_by, purpose)
       VALUES ($1, $2, $3, $4, $5, $6, 'attendance') RETURNING id`,
      [m.id, stored.key, `attendance-sheet.${ext}`, file.mime, stored.size, req.user.id]
    )).rows[0];
    await audit(c, req.user.id, 'meeting.attendance_added', 'cqi_meeting', m.id, { attachment_id: row.id });
    await c.query('COMMIT');
    res.status(201).json({ id: row.id, message: 'Attendance sheet added.' });
  } catch (e) {
    await c.query('ROLLBACK');
    if (stored) await removeStoredFile(stored.key);
    throw e;
  } finally { c.release(); }
}));

async function loadFile(client, id) {
  return (await client.query(
    `SELECT x.*, p.facility_id AS plan_facility_id, p.is_example, p.approval_status, p.implementation_status,
            m.facility_id AS meeting_facility_id
     FROM cqi_attachments x LEFT JOIN cqi_plans p ON p.id = x.plan_id LEFT JOIN cqi_meetings m ON m.id = x.meeting_id
     WHERE x.id = $1`,
    [id]
  )).rows[0] || null;
}

async function canSeeFile(userId, f) {
  if (f.plan_id) return canViewPlan(userId, { id: f.plan_id, facility_id: f.plan_facility_id, is_example: f.is_example });
  if (f.meeting_id) return canAccessFacility(userId, f.meeting_facility_id);
  return false;
}

router.get('/files/:id', asyncRoute(async (req, res) => {
  if (!uuid.safeParse(req.params.id).success) return res.status(400).json({ error: 'Invalid file ID' });
  const f = await loadFile(pool, req.params.id);
  if (!f) return res.sendStatus(404);
  if (!(await canSeeFile(req.user.id, f))) return res.sendStatus(403);
  let data;
  try {
    data = await readStoredFile(f.storage_key);
  } catch {
    return res.status(404).json({ error: 'The file is missing from the server.' });
  }
  await logFileAccess(pool, f.id, req.user.id, req.query.download ? 'download' : 'view');
  res.set({
    'Content-Type': f.mime_type,
    'Content-Length': String(data.length),
    'Cache-Control': 'private, no-store',
    'Content-Disposition': `${req.query.download ? 'attachment' : 'inline'}; filename="${f.original_filename.replace(/[^\w.-]/g, '_')}"`
  });
  res.send(data);
}));

router.delete('/files/:id', asyncRoute(async (req, res) => {
  if (!uuid.safeParse(req.params.id).success) return res.status(400).json({ error: 'Invalid file ID' });
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const f = await loadFile(c, req.params.id);
    if (!f) { await c.query('ROLLBACK'); return res.sendStatus(404); }
    const facilityId = f.plan_facility_id || f.meeting_facility_id;
    if (!(await isFocalOf(c, req.user.id, facilityId))) {
      await c.query('ROLLBACK');
      return res.status(403).json({ error: 'Only the facility\'s CQI Focal Person removes its files.' });
    }
    if (f.plan_id) {
      if (f.verified_at) { await c.query('ROLLBACK'); return res.status(409).json({ error: 'M&E has verified this photo, so it stays.' }); }
      const closed = photoWindow(f, f.purpose);
      if (closed) { await c.query('ROLLBACK'); return res.status(409).json({ error: closed }); }
    }
    await c.query('DELETE FROM cqi_attachments WHERE id = $1', [f.id]);
    await audit(c, req.user.id, 'evidence.file_removed', f.plan_id ? 'cqi_plan' : 'cqi_meeting', f.plan_id || f.meeting_id,
      { attachment_id: f.id, purpose: f.purpose });
    await c.query('COMMIT');
    await removeStoredFile(f.storage_key);
    res.json({ message: 'Removed.' });
  } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
}));

export default router;
