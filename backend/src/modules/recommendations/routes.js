import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../../config/db.js';
import { requireAuth } from '../../middleware/auth.js';
import { asyncRoute, canViewPlan, rolesFor } from '../shared/scope.js';
import { notify } from '../shared/admin.js';
import { coversSql } from '../shared/permissions.js';
import {
  AUTHOR_ROLES,
  RESPONDER_ROLE,
  RESPONDS_SQL,
  ANSWERED_UP_SQL,
  UP_A_LEVEL,
  TARGET_TYPES,
  VISIBLE_SQL,
  permissionsFor,
  roleCanRecommend
} from './rules.js';

// Recommendations (requirements section 12). The supervisory team advises a
// state, LGA, facility or plan; the people responsible there acknowledge,
// answer and mark it addressed. A recommendation to a facility can ask it to
// start a CQI project, and the Focal Person can start a plan straight from it.

const router = Router();
router.use(requireAuth);

const uuid = z.string().uuid();
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');

const createSchema = z.object({
  target_type: z.enum(TARGET_TYPES),
  state_id: uuid.optional(),
  lga_id: uuid.optional(),
  facility_id: uuid.optional(),
  plan_id: uuid.optional(),
  kind: z.enum(['general', 'start_project']).default('general'),
  title: z.string().trim().min(5, 'Give it a short title (at least 5 characters).').max(200),
  body: z.string().trim().min(10, 'Say a little more (at least 10 characters).').max(5000),
  due_date: day.nullable().optional()
});

const commentSchema = (required) => z.object({
  comments: required
    ? z.string().trim().min(5, 'Write a short note (at least 5 characters).').max(3000)
    : z.string().trim().max(3000).optional().default('')
});

const SELECT = `
  SELECT r.*, to_char(r.due_date, 'YYYY-MM-DD') AS due_date,
         s.name AS state_name, l.name AS lga_name, f.name AS facility_name,
         p.reference_no AS plan_reference, p.title AS plan_title,
         u.full_name AS author_name,
         ${ANSWERED_UP_SQL} AS answered_up,
         (SELECT ou.parent_id FROM org_units ou WHERE ou.id = r.org_unit_id) AS parent_unit_id,
         (SELECT json_agg(json_build_object('id', sp.id, 'reference_no', sp.reference_no, 'title', sp.title,
                   'approval_status', sp.approval_status) ORDER BY sp.created_at)
            FROM cqi_plans sp WHERE sp.recommendation_id = r.id) AS started_plans,
         (SELECT e.comments FROM recommendation_events e
           WHERE e.recommendation_id = r.id AND e.action IN ('responded', 'addressed', 'acknowledged')
             AND e.comments IS NOT NULL AND e.comments <> ''
           ORDER BY e.created_at DESC LIMIT 1) AS last_response
  FROM recommendations r
  JOIN states s ON s.id = r.state_id
  LEFT JOIN lgas l ON l.id = r.lga_id
  LEFT JOIN facilities f ON f.id = r.facility_id
  LEFT JOIN cqi_plans p ON p.id = r.plan_id
  JOIN users u ON u.id = r.author_id`;

function targetLabel(r) {
  if (r.target_type === 'state') return `${r.state_name} State`;
  if (r.target_type === 'lga') return `${r.lga_name} LGA, ${r.state_name}`;
  if (r.target_type === 'facility') return `${r.facility_name}, ${r.lga_name} LGA`;
  return `${r.plan_reference} at ${r.facility_name}`;
}

function present(row, userId, roles) {
  return { ...row, target_label: targetLabel(row), ...permissionsFor(userId, roles, row) };
}

const holdersSql = `SELECT DISTINCT a.user_id FROM user_role_assignments a JOIN roles ro ON ro.id = a.role_id
     JOIN users u ON u.id = a.user_id
     WHERE ro.code = $1 AND a.org_unit_id = $2 AND u.is_active AND u.account_status = 'approved'`;

