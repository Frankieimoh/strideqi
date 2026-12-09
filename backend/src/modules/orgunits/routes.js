import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../../config/db.js';
import { requireAuth, requireSuperAdmin } from '../../middleware/auth.js';
import { coversSql } from '../shared/permissions.js';
import { ROLE_LABELS } from '../shared/admin.js';

// Org units tab on the Locations page (mockup 1, first version, 8 December
// 2026). Read only, Super Administrator only: the levels, the tree one branch
// at a time, a search, and one unit's details. Adding levels and moving units
// come later. Mounted at /api/org-units.

const router = Router();
router.use(requireAuth, requireSuperAdmin);
const uuid = z.string().uuid();

const OPEN_PLAN_SQL = `(p.approval_status IN ('draft','submitted','under_review','revision_required')
  OR (p.approval_status = 'approved' AND p.implementation_status NOT IN ('completed','closed')))`;

// Units shown in the tree: name, level, and how many units sit directly below.
const UNIT_SQL = `
  SELECT u.id, u.name, u.code, u.is_open, u.parent_id, lv.name AS level_name, lv.code AS level_code, lv.depth,
         (SELECT count(*)::int FROM org_units c WHERE c.parent_id = u.id) AS child_count
  FROM org_units u JOIN org_unit_levels lv ON lv.id = u.level_id`;

router.get('/levels', async (req, res, next) => {
  try {
    const levels = (await pool.query(
      `SELECT lv.id, lv.depth, lv.code, lv.name, lv.plural_name, lv.plans_made_here, lv.code_in_plan_reference,
              (SELECT count(*)::int FROM org_units u WHERE u.level_id = lv.id) AS unit_count
       FROM org_unit_levels lv ORDER BY lv.depth`
    )).rows;
    res.json({ levels });
  } catch (err) { next(err); }
});

// ?parent=<id> lists the units directly below it; no parent gives the top unit.
router.get('/children', async (req, res, next) => {
  try {
    const parent = req.query.parent ? uuid.safeParse(req.query.parent) : null;
    if (parent && !parent.success) return res.status(400).json({ error: 'Invalid unit' });
    const units = (await pool.query(
      `${UNIT_SQL} WHERE ${parent ? 'u.parent_id = $1' : 'u.parent_id IS NULL'} ORDER BY u.name LIMIT 2000`,
      parent ? [parent.data] : []
    )).rows;
    res.json({ units });
  } catch (err) { next(err); }
});

// ?q= finds units by name or code, with the names of the units above each.
router.get('/search', async (req, res, next) => {
  try {
    const q = z.string().trim().min(2).max(100).safeParse(req.query.q || '');
    if (!q.success) return res.json({ units: [] });
    const units = (await pool.query(
      `${UNIT_SQL.replace('FROM org_units u', `, (SELECT string_agg(a.name, ' › ' ORDER BY array_position(u.ancestor_ids, a.id))
                FROM org_units a WHERE a.id = ANY(u.ancestor_ids)) AS path
       FROM org_units u`)}
       WHERE u.name ILIKE $1 OR u.code ILIKE $1
       ORDER BY lv.depth, u.name LIMIT 30`,
      [`%${q.data}%`]
    )).rows;
    res.json({ units });
  } catch (err) { next(err); }
});

router.get('/:id', async (req, res, next) => {
  try {
    if (!uuid.safeParse(req.params.id).success) return res.status(400).json({ error: 'Invalid unit' });
    const unit = (await pool.query(`${UNIT_SQL} WHERE u.id = $1`, [req.params.id])).rows[0];
    if (!unit) return res.sendStatus(404);
    const path = (await pool.query(
      `SELECT a.id, a.name FROM org_units u JOIN org_units a ON a.id = ANY(u.ancestor_ids)
       WHERE u.id = $1 ORDER BY array_position(u.ancestor_ids, a.id)`,
      [unit.id]
    )).rows;
    // People whose role is attached to this unit itself.
    const people = (await pool.query(
      `SELECT r.code, count(DISTINCT a.user_id)::int AS n
       FROM user_role_assignments a JOIN roles r ON r.id = a.role_id JOIN users us ON us.id = a.user_id
       WHERE a.org_unit_id = $1 AND us.is_active AND us.account_status = 'approved'
       GROUP BY r.code ORDER BY r.code`,
      [unit.id]
    )).rows.map((row) => ({ role: ROLE_LABELS[row.code] || row.code, count: row.n }));
    // Plans in this unit or anywhere below it.
    const plans = (await pool.query(
      `SELECT count(*) FILTER (WHERE ${OPEN_PLAN_SQL})::int AS open, count(*)::int AS total
       FROM cqi_plans p JOIN org_units pu ON pu.id = p.org_unit_id
       WHERE NOT p.is_example AND ${coversSql('pu', '$1::uuid')}`,
      [unit.id]
    )).rows[0];
    const below = (await pool.query(
      `SELECT count(*)::int AS n FROM org_units WHERE ancestor_ids @> ARRAY[$1::uuid]`, [unit.id]
    )).rows[0].n;
    // The facility record behind a facility unit, for the "Facility details" link.
    const facility = unit.level_code === 'facility'
      ? (await pool.query('SELECT id FROM facilities WHERE org_unit_id = $1', [unit.id])).rows[0] || null
      : null;
    res.json({ unit, path, people, plans, units_below: below, facility_id: facility?.id || null });
  } catch (err) { next(err); }
});

export default router;
