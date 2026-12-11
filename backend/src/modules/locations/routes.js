import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../../config/db.js';
import { requireAuth } from '../../middleware/auth.js';
import { audit, notify, PAGE_SIZES } from '../shared/admin.js';
import { GON_SEEN_SQL, PLAN_VIEW_SQL, canEditFacilitiesRole } from '../shared/permissions.js';
import { inScopeSql, viewerUnits } from '../orgunits/routes.js';
import { approvalLabel, progressStatus, quarterOf } from '../reports/rules.js';
import {
  COORDINATE_SOURCES, normalizeNhfr, nhfrProblem, toCoordinate, coordinateProblem, farFromState,
  samePoint, nameKey, bestCandidate, placeKey, closestName
} from './rules.js';

// Locations page: states, LGAs and facilities.
// Super Administrator: everything. State CQI Coordinator: facilities in their
// state. Other national, state and LGA roles: read-only within their scope.
// Facility roles do not use this page.

const router = Router();
router.use(requireAuth);

const uuid = z.string().uuid();
const OPEN_PLAN_SQL = `(p.approval_status IN ('draft','submitted','under_review','revision_required')
  OR (p.approval_status = 'approved' AND p.implementation_status NOT IN ('completed','closed')))`;

async function viewerOf(client, userId) {
  const roles = (await client.query(
    `SELECT r.code, a.scope_type, a.state_id, a.lga_id FROM user_role_assignments a JOIN roles r ON r.id = a.role_id WHERE a.user_id = $1`,
    [userId])).rows;
  const isSuper = roles.some((r) => r.code === 'super_admin');
  const national = roles.some((r) => r.scope_type === 'national');
  const states = [...new Set(roles.filter((r) => r.scope_type === 'state').map((r) => r.state_id))];
  const lgas = [...new Set(roles.filter((r) => r.scope_type === 'lga').map((r) => r.lga_id))];
  const editStates = [...new Set(roles.filter((r) => canEditFacilitiesRole(r.code) && r.scope_type === 'state').map((r) => r.state_id))];
  return {
    isSuper, national, states, lgas, editStates,
    canView: national || states.length > 0 || lgas.length > 0,
    canEdit: isSuper || editStates.length > 0
  };
}

const canEditState = (v, stateId) => v.isSuper || v.editStates.includes(stateId);

// Facilities and LGAs this viewer can see: alias f for facilities, l for lgas.
const VISIBLE = `($1::boolean OR l.state_id = ANY($2::uuid[]) OR l.id = ANY($3::uuid[]))`;
const visibleArgs = (v) => [v.national, v.states, v.lgas];

const FACILITY_SQL = `
  SELECT f.id, f.name, f.facility_type, f.nhfr_code, f.latitude, f.longitude, f.coordinate_source, f.grid3_ref,
         f.is_active, f.closed_at, f.closed_reason, f.location_updated_at,
         f.org_unit_id AS unit_id, l.org_unit_id AS lga_unit_id,
         l.id AS lga_id, l.name AS lga_name, s.id AS state_id, s.name AS state_name, s.code AS state_code, s.is_active AS state_active,
         lu.full_name AS location_updated_by_name,
         (SELECT string_agg(u.full_name, ', ' ORDER BY u.full_name)
            FROM user_role_assignments a JOIN roles r ON r.id = a.role_id JOIN users u ON u.id = a.user_id
           WHERE a.facility_id = f.id AND r.code = 'facility_focal' AND u.is_active AND u.account_status = 'approved') AS focal,
         (SELECT count(DISTINCT a.user_id)::int
            FROM user_role_assignments a JOIN roles r ON r.id = a.role_id JOIN users u ON u.id = a.user_id
           WHERE a.facility_id = f.id AND r.code = 'facility_team_member' AND u.is_active AND u.account_status = 'approved') AS team,
         (SELECT count(*)::int FROM cqi_plans p WHERE p.facility_id = f.id AND ${OPEN_PLAN_SQL}) AS open_plans
    FROM facilities f
    JOIN lgas l ON l.id = f.lga_id
    JOIN states s ON s.id = l.state_id
    LEFT JOIN users lu ON lu.id = f.location_updated_by`;

export function locationOf(f) {
  if (f.latitude === null || f.latitude === undefined) return 'missing';
  if (f.coordinate_source === 'Field verified') return 'verified';
  if (f.coordinate_source === 'GRID3 provisional') return 'grid3';
  return 'other';
}

const shape = (v) => (f) => ({
  ...f,
  latitude: f.latitude === null ? null : Number(f.latitude),
  longitude: f.longitude === null ? null : Number(f.longitude),
  location: locationOf(f),
  can_edit: canEditState(v, f.state_id)
});