async function responders(client, rec) {
  // The role that answers this kind of target, assigned to the same org unit.
  const here = (await client.query(holdersSql, [RESPONDER_ROLE[rec.target_type], rec.org_unit_id])).rows;
  if (here.length || !UP_A_LEVEL[rec.target_type]) return here.map((row) => row.user_id);
  // Nobody there: one level up (an LGA's goes to its State CQI Coordinator).
  const parent = (await client.query('SELECT parent_id FROM org_units WHERE id = $1', [rec.org_unit_id])).rows[0]?.parent_id;
  if (!parent) return [];
  return (await client.query(holdersSql, [UP_A_LEVEL[rec.target_type], parent])).rows.map((row) => row.user_id);
}

async function recordEvent(client, recId, actorId, action, comments = null, planId = null) {
  await client.query(
    `INSERT INTO recommendation_events (recommendation_id, actor_id, action, comments, plan_id)
     VALUES ($1, $2, $3, $4, $5)`,
    [recId, actorId, action, comments || null, planId]
  );
  await client.query(
    `INSERT INTO audit_logs (actor_id, event_code, entity_type, entity_id, metadata)
     VALUES ($1, $2, 'recommendation', $3, $4::jsonb)`,
    [actorId, `recommendation.${action}`, recId, JSON.stringify(planId ? { plan_id: planId } : {})]
  );
}

const linkFor = (id) => `/recommendations?open=${id}`;

// ----------------------------------------------------------------- targets

// The places and plans this user may make recommendations about.
router.get('/targets', asyncRoute(async (req, res) => {
  // Facility-level roles do not make recommendations (see roleCanRecommend).
  const roles = (await rolesFor(req.user.id)).filter((r) => AUTHOR_ROLES.has(r.code) && r.scope_type !== 'facility');
  if (!roles.length) return res.json({ can_recommend: false, states: [], lgas: [], facilities: [] });
  const unitIds = roles.map((r) => r.org_unit_id);

  // Every LGA under one of the user's units, with its state and facilities.
  // state_covered: the user's unit covers the whole state, so they may
  // address the state itself (an LGA Supervisor cannot).
  const rows = (await pool.query(
    `SELECT s.id AS state_id, s.name AS state_name, l.id AS lga_id, l.name AS lga_name,
            f.id AS facility_id, f.name AS facility_name,
            (su.id = ANY($1::uuid[]) OR su.ancestor_ids && $1::uuid[]) AS state_covered
     FROM states s
     JOIN org_units su ON su.id = s.org_unit_id
     JOIN lgas l ON l.state_id = s.id
     JOIN org_units lu ON lu.id = l.org_unit_id
     LEFT JOIN facilities f ON f.lga_id = l.id AND f.is_active
     WHERE s.is_active AND (lu.id = ANY($1::uuid[]) OR lu.ancestor_ids && $1::uuid[])
     ORDER BY s.name, l.name, f.name`,
    [unitIds]
  )).rows;

  const states = new Map();
  const lgas = new Map();
  const facilities = [];
  for (const row of rows) {
    if (row.state_covered) states.set(row.state_id, { id: row.state_id, name: row.state_name });
    lgas.set(row.lga_id, { id: row.lga_id, name: row.lga_name, state_id: row.state_id });
    if (row.facility_id) facilities.push({ id: row.facility_id, name: row.facility_name, lga_id: row.lga_id });
  }
  return res.json({ can_recommend: true, states: [...states.values()], lgas: [...lgas.values()], facilities });
}));

// Plans at one facility, to recommend about a specific plan.
router.get('/targets/plans', asyncRoute(async (req, res) => {
  if (!uuid.safeParse(req.query.facility_id).success) return res.sendStatus(400);
  const r = await pool.query(
    `SELECT p.id, p.reference_no, p.title, p.approval_status
     FROM cqi_plans p WHERE p.facility_id = $1 AND NOT p.is_example
     ORDER BY p.created_at DESC LIMIT 200`,
    [req.query.facility_id]
  );
  return res.json(r.rows);
}));

