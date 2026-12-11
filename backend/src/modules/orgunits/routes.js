import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../../config/db.js';
import { requireAuth } from '../../middleware/auth.js';
import { canEditFacilitiesRole, coversSql } from '../shared/permissions.js';
import { ROLE_LABELS } from '../shared/admin.js';

// Org units tab on the Locations page (option A, agreed 10 December 2026).
// Everyone with a national, state or LGA role sees the tree from their own
// place down (Super Administrator: the whole country). Each place shows its
// details, the people there and what needs doing; the actions themselves
// (switch a state, import, add or edit a facility) use the Locations routes,
// which check the same rules. Mounted at /api/org-units.

const router = Router();
router.use(requireAuth);
const uuid = z.string().uuid();

const OPEN_PLAN_SQL = `(p.approval_status IN ('draft','submitted','under_review','revision_required')
  OR (p.approval_status = 'approved' AND p.implementation_status NOT IN ('completed','closed')))`;

// SQL: the unit (alias) is one of the viewer's units ($n, uuid[]) or below one.
export const inScopeSql = (alias, param) =>
  `EXISTS (SELECT 1 FROM unnest(${param}::uuid[]) AS vu(id) WHERE ${coversSql(alias, 'vu.id')})`;

// The units the viewer's roles are attached to (facility roles do not use this page).
export async function viewerUnits(client, userId) {
  const rows = (await client.query(
    `SELECT DISTINCT a.org_unit_id, r.code, a.scope_type
     FROM user_role_assignments a JOIN roles r ON r.id = a.role_id
     WHERE a.user_id = $1 AND a.scope_type <> 'facility' AND a.org_unit_id IS NOT NULL`,
    [userId]
  )).rows;
  return {
    units: [...new Set(rows.map((r) => r.org_unit_id))],
    isSuper: rows.some((r) => r.code === 'super_admin'),
    coordinatorUnits: rows.filter((r) => canEditFacilitiesRole(r.code) && r.scope_type === 'state').map((r) => r.org_unit_id)
  };
}

async function scope(req, res) {
  const v = await viewerUnits(pool, req.user.id);
  if (!v.units.length) {
    res.status(403).json({ error: 'Your facility is shown on My Profile.' });
    return null;
  }
  return v;
}

// A unit in the tree: name, level, how many units sit directly below it, and
// the state, LGA or facility record behind it.
const UNIT_SQL = `
  SELECT u.id, u.name, u.code, u.is_open, u.parent_id, lv.name AS level_name, lv.code AS level_code, lv.depth,
         (SELECT count(*)::int FROM org_units c WHERE c.parent_id = u.id) AS child_count,
         CASE lv.code
           WHEN 'state' THEN (SELECT st.id FROM states st WHERE st.org_unit_id = u.id)
           WHEN 'lga' THEN (SELECT lg.id FROM lgas lg WHERE lg.org_unit_id = u.id)
           WHEN 'facility' THEN (SELECT fa.id FROM facilities fa WHERE fa.org_unit_id = u.id)
         END AS record_id,
         CASE WHEN lv.code = 'state' THEN (SELECT st.is_active FROM states st WHERE st.org_unit_id = u.id) END AS state_active
  FROM org_units u JOIN org_unit_levels lv ON lv.id = u.level_id`;

router.get('/levels', async (req, res, next) => {
  try {
    const v = await scope(req, res);
    if (!v) return;
    const levels = (await pool.query(
      `SELECT lv.id, lv.depth, lv.code, lv.name, lv.plural_name, lv.plans_made_here, lv.code_in_plan_reference,
              (SELECT count(*)::int FROM org_units u WHERE u.level_id = lv.id AND u.is_open AND ${inScopeSql('u', '$1')}) AS unit_count
       FROM org_unit_levels lv ORDER BY lv.depth`,
      [v.units]
    )).rows;
    res.json({ levels });
  } catch (err) { next(err); }
});

// ?parent=<id> lists the units directly below it that the viewer can see.
// No parent gives the viewer's own top units.
router.get('/children', async (req, res, next) => {
  try {
    const v = await scope(req, res);
    if (!v) return;
    const parent = req.query.parent ? uuid.safeParse(req.query.parent) : null;
    if (parent && !parent.success) return res.status(400).json({ error: 'Invalid unit' });
    const units = parent
      ? (await pool.query(
        `${UNIT_SQL} WHERE u.parent_id = $2 AND ${inScopeSql('u', '$1')} ORDER BY u.name LIMIT 2000`, [v.units, parent.data]
      )).rows
      : (await pool.query(
        `${UNIT_SQL} WHERE u.id = ANY($1::uuid[]) AND NOT (u.ancestor_ids && $1::uuid[]) ORDER BY lv.depth, u.name`, [v.units]
      )).rows;
    res.json({ units });
  } catch (err) { next(err); }
});