async function withClient(res, next, work) {
  const client = await pool.connect();
  try {
    await work(client);
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally {
    client.release();
  }
}

async function requireViewer(client, req, res, { edit = false, superOnly = false } = {}) {
  const v = await viewerOf(client, req.user.id);
  if (superOnly && !v.isSuper) { res.status(403).json({ error: 'Only the Super Administrator can do this.' }); return null; }
  if (edit && !v.canEdit) { res.status(403).json({ error: 'Only the Super Administrator and State CQI Coordinators change facility details.' }); return null; }
  if (!v.canView && !v.isSuper) { res.status(403).json({ error: 'Your facility is shown on My Profile.' }); return null; }
  return v;
}

// ---------- Overview ----------

router.get('/overview', (req, res, next) => withClient(res, next, async (client) => {
  const v = await requireViewer(client, req, res);
  if (!v) return;
  const t = (await client.query(
    `SELECT count(DISTINCT l.id)::int AS lgas,
            count(f.id) FILTER (WHERE f.is_active)::int AS facilities,
            count(f.id) FILTER (WHERE NOT f.is_active)::int AS closed,
            count(f.id) FILTER (WHERE f.is_active AND f.latitude IS NULL)::int AS without_location,
            count(f.id) FILTER (WHERE f.is_active AND f.nhfr_code IS NULL)::int AS without_code,
            count(f.id) FILTER (WHERE f.is_active AND f.coordinate_source = 'GRID3 provisional' AND f.latitude IS NOT NULL)::int AS grid3,
            count(f.id) FILTER (WHERE f.is_active AND f.coordinate_source = 'Field verified' AND f.latitude IS NOT NULL)::int AS verified,
            count(f.id) FILTER (WHERE f.is_active AND NOT EXISTS (
              SELECT 1 FROM user_role_assignments a JOIN roles r ON r.id = a.role_id JOIN users u ON u.id = a.user_id
               WHERE a.facility_id = f.id AND r.code = 'facility_focal' AND u.is_active AND u.account_status = 'approved'))::int AS without_focal
       FROM lgas l LEFT JOIN facilities f ON f.lga_id = l.id
      WHERE ${VISIBLE}`, visibleArgs(v))).rows[0];

  const states = (await client.query(
    `SELECT s.id, s.code, s.name, s.is_active,
            (SELECT count(*)::int FROM lgas l WHERE l.state_id = s.id) AS lgas,
            (SELECT count(*)::int FROM facilities f JOIN lgas l ON l.id = f.lga_id WHERE l.state_id = s.id AND f.is_active) AS facilities,
            (SELECT string_agg(u.full_name, ', ' ORDER BY u.full_name)
               FROM user_role_assignments a JOIN roles r ON r.id = a.role_id JOIN users u ON u.id = a.user_id
              WHERE r.code = 'state_coordinator' AND a.state_id = s.id AND u.is_active) AS coordinators
       FROM states s
      WHERE $1::boolean OR s.id = ANY($2::uuid[]) OR s.id IN (SELECT state_id FROM lgas WHERE id = ANY($3::uuid[]))
      ORDER BY s.name`, visibleArgs(v))).rows;

  const lgas = (await client.query(
    `SELECT l.id, l.name, l.state_id FROM lgas l WHERE ${VISIBLE} ORDER BY l.name`, visibleArgs(v))).rows;

  // Places in the viewer's area at each level of the org unit tree, so a new
  // level (for example wards) gets its own tile without a code change.
  const myUnits = (await viewerUnits(client, req.user.id)).units;
  const levels = (await client.query(
    `SELECT lv.code, lv.name, lv.plural_name, lv.depth,
            count(u.id) FILTER (WHERE u.is_open AND ${inScopeSql('u', '$1')})::int AS count
       FROM org_unit_levels lv LEFT JOIN org_units u ON u.level_id = lv.id
      GROUP BY lv.id ORDER BY lv.depth`, [myUnits])).rows;

  let grid3 = null;
  if (v.canEdit) {
    const g = (await client.query(
      `SELECT (SELECT count(*)::int FROM grid3_facilities) AS rows, gl.file_name, gl.loaded_at
         FROM (SELECT 1) x LEFT JOIN LATERAL (SELECT file_name, loaded_at FROM grid3_loads ORDER BY loaded_at DESC LIMIT 1) gl ON true`)).rows[0];
    grid3 = { rows: g.rows, file_name: g.file_name, loaded_at: g.loaded_at };
  }

  res.json({
    viewer: { super: v.isSuper, can_edit: v.canEdit, edit_states: v.isSuper ? states.map((s) => s.id) : v.editStates },
    tiles: t, levels, states, lgas, grid3
  });
}));

// ---------- Facilities ----------

const listQuery = z.object({
  stateId: uuid.optional(), lgaId: uuid.optional(), q: z.string().max(100).optional(),
  missing: z.enum(['any', 'code', 'location']).optional(),
  status: z.enum(['active', 'closed', 'all']).optional(),
  page: z.coerce.number().int().min(1).optional(),
  pageSize: z.coerce.number().int().optional()
});

router.get('/facilities', (req, res, next) => withClient(res, next, async (client) => {
  const v = await requireViewer(client, req, res);
  if (!v) return;
  const p = listQuery.safeParse(req.query);
  if (!p.success) return res.status(400).json({ error: 'Check the filters' });
  const d = p.data;
  const pageSize = PAGE_SIZES.includes(d.pageSize) ? d.pageSize : 20;
  const page = d.page || 1;
  const args = visibleArgs(v);
  const where = [VISIBLE];
  const add = (sql, val) => { args.push(val); where.push(sql.replace('$?', `$${args.length}`)); };
  if (d.stateId) add('l.state_id = $?', d.stateId);
  if (d.lgaId) add('l.id = $?', d.lgaId);
  if (d.q && d.q.trim()) add(`(f.name ILIKE $? OR f.nhfr_code ILIKE $?)`.replace('$?', `$${args.length + 1}`), `%${d.q.trim().replace(/[%_\\]/g, '\\$&')}%`);
  const status = d.status || 'active';
  if (status === 'active') where.push('f.is_active');
  if (status === 'closed') where.push('NOT f.is_active');
  if (d.missing === 'code') where.push('f.nhfr_code IS NULL');
  if (d.missing === 'location') where.push('f.latitude IS NULL');
  if (d.missing === 'any') where.push('(f.nhfr_code IS NULL OR f.latitude IS NULL)');
  const whereSql = where.join(' AND ');
  const total = (await client.query(`SELECT count(*)::int AS n FROM facilities f JOIN lgas l ON l.id = f.lga_id WHERE ${whereSql}`, args)).rows[0].n;
  args.push(pageSize, (page - 1) * pageSize);
  const rows = (await client.query(
    `${FACILITY_SQL} WHERE ${whereSql} ORDER BY s.name, l.name, f.name LIMIT $${args.length - 1} OFFSET $${args.length}`, args)).rows;
  res.json({ rows: rows.map(shape(v)), total, page, pageSize });
}));

// Every located facility in scope, for the map.
// The CQI project each facility is working on now, for the map label.
// "Now" = the newest plan that is not completed or rejected, preferring one in
// implementation, then one in review, then one being written. Only plans the
// viewer may open are given (same rule as the plan reports), and never the
// worked example. $1 = the viewer, $2 = the facility ids.
const PLAN_SEEN_SQL = `(
  ${PLAN_VIEW_SQL}
  OR ${GON_SEEN_SQL}
)`;

async function currentPlans(client, userId, facilityIds) {
  if (!facilityIds.length) return new Map();
  const rows = (await client.query(
    `WITH seen AS (
       SELECT p.id, p.facility_id, p.reference_no, p.title, p.approval_status, p.implementation_status, p.created_at,
              (SELECT max(o.target_date) FROM cqi_objectives o WHERE o.plan_id = p.id) AS ends_on,
              (SELECT st ->> 'role_code' FROM plan_approval_instances i JOIN cqi_plan_versions v ON v.id = i.plan_version_id,
                      jsonb_array_elements(i.workflow_snapshot -> 'steps') st
                WHERE v.plan_id = p.id AND i.status = 'pending' AND (st ->> 'step_order')::int = i.current_step
                ORDER BY i.started_at DESC LIMIT 1) AS stage_role,
              (SELECT round(avg(coalesce((
                  SELECT u.progress_percent FROM action_updates u
                   WHERE u.action_plan_id = a.id AND u.validation_status IN ('validated', 'self_reported')
                   ORDER BY u.created_at DESC LIMIT 1), 0)))
                 FROM action_plans a WHERE a.plan_id = p.id AND a.status <> 'cancelled') AS average_progress,
              (p.implementation_status IN ('completed', 'closed') OR p.approval_status = 'rejected') AS finished
         FROM cqi_plans p JOIN facilities f ON f.id = p.facility_id JOIN lgas l ON l.id = f.lga_id
        WHERE p.facility_id = ANY($2::uuid[]) AND NOT p.is_example AND ${PLAN_SEEN_SQL}
     ),
     ranked AS (
       SELECT *, row_number() OVER (PARTITION BY facility_id ORDER BY finished,
                CASE WHEN approval_status = 'approved' THEN 0
                     WHEN approval_status IN ('submitted', 'under_review') THEN 1
                     WHEN approval_status = 'revision_required' THEN 2 ELSE 3 END,
                created_at DESC, id) AS n,
              count(*) FILTER (WHERE NOT finished) OVER (PARTITION BY facility_id) AS open_count,
              count(*) FILTER (WHERE implementation_status IN ('completed', 'closed')) OVER (PARTITION BY facility_id) AS done_count
         FROM seen
     )
     SELECT * FROM ranked WHERE n = 1`,
    [userId, facilityIds])).rows;
  const out = new Map();
  for (const r of rows) {
    const entry = { current: null, open: Number(r.open_count), completed: Number(r.done_count) };
    if (!r.finished) {
      const day = (d) => (d ? (d instanceof Date ? d.toISOString() : String(d)).slice(0, 10) : '');
      const start = quarterOf(day(r.created_at));
      const end = quarterOf(day(r.ends_on));
      entry.current = {
        reference_no: r.reference_no,
        title: r.title,
        status: approvalLabel(r.approval_status, r.stage_role),
        progress: progressStatus(r),
        average_progress: r.approval_status === 'approved' ? Number(r.average_progress ?? 0) : null,
        period: end && end !== start ? `${start} to ${end}` : start,
        implementing: r.approval_status === 'approved'
      };
    }
    out.set(r.facility_id, entry);
  }
  return out;
}

router.get('/map', (req, res, next) => withClient(res, next, async (client) => {
  const v = await requireViewer(client, req, res);
  if (!v) return;
  const stateId = uuid.safeParse(req.query.stateId).success ? req.query.stateId : null;
  const lgaId = uuid.safeParse(req.query.lgaId).success ? req.query.lgaId : null;
  const rows = (await client.query(
    `SELECT f.id, f.name, f.latitude, f.longitude, f.coordinate_source, l.name AS lga_name, s.name AS state_name,
            EXISTS (SELECT 1 FROM user_role_assignments a JOIN roles r ON r.id = a.role_id JOIN users u ON u.id = a.user_id
                     WHERE a.facility_id = f.id AND r.code = 'facility_focal' AND u.is_active AND u.account_status = 'approved') AS has_focal
       FROM facilities f JOIN lgas l ON l.id = f.lga_id JOIN states s ON s.id = l.state_id
      WHERE ${VISIBLE} AND f.is_active AND f.latitude IS NOT NULL AND ($4::uuid IS NULL OR s.id = $4) AND ($5::uuid IS NULL OR l.id = $5)
      ORDER BY f.name`,
    [...visibleArgs(v), stateId, lgaId])).rows;
  // Facilities with no location cannot be drawn, but they are listed so the
  // person can see which ones still need a location.
  const unplaced = (await client.query(
    `SELECT f.id, f.name, l.name AS lga_name FROM facilities f JOIN lgas l ON l.id = f.lga_id
      WHERE ${VISIBLE} AND f.is_active AND f.latitude IS NULL AND ($4::uuid IS NULL OR l.state_id = $4) AND ($5::uuid IS NULL OR l.id = $5)
      ORDER BY f.name`,
    [...visibleArgs(v), stateId, lgaId])).rows;
  const plans = await currentPlans(client, req.user.id, [...rows, ...unplaced].map((r) => r.id));
  const planOf = (id) => plans.get(id) || { current: null, open: 0, completed: 0 };
  res.json({
    points: rows.map((r) => ({ id: r.id, name: r.name, lga: r.lga_name, state: r.state_name, lat: Number(r.latitude), lon: Number(r.longitude), verified: r.coordinate_source === 'Field verified', has_focal: r.has_focal, cqi: planOf(r.id) })),
    missing: unplaced.length,
    unplaced: unplaced.map((r) => ({ id: r.id, name: r.name, lga: r.lga_name, cqi: planOf(r.id) }))
  });
}));

async function loadFacility(client, v, id) {
  const r = await client.query(`${FACILITY_SQL} WHERE f.id = $4 AND ${VISIBLE}`, [...visibleArgs(v), id]);
  return r.rowCount ? shape(v)(r.rows[0]) : null;
}

router.get('/facilities/:id', (req, res, next) => withClient(res, next, async (client) => {
  const v = await requireViewer(client, req, res);
  if (!v) return;
  if (!uuid.safeParse(req.params.id).success) return res.status(400).json({ error: 'Invalid facility ID' });
  const f = await loadFacility(client, v, req.params.id);
  if (!f) return res.status(404).json({ error: 'Facility not found in your scope' });
  res.json(f);
}));

const coord = z.union([z.number(), z.string().max(30), z.null()]).optional();
const facilityBody = z.object({
  name: z.string().trim().min(3, 'Give the facility name').max(220).optional(),
  facilityType: z.string().trim().max(100).nullable().optional(),
  nhfrCode: z.string().max(40).nullable().optional(),
  lgaId: uuid.optional(),
  latitude: coord,
  longitude: coord,
  coordinateSource: z.enum(COORDINATE_SOURCES).nullable().optional(),
  grid3Ref: z.string().max(80).nullable().optional(),
  confirmFar: z.boolean().optional(),
  reason: z.string().trim().min(5, 'Give a reason of at least 5 characters').max(500)
}).strict();

// Checks and saves a new or changed facility. Sends the refusal and returns
// null when something is wrong; returns the facility id when saved.
async function saveFacility(client, req, res, v, existing, d) {
  const lgaId = d.lgaId || existing?.lga_id;
  if (!lgaId) { res.status(400).json({ error: 'Choose the LGA.' }); return null; }
  const lga = (await client.query(`SELECT l.id, l.name, l.state_id, s.name AS state_name FROM lgas l JOIN states s ON s.id = l.state_id WHERE l.id = $1`, [lgaId])).rows[0];
  if (!lga) { res.status(400).json({ error: 'Unknown LGA.' }); return null; }
  if (!canEditState(v, lga.state_id) || (existing && !canEditState(v, existing.state_id))) {
    res.status(403).json({ error: 'You can change facilities only in your own state.' }); return null;
  }

  const name = d.name !== undefined ? d.name.replace(/\s+/g, ' ') : existing?.name;
  if (!name) { res.status(400).json({ error: 'Give the facility name.' }); return null; }
  const twins = (await client.query(
    `SELECT id, name FROM facilities WHERE lga_id = $1 AND is_active AND ($2::uuid IS NULL OR id <> $2)`, [lgaId, existing?.id || null])).rows;
  if (twins.some((t) => nameKey(t.name) === nameKey(name))) {
    res.status(409).json({ error: `${lga.name} LGA already has a facility called ${name}.` }); return null;
  }

  const changes = {};
  const set = {};
  const put = (col, value, label) => {
    const old = existing ? existing[col] : null;
    const oldV = old === null || old === undefined ? null : String(old);
    const newV = value === null || value === undefined ? null : String(value);
    if (!existing || oldV !== newV) { set[col] = value; if (existing) changes[label] = [old, value]; }
  };
  put('name', name, 'name');
  if (d.facilityType !== undefined) put('facility_type', d.facilityType || null, 'type');
  put('lga_id', lgaId, 'lga');

  if (d.nhfrCode !== undefined) {
    const code = normalizeNhfr(d.nhfrCode);
    const problem = nhfrProblem(code);
    if (problem) { res.status(400).json({ error: problem }); return null; }
    if (code) {
      const clash = (await client.query(
        `SELECT name FROM facilities WHERE upper(trim(nhfr_code)) = upper($1) AND ($2::uuid IS NULL OR id <> $2)`, [code, existing?.id || null])).rows[0];
      if (clash) { res.status(409).json({ error: `NHFR code ${code} is already used by ${clash.name}.` }); return null; }
    }
    put('nhfr_code', code, 'nhfr_code');
  }

  if (d.latitude !== undefined || d.longitude !== undefined) {
    const lat = toCoordinate(d.latitude);
    const lon = toCoordinate(d.longitude);
    const problem = coordinateProblem(lat, lon);
    if (problem) { res.status(400).json({ error: problem }); return null; }
    const moved = !existing || !samePoint({ latitude: lat, longitude: lon }, existing) || (lat === null) !== (existing.latitude === null);
    if (moved) {
      const source = lat === null ? null : (d.coordinateSource || 'Other');
      if (existing && existing.coordinate_source === 'Field verified' && existing.latitude !== null && source !== 'Field verified') {
        res.status(409).json({ code: 'verified_location', error: 'This location was confirmed on a visit. Replace it only with another field-verified location.' }); return null;
      }
      if (lat !== null && !d.confirmFar) {
        const pts = (await client.query(
          `SELECT f.latitude, f.longitude FROM facilities f JOIN lgas l ON l.id = f.lga_id
            WHERE l.state_id = $1 AND f.latitude IS NOT NULL AND ($2::uuid IS NULL OR f.id <> $2)`, [lga.state_id, existing?.id || null])).rows;
        if (farFromState(lat, lon, pts)) {
          res.status(409).json({ code: 'far_from_state', error: `This point is far from the other facilities in ${lga.state_name}. Check the numbers, or save anyway if you are sure.` }); return null;
        }
      }
      put('latitude', lat, 'latitude');
      put('longitude', lon, 'longitude');
      put('coordinate_source', source, 'coordinate_source');
      set.location_updated_at = new Date();
      set.location_updated_by = req.user.id;
    } else if (d.coordinateSource !== undefined && lat !== null && existing && d.coordinateSource !== existing.coordinate_source) {
      if (existing.coordinate_source === 'Field verified') {
        res.status(409).json({ code: 'verified_location', error: 'This location was confirmed on a visit and stays field verified.' }); return null;
      }
      put('coordinate_source', d.coordinateSource, 'coordinate_source');
    }
  }

  if (d.grid3Ref !== undefined && d.grid3Ref) {
    const owner = (await client.query(`SELECT name FROM facilities WHERE grid3_ref = $1 AND ($2::uuid IS NULL OR id <> $2)`, [d.grid3Ref, existing?.id || null])).rows[0];
    if (owner) { res.status(409).json({ error: `That GRID3 record is already used for ${owner.name}.` }); return null; }
    put('grid3_ref', d.grid3Ref, 'grid3_ref');
  }

  if (existing && Object.keys(set).length === 0) { res.status(400).json({ error: 'Nothing has changed.' }); return null; }
  set.updated_at = new Date();

  let id = existing?.id;
  if (existing) {
    const cols = Object.keys(set);
    await client.query(`UPDATE facilities SET ${cols.map((c, i) => `${c} = $${i + 2}`).join(', ')} WHERE id = $1`, [id, ...cols.map((c) => set[c])]);
    await audit(client, req.user.id, 'facility_updated', 'facility', id, { reason: d.reason, changes });
  } else {
    const cols = Object.keys(set);
    id = (await client.query(
      `INSERT INTO facilities (${cols.join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`,
      cols.map((c) => set[c]))).rows[0].id;
    await audit(client, req.user.id, 'facility_created', 'facility', id, { reason: d.reason, name, lga: lga.name });
  }
  return id;
}

router.post('/facilities', (req, res, next) => withClient(res, next, async (client) => {
  const v = await requireViewer(client, req, res, { edit: true });
  if (!v) return;
  const p = facilityBody.safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: p.error.issues[0]?.message || 'Check the facility details' });
  if (!p.data.name) return res.status(400).json({ error: 'Give the facility name.' });
  await client.query('BEGIN');
  const id = await saveFacility(client, req, res, v, null, p.data);
  if (!id) { await client.query('ROLLBACK'); return; }
  await client.query('COMMIT');
  res.status(201).json(await loadFacility(client, v, id));
}));