// ----------------------------------------------------------------- read

// ?view=for_me (to answer) | mine (made by me) | all (everything I can see)
// &status=open|acknowledged|addressed|withdrawn|active (open + acknowledged)
// &facility_id= / &plan_id= narrow to one place or plan; &area= (org unit) to a place and all under it.
router.get('/', asyncRoute(async (req, res) => {
  const view = ['for_me', 'mine', 'all'].includes(req.query.view) ? req.query.view : 'all';
  const status = ['open', 'acknowledged', 'addressed', 'withdrawn', 'active'].includes(req.query.status) ? req.query.status : null;
  const facilityId = uuid.safeParse(req.query.facility_id).success ? req.query.facility_id : null;
  const planId = uuid.safeParse(req.query.plan_id).success ? req.query.plan_id : null;

  const params = [req.user.id];
  const where = [VISIBLE_SQL];
  const add = (sql, value) => { params.push(value); where.push(sql.replace('?', `$${params.length}`)); };
  if (view === 'for_me') where.push(RESPONDS_SQL);
  if (view === 'mine') where.push('r.author_id = $1');
  if (status === 'active') where.push(`r.status IN ('open', 'acknowledged')`);
  else if (status) add('r.status = ?', status);
  if (facilityId) add('r.facility_id = ?', facilityId);
  if (planId) add('r.plan_id = ?', planId);
  // area: an org unit; the recommendations about it or anywhere under it.
  if (uuid.safeParse(req.query.area).success) {
    params.push(req.query.area);
    where.push(`EXISTS (SELECT 1 FROM org_units au WHERE au.id = r.org_unit_id AND ${coversSql('au', `$${params.length}::uuid`)})`);
  }

  const rows = (await pool.query(
    `${SELECT} WHERE ${where.join(' AND ')}
     ORDER BY CASE r.status WHEN 'open' THEN 0 WHEN 'acknowledged' THEN 1 WHEN 'addressed' THEN 2 ELSE 3 END,
              r.created_at DESC
     LIMIT 300`,
    params
  )).rows;

  const roles = await rolesFor(req.user.id);
  return res.json(rows.map((row) => present(row, req.user.id, roles)));
}));

// Everything the plan's Overview tab shows (agreed 16 November 2026): the
// recommendations made about this plan, the one it was started from, how many
// are still open for its facility as a whole, and whether the viewer may make
// one about the plan. Only recommendations the viewer may see are counted.
router.get('/plan/:planId', asyncRoute(async (req, res) => {
  if (!uuid.safeParse(req.params.planId).success) return res.sendStatus(400);
  const plan = (await pool.query(
    `SELECT p.*, f.lga_id, l.state_id, pu.ancestor_ids AS unit_ancestor_ids FROM cqi_plans p
     JOIN facilities f ON f.id = p.facility_id JOIN lgas l ON l.id = f.lga_id
     JOIN org_units pu ON pu.id = p.org_unit_id WHERE p.id = $1`,
    [req.params.planId]
  )).rows[0];
  if (!plan) return res.sendStatus(404);
  if (!await canViewPlan(req.user.id, plan)) return res.sendStatus(403);
  const roles = await rolesFor(req.user.id);
  if (plan.is_example) return res.json({ recommendations: [], started_from: null, facility_active: 0, can_recommend: false });

  const order = `ORDER BY CASE r.status WHEN 'open' THEN 0 WHEN 'acknowledged' THEN 1 WHEN 'addressed' THEN 2 ELSE 3 END, r.created_at DESC`;
  const forPlan = (await pool.query(`${SELECT} WHERE r.plan_id = $2 AND ${VISIBLE_SQL} ${order}`, [req.user.id, plan.id])).rows;
  const startedFrom = plan.recommendation_id
    ? (await pool.query(`${SELECT} WHERE r.id = $2 AND ${VISIBLE_SQL}`, [req.user.id, plan.recommendation_id])).rows[0] || null
    : null;
  const facilityActive = (await pool.query(
    `SELECT count(*)::int AS n FROM recommendations r
     WHERE r.target_type = 'facility' AND r.facility_id = $2 AND r.status IN ('open', 'acknowledged')
       AND r.id IS DISTINCT FROM $3 AND ${VISIBLE_SQL}`,
    [req.user.id, plan.facility_id, plan.recommendation_id]
  )).rows[0].n;
  const target = { target_type: 'plan', unit: { id: plan.org_unit_id, ancestor_ids: plan.unit_ancestor_ids } };
  return res.json({
    recommendations: forPlan.map((row) => present(row, req.user.id, roles)),
    started_from: startedFrom ? present(startedFrom, req.user.id, roles) : null,
    facility_active: facilityActive,
    facility_id: plan.facility_id,
    can_recommend: roles.some((role) => roleCanRecommend(role, target))
  });
}));