// ?q= finds units by name or code in the viewer's area, with the names of the
// units above each. ?areas=1 leaves facilities out (the Area filter).
router.get('/search', async (req, res, next) => {
  try {
    const v = await scope(req, res);
    if (!v) return;
    const q = z.string().trim().min(2).max(100).safeParse(req.query.q || '');
    if (!q.success) return res.json({ units: [] });
    const areasOnly = req.query.areas === '1';
    const units = (await pool.query(
      `${UNIT_SQL.replace('FROM org_units u', `, (SELECT string_agg(a.name, ' › ' ORDER BY array_position(u.ancestor_ids, a.id))
                FROM org_units a WHERE a.id = ANY(u.ancestor_ids)) AS path
       FROM org_units u`)}
       WHERE (u.name ILIKE $2 OR u.code ILIKE $2) AND ${inScopeSql('u', '$1')} ${areasOnly ? "AND lv.code <> 'facility'" : ''}
       ORDER BY lv.depth, u.name LIMIT 30`,
      [v.units, `%${q.data.replace(/[%_\\]/g, '\\$&')}%`]
    )).rows;
    res.json({ units });
  } catch (err) { next(err); }
});

router.get('/:id', async (req, res, next) => {
  try {
    const v = await scope(req, res);
    if (!v) return;
    if (!uuid.safeParse(req.params.id).success) return res.status(400).json({ error: 'Invalid unit' });
    const unit = (await pool.query(`${UNIT_SQL} WHERE u.id = $2 AND ${inScopeSql('u', '$1')}`, [v.units, req.params.id])).rows[0];
    if (!unit) return res.status(404).json({ error: 'This place is outside your area.' });
    const path = (await pool.query(
      `SELECT a.id, a.name FROM org_units u JOIN org_units a ON a.id = ANY(u.ancestor_ids)
       WHERE u.id = $1 ORDER BY array_position(u.ancestor_ids, a.id)`,
      [unit.id]
    )).rows;
    // People whose role is attached to this place itself.
    const people = (await pool.query(
      `SELECT r.code, count(DISTINCT a.user_id)::int AS n,
              (array_agg(DISTINCT us.full_name ORDER BY us.full_name))[1:6] AS names
       FROM user_role_assignments a JOIN roles r ON r.id = a.role_id JOIN users us ON us.id = a.user_id
       WHERE a.org_unit_id = $1 AND us.is_active AND us.account_status = 'approved'
       GROUP BY r.code ORDER BY r.code`,
      [unit.id]
    )).rows.map((row) => ({ code: row.code, role: ROLE_LABELS[row.code] || row.code, count: row.n, names: row.names }));
    // Plans in this place or anywhere below it.
    const plans = (await pool.query(
      `SELECT count(*) FILTER (WHERE ${OPEN_PLAN_SQL})::int AS open, count(*)::int AS total
       FROM cqi_plans p JOIN org_units pu ON pu.id = p.org_unit_id
       WHERE NOT p.is_example AND ${coversSql('pu', '$1::uuid')}`,
      [unit.id]
    )).rows[0];
    // Open places below, by level.
    const below = (await pool.query(
      `SELECT lv.code, lv.name, lv.plural_name, count(*)::int AS n
       FROM org_units d JOIN org_unit_levels lv ON lv.id = d.level_id
       WHERE d.ancestor_ids @> ARRAY[$1::uuid] AND d.is_open
       GROUP BY lv.code, lv.name, lv.plural_name, lv.depth ORDER BY lv.depth`,
      [unit.id]
    )).rows;
    // What needs doing at the open facilities here and below.
    const attention = (await pool.query(
      `SELECT count(*)::int AS facilities,
              count(*) FILTER (WHERE f.nhfr_code IS NULL)::int AS without_code,
              count(*) FILTER (WHERE f.latitude IS NULL)::int AS without_location,
              count(*) FILTER (WHERE NOT EXISTS (
                SELECT 1 FROM user_role_assignments a JOIN roles r ON r.id = a.role_id JOIN users us ON us.id = a.user_id
                WHERE a.facility_id = f.id AND r.code = 'facility_focal' AND us.is_active AND us.account_status = 'approved'))::int AS without_focal
       FROM facilities f JOIN org_units fu ON fu.id = f.org_unit_id
       WHERE f.is_active AND ${coversSql('fu', '$1::uuid')}`,
      [unit.id]
    )).rows[0];
    // Who may act here: facilities are changed by the Super Administrator and
    // by the State CQI Coordinator of the state the place is in.
    const covering = new Set([unit.id, ...path.map((p) => p.id)]);
    const canEditFacilities = v.isSuper || v.coordinatorUnits.some((id) => covering.has(id));
    res.json({
      unit, path, people, plans, below, attention,
      can: { edit_facilities: canEditFacilities, manage_states: v.isSuper }
    });
  } catch (err) { next(err); }
});

export default router;