router.put('/facilities/:id', (req, res, next) => withClient(res, next, async (client) => {
  const v = await requireViewer(client, req, res, { edit: true });
  if (!v) return;
  if (!uuid.safeParse(req.params.id).success) return res.status(400).json({ error: 'Invalid facility ID' });
  const p = facilityBody.safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: p.error.issues[0]?.message || 'Check the facility details' });
  await client.query('BEGIN');
  await client.query('SELECT id FROM facilities WHERE id = $1 FOR UPDATE', [req.params.id]);
  const existing = await loadFacility(client, v, req.params.id);
  if (!existing) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Facility not found in your scope' }); }
  if (!existing.is_active) { await client.query('ROLLBACK'); return res.status(409).json({ error: 'Reopen the facility before changing it.' }); }
  const id = await saveFacility(client, req, res, v, existing, p.data);
  if (!id) { await client.query('ROLLBACK'); return; }
  await client.query('COMMIT');
  res.json(await loadFacility(client, v, id));
}));

const reasonBody = z.object({ reason: z.string().trim().min(5, 'Give a reason of at least 5 characters').max(500) }).strict();

router.post('/facilities/:id/close', (req, res, next) => withClient(res, next, async (client) => {
  const v = await requireViewer(client, req, res, { edit: true });
  if (!v) return;
  const p = reasonBody.safeParse(req.body);
  if (!uuid.safeParse(req.params.id).success || !p.success) return res.status(400).json({ error: p.error?.issues[0]?.message || 'Invalid request' });
  await client.query('BEGIN');
  await client.query('SELECT id FROM facilities WHERE id = $1 FOR UPDATE', [req.params.id]);
  const f = await loadFacility(client, v, req.params.id);
  if (!f || !f.can_edit) { await client.query('ROLLBACK'); return res.status(f ? 403 : 404).json({ error: f ? 'You can close facilities only in your own state.' : 'Facility not found in your scope' }); }
  if (!f.is_active) { await client.query('ROLLBACK'); return res.status(409).json({ error: 'This facility is already closed.' }); }
  const staff = (await client.query(
    `SELECT count(DISTINCT a.user_id)::int AS n FROM user_role_assignments a JOIN users u ON u.id = a.user_id
      WHERE a.facility_id = $1 AND u.is_active`, [f.id])).rows[0].n;
  if (staff || f.open_plans) {
    await client.query('ROLLBACK');
    const parts = [staff ? `${staff} ${staff === 1 ? 'person still works' : 'people still work'} here` : '', f.open_plans ? `${f.open_plans} CQI ${f.open_plans === 1 ? 'plan is' : 'plans are'} still open` : ''].filter(Boolean);
    return res.status(409).json({ error: `${parts.join(' and ')}. Move the staff and complete or close the plans first.` });
  }
  await client.query(`UPDATE facilities SET is_active = false, closed_at = now(), closed_reason = $2, closed_by = $3, updated_at = now() WHERE id = $1`, [f.id, p.data.reason, req.user.id]);
  await audit(client, req.user.id, 'facility_closed', 'facility', f.id, { reason: p.data.reason });
  await client.query('COMMIT');
  res.json({ message: `${f.name} is marked as closed. Its history is kept.` });
}));