// Counts for the dashboard and the sidebar.
router.get('/summary', asyncRoute(async (req, res) => {
  const r = await pool.query(
    `SELECT
       count(*) FILTER (WHERE ${RESPONDS_SQL} AND r.status = 'open')::int AS waiting_for_me,
       count(*) FILTER (WHERE ${RESPONDS_SQL} AND r.status IN ('open', 'acknowledged'))::int AS active_for_me,
       count(*) FILTER (WHERE r.author_id = $1 AND r.status IN ('open', 'acknowledged'))::int AS mine_active,
       count(*) FILTER (WHERE r.author_id = $1 AND r.status = 'addressed')::int AS mine_addressed
     FROM recommendations r
     WHERE ${VISIBLE_SQL}`,
    [req.user.id]
  );
  const roles = await rolesFor(req.user.id);
  return res.json({ ...r.rows[0], can_recommend: roles.some((role) => AUTHOR_ROLES.has(role.code)) });
}));

// Overview for the dashboard (requirements section 15): recommendations the
// user can see in the filtered area, by status and by state or LGA, with
// the oldest still open.
const overviewQuery = z.object({ state_id: uuid.optional(), lga_id: uuid.optional() });
router.get('/overview', asyncRoute(async (req, res) => {
  const q = overviewQuery.safeParse(req.query);
  if (!q.success) return res.status(400).json({ error: 'Invalid filter' });
  const params = [req.user.id];
  let area = '';
  if (q.data.state_id) { params.push(q.data.state_id); area += ` AND r.state_id = $${params.length}`; }
  if (q.data.lga_id) { params.push(q.data.lga_id); area += ` AND r.lga_id = $${params.length}`; }
  const active = `r.status IN ('open', 'acknowledged')`;
  const overdue = `(${active} AND r.due_date < CURRENT_DATE)`;

  const totals = (await pool.query(
    `SELECT count(*) FILTER (WHERE r.status = 'open')::int AS open,
            count(*) FILTER (WHERE r.status = 'acknowledged')::int AS acknowledged,
            count(*) FILTER (WHERE r.status = 'addressed')::int AS addressed,
            count(*) FILTER (WHERE r.status = 'withdrawn')::int AS withdrawn,
            count(*) FILTER (WHERE ${overdue})::int AS overdue,
            count(*) FILTER (WHERE r.kind = 'start_project')::int AS project_requests,
            count(*) FILTER (WHERE r.kind = 'start_project'
              AND EXISTS (SELECT 1 FROM cqi_plans p WHERE p.recommendation_id = r.id))::int AS projects_started,
            round(avg(EXTRACT(EPOCH FROM (
              (SELECT min(e.created_at) FROM recommendation_events e
                WHERE e.recommendation_id = r.id AND e.action = 'addressed') - r.created_at)) / 86400)
              FILTER (WHERE r.status = 'addressed'))::int AS days_to_address
     FROM recommendations r
     WHERE ${VISIBLE_SQL}${area}`,
    params
  )).rows[0];

  // One row per state when no state is chosen and several are visible;
  // otherwise one row per LGA, with state-level recommendations on their own row.
  const counts = `count(*) FILTER (WHERE r.status = 'open')::int AS open,
                  count(*) FILTER (WHERE r.status = 'acknowledged')::int AS acknowledged,
                  count(*) FILTER (WHERE r.status = 'addressed')::int AS addressed,
                  count(*) FILTER (WHERE ${overdue})::int AS overdue`;
  const where = `WHERE r.status <> 'withdrawn' AND ${VISIBLE_SQL}${area}`;
  let rows = [];
  if (!q.data.state_id && !q.data.lga_id) {
    rows = (await pool.query(
      `SELECT s.id, s.name, 'state' AS level, ${counts}
       FROM recommendations r JOIN states s ON s.id = r.state_id ${where}
       GROUP BY s.id, s.name ORDER BY s.name`,
      params
    )).rows;
  }
  if (rows.length < 2) {
    rows = (await pool.query(
      `SELECT l.id, coalesce(l.name, 'Whole state') AS name,
              CASE WHEN l.id IS NULL THEN 'state' ELSE 'lga' END AS level, ${counts}
       FROM recommendations r LEFT JOIN lgas l ON l.id = r.lga_id ${where}
       GROUP BY l.id, l.name ORDER BY (l.id IS NULL) DESC, l.name`,
      params
    )).rows;
  }

  const roles = await rolesFor(req.user.id);
  const oldest = (await pool.query(
    `${SELECT} WHERE ${VISIBLE_SQL}${area} AND ${active} ORDER BY r.created_at ASC LIMIT 5`,
    params
  )).rows.map((row) => present(row, req.user.id, roles));

  return res.json({ totals, by_area: rows, oldest_open: oldest });
}));

router.get('/:id', asyncRoute(async (req, res) => {
  if (!uuid.safeParse(req.params.id).success) return res.sendStatus(400);
  const row = (await pool.query(`${SELECT} WHERE r.id = $2 AND ${VISIBLE_SQL}`, [req.user.id, req.params.id])).rows[0];
  if (!row) return res.sendStatus(404);
  const events = (await pool.query(
    `SELECT e.action, e.comments, e.created_at, u.full_name AS actor_name,
            p.reference_no AS plan_reference
     FROM recommendation_events e
     JOIN users u ON u.id = e.actor_id
     LEFT JOIN cqi_plans p ON p.id = e.plan_id
     WHERE e.recommendation_id = $1
     ORDER BY e.created_at, e.id`,
    [row.id]
  )).rows;
  const roles = await rolesFor(req.user.id);
  return res.json({ ...present(row, req.user.id, roles), events });
}));

// ----------------------------------------------------------------- create

router.post('/', asyncRoute(async (req, res) => {
  const p = createSchema.safeParse(req.body);
  if (!p.success) return res.status(400).json({ ...p.error.flatten(), error: p.error.issues[0]?.message });
  const d = p.data;

  if (d.kind === 'start_project' && d.target_type !== 'facility') {
    return res.status(400).json({ error: 'A recommendation to start a CQI project is made to one facility.' });
  }

  // Work out the full place from the most specific id given.
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    let place = null;
    if (d.target_type === 'plan') {
      place = (await c.query(
        `SELECT p.id AS plan_id, p.facility_id, f.lga_id, l.state_id, p.is_example, u.id AS unit_id, u.ancestor_ids
         FROM cqi_plans p JOIN facilities f ON f.id = p.facility_id JOIN lgas l ON l.id = f.lga_id
         JOIN org_units u ON u.id = f.org_unit_id
         WHERE p.id = $1`, [d.plan_id ?? null])).rows[0];
      if (place?.is_example) place = null;
    } else if (d.target_type === 'facility') {
      place = (await c.query(
        `SELECT NULL::uuid AS plan_id, f.id AS facility_id, f.lga_id, l.state_id, u.id AS unit_id, u.ancestor_ids
         FROM facilities f JOIN lgas l ON l.id = f.lga_id JOIN org_units u ON u.id = f.org_unit_id
         WHERE f.id = $1 AND f.is_active`, [d.facility_id ?? null])).rows[0];
    } else if (d.target_type === 'lga') {
      place = (await c.query(
        `SELECT NULL::uuid AS plan_id, NULL::uuid AS facility_id, l.id AS lga_id, l.state_id, u.id AS unit_id, u.ancestor_ids
         FROM lgas l JOIN org_units u ON u.id = l.org_unit_id WHERE l.id = $1`, [d.lga_id ?? null])).rows[0];
    } else {
      place = (await c.query(
        `SELECT NULL::uuid AS plan_id, NULL::uuid AS facility_id, NULL::uuid AS lga_id, s.id AS state_id, u.id AS unit_id, u.ancestor_ids
         FROM states s JOIN org_units u ON u.id = s.org_unit_id WHERE s.id = $1`, [d.state_id ?? null])).rows[0];
    }
    if (!place) {
      await c.query('ROLLBACK');
      return res.status(400).json({ error: `Choose the ${d.target_type === 'lga' ? 'LGA' : d.target_type} this recommendation is about.` });
    }

    const target = { target_type: d.target_type, unit: { id: place.unit_id, ancestor_ids: place.ancestor_ids } };
    const roles = await rolesFor(req.user.id);
    const role = roles.find((r) => roleCanRecommend(r, target));
    if (!role) {
      await c.query('ROLLBACK');
      return res.status(403).json({ error: 'You can only make recommendations within your own area.' });
    }

    const r = await c.query(
      `INSERT INTO recommendations (author_id, author_role, target_type, state_id, lga_id, facility_id, plan_id,
         kind, title, body, due_date)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       RETURNING *`,
      [req.user.id, role.code, d.target_type, place.state_id, place.lga_id, place.facility_id, place.plan_id,
        d.kind, d.title, d.body, d.due_date || null]
    );
    const rec = r.rows[0];
    await recordEvent(c, rec.id, req.user.id, 'created');

    const people = (await responders(c, rec)).filter((id) => String(id) !== String(req.user.id));
    for (const userId of people) {
      await notify(
        c, userId, 'recommendation.created',
        d.kind === 'start_project' ? 'You are asked to start a CQI project' : 'New recommendation for you',
        `${req.user.full_name ?? 'A supervisor'}: ${d.title}`,
        linkFor(rec.id)
      );
    }
    await c.query('COMMIT');

    const row = (await pool.query(`${SELECT} WHERE r.id = $1`, [rec.id])).rows[0];
    return res.status(201).json({
      message: people.length
        ? `Recommendation sent. ${people.length === 1 ? '1 person was' : `${people.length} people were`} told in-app.`
        : 'Recommendation saved. Nobody holds the role that answers it there yet, so nobody was told.',
      recommendation: present(row, req.user.id, roles)
    });
  } catch (err) {
    await c.query('ROLLBACK');
    throw err;
  } finally {
    c.release();
  }
}));