router.post('/facilities/:id/reopen', (req, res, next) => withClient(res, next, async (client) => {
  const v = await requireViewer(client, req, res, { edit: true });
  if (!v) return;
  const p = reasonBody.safeParse(req.body);
  if (!uuid.safeParse(req.params.id).success || !p.success) return res.status(400).json({ error: p.error?.issues[0]?.message || 'Invalid request' });
  await client.query('BEGIN');
  const f = await loadFacility(client, v, req.params.id);
  if (!f || !f.can_edit) { await client.query('ROLLBACK'); return res.status(f ? 403 : 404).json({ error: f ? 'You can reopen facilities only in your own state.' : 'Facility not found in your scope' }); }
  if (f.is_active) { await client.query('ROLLBACK'); return res.status(409).json({ error: 'This facility is open.' }); }
  await client.query(`UPDATE facilities SET is_active = true, closed_at = NULL, closed_reason = NULL, closed_by = NULL, updated_at = now() WHERE id = $1`, [f.id]);
  await audit(client, req.user.id, 'facility_reopened', 'facility', f.id, { reason: p.data.reason });
  await client.query('COMMIT');
  res.json({ message: `${f.name} is open again.` });
}));

// ---------- States (Super Administrator) ----------

const stateBody = z.object({
  name: z.string().trim().min(3, 'Give the state name').max(120),
  code: z.string().trim().toUpperCase().regex(/^[A-Z]{2,3}$/, 'The code is 2 or 3 letters, for example LA.')
}).strict();