// ----------------------------------------------------------------- steps

// Each step: which permission it needs, the new status, whether a note is
// required, and who is told.
const STEPS = {
  acknowledge: { allowed: 'can_acknowledge', status: 'acknowledged', event: 'acknowledged', note: false, tell: 'author',
    title: 'Your recommendation was acknowledged' },
  respond: { allowed: 'can_respond', status: null, event: 'responded', note: true, tell: 'author',
    title: 'Reply to your recommendation' },
  address: { allowed: 'can_address', status: 'addressed', event: 'addressed', note: true, tell: 'author',
    title: 'Your recommendation was addressed' },
  reopen: { allowed: 'can_reopen', status: 'acknowledged', event: 'reopened', note: true, tell: 'responders',
    title: 'A recommendation was reopened' },
  withdraw: { allowed: 'can_withdraw', status: 'withdrawn', event: 'withdrawn', note: false, tell: 'responders',
    title: 'A recommendation was withdrawn' }
};

router.post('/:id/:step', asyncRoute(async (req, res) => {
  const step = STEPS[req.params.step];
  if (!step) return res.sendStatus(404);
  if (!uuid.safeParse(req.params.id).success) return res.sendStatus(400);
  const p = commentSchema(step.note).safeParse(req.body || {});
  if (!p.success) return res.status(400).json({ error: p.error.issues[0]?.message });

  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const rec = (await c.query(`${SELECT} WHERE r.id = $2 AND ${VISIBLE_SQL} FOR UPDATE OF r`, [req.user.id, req.params.id])).rows[0];
    if (!rec) {
      await c.query('ROLLBACK');
      return res.sendStatus(404);
    }
    const roles = await rolesFor(req.user.id);
    const can = permissionsFor(req.user.id, roles, rec);
    if (!can[step.allowed]) {
      await c.query('ROLLBACK');
      const why = can.responds || can.is_author
        ? `This recommendation is ${rec.status}, so that step is not possible.`
        : 'Only the people this recommendation is for can answer it, and only its author can withdraw or reopen it.';
      return res.status(can.responds || can.is_author ? 409 : 403).json({ error: why });
    }

    if (step.status) {
      await c.query('UPDATE recommendations SET status = $2, updated_at = now() WHERE id = $1', [rec.id, step.status]);
    } else {
      await c.query('UPDATE recommendations SET updated_at = now() WHERE id = $1', [rec.id]);
    }
    await recordEvent(c, rec.id, req.user.id, step.event, p.data.comments);

    const tell = step.tell === 'author' ? [rec.author_id] : await responders(c, rec);
    for (const userId of tell.filter((id) => String(id) !== String(req.user.id))) {
      await notify(c, userId, `recommendation.${step.event}`, step.title, `${rec.title}${p.data.comments ? `: ${p.data.comments}` : ''}`, linkFor(rec.id));
    }
    await c.query('COMMIT');

    const row = (await pool.query(`${SELECT} WHERE r.id = $1`, [rec.id])).rows[0];
    return res.json({ message: 'Saved.', recommendation: present(row, req.user.id, roles) });
  } catch (err) {
    await c.query('ROLLBACK');
    throw err;
  } finally {
    c.release();
  }
}));

export default router;

/**
 * Used when a Focal Person creates a plan from a "start a CQI project"
 * recommendation (inside the plan-creation transaction). Returns an error
 * message, or null when the link was made.
 */
export async function linkPlanToRecommendation(client, { recommendationId, plan, userId }) {
  const rec = (await client.query('SELECT * FROM recommendations WHERE id = $1 FOR UPDATE', [recommendationId])).rows[0];
  if (!rec) return 'That recommendation was not found.';
  if (rec.kind !== 'start_project') return 'That recommendation does not ask for a CQI project.';
  if (String(rec.facility_id) !== String(plan.facility_id)) return 'That recommendation is for a different facility.';
  if (!['open', 'acknowledged'].includes(rec.status)) return `That recommendation is already ${rec.status}.`;

  if (rec.status === 'open') {
    await client.query(`UPDATE recommendations SET status = 'acknowledged', updated_at = now() WHERE id = $1`, [rec.id]);
  } else {
    await client.query('UPDATE recommendations SET updated_at = now() WHERE id = $1', [rec.id]);
  }
  await recordEvent(client, rec.id, userId, 'plan_started', null, plan.id);
  if (String(rec.author_id) !== String(userId)) {
    await notify(
      client, rec.author_id, 'recommendation.plan_started',
      'A CQI project was started from your recommendation',
      `${plan.reference_no}: ${plan.title}`,
      `/plans/${plan.reference_no}/overview`
    );
  }
  return null;
}