router.post('/states', (req, res, next) => withClient(res, next, async (client) => {
  const v = await requireViewer(client, req, res, { superOnly: true });
  if (!v) return;
  const p = stateBody.safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: p.error.issues[0]?.message || 'Check the state' });
  const clash = (await client.query(`SELECT name, code FROM states WHERE lower(name) = lower($1) OR code = $2`, [p.data.name, p.data.code])).rows[0];
  if (clash) return res.status(409).json({ error: clash.code === p.data.code ? `The code ${p.data.code} is already used by ${clash.name}.` : `${clash.name} already exists.` });
  await client.query('BEGIN');
  const s = (await client.query(`INSERT INTO states (name, code, is_active) VALUES ($1, $2, false) RETURNING id, name, code`, [p.data.name, p.data.code])).rows[0];
  await audit(client, req.user.id, 'state_created', 'state', s.id, { name: s.name, code: s.code });
  await client.query('COMMIT');
  res.status(201).json({ ...s, message: `${s.name} (${s.code}) added, switched off. Import its LGAs and facilities next.` });
}));

const switchBody = z.object({ on: z.boolean() }).strict();

router.post('/states/:id/switch', (req, res, next) => withClient(res, next, async (client) => {
  const v = await requireViewer(client, req, res, { superOnly: true });
  if (!v) return;
  const p = switchBody.safeParse(req.body);
  if (!uuid.safeParse(req.params.id).success || !p.success) return res.status(400).json({ error: 'Invalid request' });
  await client.query('BEGIN');
  const s = (await client.query(
    `SELECT s.id, s.name, s.is_active,
            (SELECT count(*)::int FROM lgas l WHERE l.state_id = s.id) AS lgas,
            (SELECT count(*)::int FROM facilities f JOIN lgas l ON l.id = f.lga_id WHERE l.state_id = s.id AND f.is_active) AS facilities
       FROM states s WHERE s.id = $1 FOR UPDATE OF s`, [req.params.id])).rows[0];
  if (!s) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'State not found' }); }
  if (s.is_active === p.data.on) { await client.query('ROLLBACK'); return res.status(409).json({ error: `${s.name} is already ${s.is_active ? 'on' : 'off'}.` }); }
  if (p.data.on && (!s.lgas || !s.facilities)) {
    await client.query('ROLLBACK');
    return res.status(409).json({ error: `${s.name} has no ${s.lgas ? 'facilities' : 'LGAs'} yet. Import them first, or staff will have nothing to choose when they register.` });
  }
  await client.query('UPDATE states SET is_active = $2 WHERE id = $1', [s.id, p.data.on]);
  await audit(client, req.user.id, p.data.on ? 'state_switched_on' : 'state_switched_off', 'state', s.id, {});
  if (!p.data.on) {
    const people = (await client.query(
      `SELECT DISTINCT a.user_id FROM user_role_assignments a
         LEFT JOIN lgas al ON al.id = a.lga_id LEFT JOIN facilities af ON af.id = a.facility_id LEFT JOIN lgas afl ON afl.id = af.lga_id
        WHERE (a.state_id = $1 OR al.state_id = $1 OR afl.state_id = $1) AND a.user_id <> $2`, [s.id, req.user.id])).rows;
    for (const u of people) {
      await notify(client, u.user_id, 'state_switched_off', `${s.name} switched off`,
        `${s.name} no longer takes new registrations, plans or moves. Your account and plans are not affected.`, '/');
    }
  }
  await client.query('COMMIT');
  res.json({ message: p.data.on ? `${s.name} is switched on. Staff can now choose it when they register.` : `${s.name} is switched off. Nothing was deleted.` });
}));

// ---------- Import LGAs and facilities (Super Administrator) ----------

const cell = z.union([z.string().max(300), z.number(), z.null()]).optional();
const importBody = z.object({
  stateId: uuid,
  fileName: z.string().trim().min(1).max(255),
  rows: z.array(z.object({ lga: cell, facility: cell, type: cell, nhfr: cell, lat: cell, lon: cell, source: cell }).strict()).min(1).max(3000)
}).strict();

const text = (x) => (x === undefined || x === null ? '' : String(x).replace(/\s+/g, ' ').trim());
const SOURCE_WORDS = new Map([['field verified', 'Field verified'], ['grid3', 'GRID3 provisional'], ['grid3 provisional', 'GRID3 provisional'], ['nhfr', 'NHFR registry'], ['nhfr registry', 'NHFR registry']]);

// Works out what an import would do, without saving.
async function planImport(client, stateId, rows) {
  const state = (await client.query('SELECT id, name FROM states WHERE id = $1', [stateId])).rows[0];
  if (!state) return null;
  const lgas = (await client.query('SELECT id, name FROM lgas WHERE state_id = $1', [stateId])).rows;
  const lgaByKey = new Map(lgas.map((l) => [placeKey(l.name), l]));
  const freshState = lgas.length === 0;
  const facilities = (await client.query(
    `SELECT f.id, f.name, f.lga_id, f.nhfr_code, f.latitude FROM facilities f JOIN lgas l ON l.id = f.lga_id WHERE l.state_id = $1`, [stateId])).rows;
  const facByKey = new Map(facilities.map((f) => [`${f.lga_id}|${nameKey(f.name)}`, f]));
  const codesInUse = new Map((await client.query(`SELECT id, name, upper(trim(nhfr_code)) AS code FROM facilities WHERE nhfr_code IS NOT NULL`)).rows.map((r) => [r.code, r]));

  const newLgas = new Map();
  const seen = new Map();
  const codesInFile = new Map();
  const problems = [];
  const creates = [];
  const fills = [];
  let existing = 0;

  rows.forEach((r, i) => {
    const rowNo = i + 2; // row 1 is the header
    const lgaName = text(r.lga);
    const facName = text(r.facility);
    if (!lgaName || !facName) { problems.push({ row: rowNo, text: 'LGA and Facility are both needed.' }); return; }
    const lk = placeKey(lgaName);
    let lgaRef = lgaByKey.get(lk);
    if (!lgaRef) {
      if (!freshState) {
        const guess = closestName(lgaName, lgas.map((l) => l.name));
        problems.push({ row: rowNo, text: `LGA "${lgaName}" is not one of ${state.name}'s ${lgas.length} LGAs.${guess ? ` Did you mean "${guess}"?` : ''}` });
        return;
      }
      lgaRef = { id: `new:${lk}`, name: newLgas.get(lk)?.name || lgaName, key: lk };
    }
    const fk = `${lgaRef.id}|${nameKey(facName)}`;
    if (seen.has(fk)) { problems.push({ row: rowNo, text: `Same facility as row ${seen.get(fk)}.` }); return; }
    seen.set(fk, rowNo);

    const code = normalizeNhfr(text(r.nhfr));
    const codeProblem = nhfrProblem(code);
    if (codeProblem) { problems.push({ row: rowNo, text: `NHFR code "${code}": ${codeProblem}` }); return; }
    const lat = toCoordinate(r.lat);
    const lon = toCoordinate(r.lon);
    const cp = coordinateProblem(lat, lon);
    if (cp) { problems.push({ row: rowNo, text: cp }); return; }
    const sourceWord = text(r.source).toLowerCase();
    const source = lat === null ? null : (SOURCE_WORDS.get(sourceWord) || (sourceWord.startsWith('grid3') ? 'GRID3 provisional' : sourceWord.startsWith('field') ? 'Field verified' : 'Other'));

    const match = facByKey.get(fk);
    if (code) {
      const user = codesInUse.get(code.toUpperCase());
      if (user && (!match || user.id !== match.id)) { problems.push({ row: rowNo, text: `NHFR code ${code} is already used by ${user.name}.` }); return; }
      if (codesInFile.has(code)) { problems.push({ row: rowNo, text: `NHFR code ${code} is also on row ${codesInFile.get(code)}.` }); return; }
      codesInFile.set(code, rowNo);
    }
    if (match) {
      existing += 1;
      const fill = {};
      if (code && !match.nhfr_code) fill.nhfr_code = code;
      if (lat !== null && match.latitude === null) Object.assign(fill, { latitude: lat, longitude: lon, coordinate_source: source });
      if (Object.keys(fill).length) fills.push({ id: match.id, fill });
      return;
    }
    if (lgaRef.key && !newLgas.has(lgaRef.key)) newLgas.set(lgaRef.key, { key: lgaRef.key, name: lgaRef.name });
    creates.push({ lgaRef, name: facName, type: text(r.type) || null, code, lat, lon, source });
  });

  return {
    state, newLgas: [...newLgas.values()], creates, fills, problems,
    summary: {
      state: state.name,
      new_lgas: newLgas.size,
      new_lga_names: [...newLgas.values()].map((l) => l.name),
      new_facilities: creates.length,
      with_location: creates.filter((c) => c.lat !== null).length,
      existing,
      filled: fills.length,
      skipped: problems.length,
      problems: problems.slice(0, 200),
      samples: creates.slice(0, 5).map((c) => ({ lga: c.lgaRef.name, facility: c.name, location: c.lat === null ? 'No location' : `${c.lat}, ${c.lon}` }))
    }
  };
}

router.post('/import/preview', (req, res, next) => withClient(res, next, async (client) => {
  const v = await requireViewer(client, req, res, { superOnly: true });
  if (!v) return;
  const p = importBody.safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: 'The file needs LGA and Facility columns, and at most 3000 rows.' });
  const plan = await planImport(client, p.data.stateId, p.data.rows);
  if (!plan) return res.status(404).json({ error: 'State not found' });
  res.json(plan.summary);
}));

router.post('/import/apply', (req, res, next) => withClient(res, next, async (client) => {
  const v = await requireViewer(client, req, res, { superOnly: true });
  if (!v) return;
  const p = importBody.safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: 'The file needs LGA and Facility columns, and at most 3000 rows.' });
  await client.query('BEGIN');
  await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`ecews-locations-import:${p.data.stateId}`]);
  const plan = await planImport(client, p.data.stateId, p.data.rows);
  if (!plan) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'State not found' }); }
  const lgaIds = new Map();
  for (const l of plan.newLgas) {
    lgaIds.set(`new:${l.key}`, (await client.query('INSERT INTO lgas (state_id, name) VALUES ($1, $2) RETURNING id', [plan.state.id, l.name])).rows[0].id);
  }
  for (const c of plan.creates) {
    const lgaId = lgaIds.get(c.lgaRef.id) || c.lgaRef.id;
    await client.query(
      `INSERT INTO facilities (lga_id, name, facility_type, nhfr_code, latitude, longitude, coordinate_source, location_updated_at, location_updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, CASE WHEN $5::numeric IS NULL THEN NULL ELSE now() END, CASE WHEN $5::numeric IS NULL THEN NULL ELSE $8::uuid END)`,
      [lgaId, c.name, c.type, c.code, c.lat, c.lon, c.source, req.user.id]);
  }
  for (const f of plan.fills) {
    const cols = Object.keys(f.fill);
    await client.query(
      `UPDATE facilities SET ${cols.map((c, i) => `${c} = $${i + 2}`).join(', ')}, updated_at = now()
        ${f.fill.latitude !== undefined ? `, location_updated_at = now(), location_updated_by = $${cols.length + 2}` : ''} WHERE id = $1`,
      [f.id, ...cols.map((c) => f.fill[c]), ...(f.fill.latitude !== undefined ? [req.user.id] : [])]);
  }
  await audit(client, req.user.id, 'locations_imported', 'state', plan.state.id, {
    file: p.data.fileName, new_lgas: plan.summary.new_lgas, new_facilities: plan.summary.new_facilities, filled: plan.summary.filled, skipped: plan.summary.skipped
  });
  await client.query('COMMIT');
  res.json({ ...plan.summary, message: `Imported into ${plan.state.name}: ${plan.summary.new_lgas} new LGAs, ${plan.summary.new_facilities} new facilities, details filled in for ${plan.summary.filled}. ${plan.summary.skipped} rows skipped.` });
}));

// ---------- GRID3 (load: Super Administrator; lookup: editors) ----------

const gridRow = z.object({
  ref: z.union([z.string().max(80), z.number()]), name: z.string().max(300), state: cell, lga: cell,
  lat: z.union([z.number(), z.string().max(30)]), lon: z.union([z.number(), z.string().max(30)]), nhfr: cell, type: cell
}).strict();
const gridBody = z.object({
  fileName: z.string().trim().min(1).max(255),
  loadId: z.coerce.number().int().optional(),
  start: z.boolean().optional(),
  finish: z.boolean().optional(),
  rows: z.array(gridRow).max(2000)
}).strict();

router.post('/grid3/load', (req, res, next) => withClient(res, next, async (client) => {
  const v = await requireViewer(client, req, res, { superOnly: true });
  if (!v) return;
  const p = gridBody.safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: 'Each GRID3 row needs an ID, a name, a latitude and a longitude.' });
  const d = p.data;
  await client.query('BEGIN');
  let loadId = d.loadId;
  if (d.start) {
    await client.query('DELETE FROM grid3_facilities');
    loadId = (await client.query('INSERT INTO grid3_loads (file_name, loaded_by) VALUES ($1, $2) RETURNING id', [d.fileName, req.user.id])).rows[0].id;
  } else if (!loadId || !(await client.query('SELECT 1 FROM grid3_loads WHERE id = $1', [loadId])).rowCount) {
    await client.query('ROLLBACK');
    return res.status(400).json({ error: 'Start the GRID3 load again.' });
  }
  const states = (await client.query('SELECT id, name FROM states')).rows;
  const stateByKey = new Map(states.map((s) => [placeKey(s.name), s]));
  const lgas = (await client.query('SELECT id, name, state_id FROM lgas')).rows;
  const lgaByKey = new Map(lgas.map((l) => [`${l.state_id}|${placeKey(l.name)}`, l]));
  let kept = 0;
  let skipped = 0;
  for (const r of d.rows) {
    const st = stateByKey.get(placeKey(r.state));
    const lat = toCoordinate(r.lat);
    const lon = toCoordinate(r.lon);
    const name = text(r.name);
    if (!st || !name || lat === null || coordinateProblem(lat, lon)) { skipped += 1; continue; }
    const lga = lgaByKey.get(`${st.id}|${placeKey(r.lga)}`);
    const code = normalizeNhfr(text(r.nhfr));
    await client.query(
      `INSERT INTO grid3_facilities (ref, name, name_key, state_name, lga_name, state_id, lga_id, latitude, longitude, nhfr_code, facility_type, load_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       ON CONFLICT (ref) DO UPDATE SET name = EXCLUDED.name, name_key = EXCLUDED.name_key, state_name = EXCLUDED.state_name,
         lga_name = EXCLUDED.lga_name, state_id = EXCLUDED.state_id, lga_id = EXCLUDED.lga_id, latitude = EXCLUDED.latitude,
         longitude = EXCLUDED.longitude, nhfr_code = EXCLUDED.nhfr_code, facility_type = EXCLUDED.facility_type, load_id = EXCLUDED.load_id`,
      [String(r.ref), name, nameKey(name), text(r.state) || null, text(r.lga) || null, st.id, lga?.id || null, lat, lon,
        code && !nhfrProblem(code) ? code : null, text(r.type) || null, loadId]);
    kept += 1;
  }
  let total = null;
  if (d.finish) {
    total = (await client.query('SELECT count(*)::int AS n FROM grid3_facilities')).rows[0].n;
    await client.query('UPDATE grid3_loads SET rows_loaded = $2 WHERE id = $1', [loadId, total]);
    await audit(client, req.user.id, 'grid3_loaded', 'grid3_load', null, { file: d.fileName, rows: total });
  }
  await client.query('COMMIT');
  res.json({ loadId, kept, skipped, total });
}));

const lookupQuery = z.object({ stateId: uuid.optional(), lgaId: uuid.optional() });

router.get('/grid3/lookup', (req, res, next) => withClient(res, next, async (client) => {
  const v = await requireViewer(client, req, res, { edit: true });
  if (!v) return;
  const p = lookupQuery.safeParse(req.query);
  if (!p.success) return res.status(400).json({ error: 'Check the filters' });
  const loaded = (await client.query('SELECT count(*)::int AS n FROM grid3_facilities')).rows[0].n;
  if (!loaded) return res.status(409).json({ error: 'No GRID3 data loaded yet. The Super Administrator loads it on the Import tab.' });

  const facs = (await client.query(
    `SELECT f.id, f.name, f.nhfr_code, f.latitude, f.longitude, f.coordinate_source, f.lga_id, l.name AS lga_name, l.state_id
       FROM facilities f JOIN lgas l ON l.id = f.lga_id
      WHERE f.is_active AND (f.nhfr_code IS NULL OR f.latitude IS NULL)
        AND ($1::boolean OR l.state_id = ANY($2::uuid[]))
        AND ($3::uuid IS NULL OR l.state_id = $3) AND ($4::uuid IS NULL OR l.id = $4)
      ORDER BY l.name, f.name`,
    [v.isSuper, v.editStates, p.data.stateId || null, p.data.lgaId || null])).rows;
  const stateIds = [...new Set(facs.map((f) => f.state_id))];
  const cands = (await client.query(
    `SELECT ref, name, lga_id, state_id, latitude, longitude, nhfr_code, facility_type, lga_name FROM grid3_facilities WHERE state_id = ANY($1::uuid[])`, [stateIds])).rows;
  const byLga = new Map();
  for (const c of cands) {
    const k = c.lga_id || `state:${c.state_id}`;
    if (!byLga.has(k)) byLga.set(k, []);
    byLga.get(k).push(c);
  }
  const rejected = new Map();
  for (const r of (await client.query('SELECT facility_id, grid3_ref FROM grid3_rejections WHERE facility_id = ANY($1::uuid[])', [facs.map((f) => f.id)])).rows) {
    if (!rejected.has(r.facility_id)) rejected.set(r.facility_id, new Set());
    rejected.get(r.facility_id).add(r.grid3_ref);
  }
  const usedRefs = new Map((await client.query('SELECT grid3_ref, id FROM facilities WHERE grid3_ref IS NOT NULL')).rows.map((r) => [r.grid3_ref, r.id]));
  const located = (await client.query(
    `SELECT f.id, f.name, f.latitude, f.longitude FROM facilities f JOIN lgas l ON l.id = f.lga_id WHERE f.latitude IS NOT NULL AND l.state_id = ANY($1::uuid[])`, [stateIds])).rows;
  const codesInUse = new Map((await client.query(`SELECT upper(trim(nhfr_code)) AS code, id, name FROM facilities WHERE nhfr_code IS NOT NULL`)).rows.map((r) => [r.code, r]));

  const results = facs.map((f) => {
    const pool2 = [...(byLga.get(f.lga_id) || []), ...(byLga.get(`state:${f.state_id}`) || [])];
    const best = bestCandidate(f.name, pool2, { rejected: rejected.get(f.id) || new Set(), usedRefs, facilityId: f.id, placeWords: [f.lga_name] });
    const row = { facility_id: f.id, name: f.name, lga: f.lga_name, missing_code: !f.nhfr_code, missing_location: f.latitude === null, suggestion: null };
    if (!best) return row;
    const c = best.candidate;
    const sharedPoint = located.find((o) => o.id !== f.id && samePoint(o, c));
    const shared = best.match.strength !== 'weak' ? sharedPoint : null;
    const codeUser = c.nhfr_code ? codesInUse.get(c.nhfr_code.toUpperCase()) : null;
    row.suggestion = {
      ref: c.ref, name: c.name, lga: c.lga_name,
      latitude: Number(c.latitude), longitude: Number(c.longitude),
      nhfr_code: c.nhfr_code && (!codeUser || codeUser.id === f.id) ? c.nhfr_code : null,
      code_used_by: codeUser && codeUser.id !== f.id ? codeUser.name : null,
      facility_type: c.facility_type,
      strength: shared ? 'shared' : best.match.strength,
      why: shared ? `GRID3 puts this on the same point as ${shared.name}, so the point cannot be trusted for either. Needs a visit.` : best.match.why,
      shared_with: shared ? shared.name : null,
      fills: {
        code: !f.nhfr_code && Boolean(c.nhfr_code) && (!codeUser || codeUser.id === f.id),
        location: f.latitude === null && !sharedPoint
      }
    };
    return row;
  });
  // One GRID3 record offered to two facilities: neither is a sure thing.
  const byRef = new Map();
  for (const r of results) if (r.suggestion) byRef.set(r.suggestion.ref, [...(byRef.get(r.suggestion.ref) || []), r]);
  for (const group of byRef.values()) {
    if (group.length < 2) continue;
    for (const r of group) {
      const others = group.filter((o) => o !== r).map((o) => o.name).join(', ');
      if (r.suggestion.strength === 'strong') r.suggestion.strength = 'check';
      r.suggestion.why = `Also the closest GRID3 match for ${others}. Decide which facility it belongs to.`;
    }
  }
  const counts = {
    searched: results.length,
    found: results.filter((r) => r.suggestion && r.suggestion.strength !== 'shared').length,
    strong: results.filter((r) => r.suggestion?.strength === 'strong').length,
    none: results.filter((r) => !r.suggestion).length
  };
  res.json({ results, counts });
}));

const rejectBody = z.object({ facilityId: uuid, ref: z.string().max(80) }).strict();

router.post('/grid3/reject', (req, res, next) => withClient(res, next, async (client) => {
  const v = await requireViewer(client, req, res, { edit: true });
  if (!v) return;
  const p = rejectBody.safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: 'Invalid request' });
  const f = await loadFacility(client, v, p.data.facilityId);
  if (!f || !f.can_edit) return res.status(f ? 403 : 404).json({ error: 'Facility not found in your scope' });
  await client.query(
    `INSERT INTO grid3_rejections (facility_id, grid3_ref, rejected_by) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`, [f.id, p.data.ref, req.user.id]);
  res.json({ message: 'Noted. This GRID3 record will not be suggested for this facility again.' });
}));

export default router;
