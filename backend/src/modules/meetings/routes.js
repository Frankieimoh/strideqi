import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../../config/db.js';
import { requireAuth } from '../../middleware/auth.js';
import { adminScope, audit, managesState } from '../shared/admin.js';
import { PLAN_VIEW_SQL } from '../shared/permissions.js';
import { asyncRoute, canAccessFacility, canViewPlan } from '../shared/scope.js';
import { FREQUENCIES, meetingGaps, meetingSchema, periodFor } from './rules.js';
import { removeStoredFile } from '../evidence/files.js';

// CQI meetings of a facility (board 16). See rules.js for what counts.
//   GET    /api/meetings/facilities          facilities in my area, with this period's meeting state
//   GET    /api/meetings?facility_id=        meetings of one facility
//   GET    /api/meetings/plan/:planId        meetings that discussed a plan
//   GET    /api/meetings/:id                 one meeting with its minutes
//   POST   /api/meetings                     Focal Person records a meeting
//   PUT    /api/meetings/:id                 Focal Person corrects it
//   DELETE /api/meetings/:id                 Focal Person removes it
//   GET    /api/meetings/frequency           every state's choice (System setup)
//   PUT    /api/meetings/frequency/:stateId  Super Admin or the state's coordinator sets it
// The attendance sheet is uploaded through /api/evidence.

const router = Router();
router.use(requireAuth);

const uuid = z.string().uuid();

const problemsOf = (error) => error.issues.map((i) => i.message);

async function isFocalOf(client, userId, facilityId) {
  const r = await client.query(
    `SELECT 1 FROM user_role_assignments a JOIN roles r ON r.id = a.role_id
     WHERE a.user_id = $1 AND r.code = 'facility_focal' AND a.scope_type = 'facility' AND a.facility_id = $2`,
    [userId, facilityId]
  );
  return r.rowCount > 0;
}

const MEETING_SELECT = `
  SELECT m.id, m.facility_id, to_char(m.meeting_date, 'YYYY-MM-DD') AS meeting_date, m.meeting_type,
         m.attended_count, m.roles_present, m.decisions, m.created_at, m.updated_at,
         u.full_name AS recorded_by_name, f.name AS facility_name,
         coalesce((SELECT json_agg(json_build_object('plan_id', mp.plan_id, 'reviewed', mp.reviewed,
                     'reference_no', p.reference_no, 'title', p.title) ORDER BY p.reference_no)
                   FROM cqi_meeting_plans mp JOIN cqi_plans p ON p.id = mp.plan_id
                   WHERE mp.meeting_id = m.id), '[]') AS plans,
         coalesce((SELECT json_agg(json_build_object('id', ap.id, 'text', ap.text, 'person', ap.person,
                     'due_date', to_char(ap.due_date, 'YYYY-MM-DD'), 'plan_id', ap.plan_id,
                     'action_plan_id', ap.action_plan_id, 'activity_ref', ac.reference_no) ORDER BY ap.position)
                   FROM cqi_meeting_action_points ap LEFT JOIN action_plans ac ON ac.id = ap.action_plan_id
                   WHERE ap.meeting_id = m.id), '[]') AS action_points,
         coalesce((SELECT json_agg(json_build_object('id', x.id, 'mime_type', x.mime_type, 'size_bytes', x.size_bytes,
                     'original_filename', x.original_filename) ORDER BY x.uploaded_at)
                   FROM cqi_attachments x WHERE x.meeting_id = m.id), '[]') AS attendance_files
  FROM cqi_meetings m
  JOIN facilities f ON f.id = m.facility_id
  LEFT JOIN users u ON u.id = m.recorded_by`;

const withState = (m) => {
  const gaps = meetingGaps(m);
  return { ...m, counts: gaps.length === 0, missing: gaps };
};

async function loadMeeting(client, id) {
  return (await client.query(`${MEETING_SELECT} WHERE m.id = $1`, [id])).rows[0] || null;
}

router.get('/frequency', asyncRoute(async (req, res) => {
  const scope = await adminScope(pool, req.user.id);
  const rows = (await pool.query(
    'SELECT id, name, code, meeting_frequency FROM states WHERE is_active ORDER BY name'
  )).rows;
  res.json(rows.map((s) => ({ ...s, can_change: managesState(scope, s.id) })));
}));

router.put('/frequency/:stateId', asyncRoute(async (req, res) => {
  if (!uuid.safeParse(req.params.stateId).success) return res.status(400).json({ error: 'Invalid state ID' });
  const body = z.object({ meeting_frequency: z.enum(FREQUENCIES) }).safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: 'Choose monthly or quarterly.' });
  const scope = await adminScope(pool, req.user.id);
  if (!managesState(scope, req.params.stateId)) {
    return res.status(403).json({ error: 'Only the Super Administrator or this state\'s coordinator can change this.' });
  }
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const r = await c.query('UPDATE states SET meeting_frequency = $2 WHERE id = $1 RETURNING id, name, meeting_frequency',
      [req.params.stateId, body.data.meeting_frequency]);
    if (!r.rowCount) { await c.query('ROLLBACK'); return res.sendStatus(404); }
    await audit(c, req.user.id, 'meeting.frequency_changed', 'state', req.params.stateId, { meeting_frequency: body.data.meeting_frequency });
    await c.query('COMMIT');
    res.json(r.rows[0]);
  } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
}));

// A plan that is still going: not an example, not rejected, not completed or closed.
export const ACTIVE_PLAN_SQL = (p) =>
  `NOT ${p}.is_example AND ${p}.approval_status <> 'rejected' AND ${p}.implementation_status NOT IN ('completed', 'closed')`;

/**
 * Facilities in the user's area with this period's meeting state. Used by the
 * Meetings tab and the dashboard ("facilities with no meeting this quarter").
 */
export async function facilitiesWithMeetings(client, userId, today = new Date()) {
  const rows = (await client.query(
    `SELECT f.id, f.name, l.name AS lga_name, s.name AS state_name, s.id AS state_id, s.meeting_frequency,
            (SELECT json_agg(json_build_object('meeting_date', to_char(m.meeting_date, 'YYYY-MM-DD'),
                      'attended_count', m.attended_count, 'decisions', m.decisions,
                      'plans', (SELECT coalesce(json_agg(json_build_object('reviewed', mp.reviewed)), '[]')
                                FROM cqi_meeting_plans mp WHERE mp.meeting_id = m.id))
                      ORDER BY m.meeting_date DESC)
             FROM cqi_meetings m WHERE m.facility_id = f.id) AS meetings,
            (SELECT count(*)::int FROM cqi_plans p
             WHERE p.facility_id = f.id AND ${ACTIVE_PLAN_SQL('p')}) AS active_plans
     FROM facilities f JOIN lgas l ON l.id = f.lga_id JOIN states s ON s.id = l.state_id
     WHERE f.is_active AND f.closed_at IS NULL AND ${PLAN_VIEW_SQL}
     ORDER BY s.name, l.name, f.name`,
    [userId]
  )).rows;
  return rows.map(({ meetings, ...f }) => {
    const period = periodFor(f.meeting_frequency, today);
    const list = meetings || [];
    const inPeriod = list.filter((m) => m.meeting_date >= period.start && m.meeting_date <= period.end);
    const counted = inPeriod.find((m) => meetingGaps(m).length === 0);
    return {
      ...f,
      period,
      last_meeting_date: list[0]?.meeting_date || null,
      met_this_period: Boolean(counted),
      // A meeting this period that does not count yet: the minutes are not complete.
      incomplete_this_period: !counted && inPeriod.length > 0,
      // What the latest meeting this period still needs, when none counts yet.
      missing: !counted && inPeriod.length ? meetingGaps(inPeriod[0]) : [],
      // Only a facility with an active CQI plan is expected to meet (Frank, 14 December 2026).
      expected: f.active_plans > 0
    };
  });
}

router.get('/facilities', asyncRoute(async (req, res) => {
  res.json(await facilitiesWithMeetings(pool, req.user.id));
}));

router.get('/', asyncRoute(async (req, res) => {
  const facilityId = req.query.facility_id;
  if (!uuid.safeParse(facilityId).success) return res.status(400).json({ error: 'Choose a facility.' });
  if (!(await canAccessFacility(req.user.id, facilityId))) return res.sendStatus(403);
  const rows = (await pool.query(`${MEETING_SELECT} WHERE m.facility_id = $1 ORDER BY m.meeting_date DESC, m.created_at DESC`, [facilityId])).rows;
  const frequency = (await pool.query(
    `SELECT s.meeting_frequency FROM facilities f JOIN lgas l ON l.id = f.lga_id JOIN states s ON s.id = l.state_id WHERE f.id = $1`,
    [facilityId]
  )).rows[0]?.meeting_frequency || 'quarterly';
  // The plans this facility can discuss: every plan except rejected ones.
  const plans = (await pool.query(
    `SELECT id, reference_no, title, approval_status, implementation_status FROM cqi_plans
     WHERE facility_id = $1 AND NOT is_example AND approval_status <> 'rejected' ORDER BY created_at DESC`,
    [facilityId]
  )).rows;
  res.json({
    frequency,
    period: periodFor(frequency),
    can_record: await isFocalOf(pool, req.user.id, facilityId),
    plans,
    meetings: rows.map(withState)
  });
}));

router.get('/plan/:planId', asyncRoute(async (req, res) => {
  if (!uuid.safeParse(req.params.planId).success) return res.status(400).json({ error: 'Invalid plan ID' });
  const plan = (await pool.query('SELECT id, facility_id, is_example FROM cqi_plans WHERE id = $1', [req.params.planId])).rows[0];
  if (!plan) return res.sendStatus(404);
  if (!(await canViewPlan(req.user.id, plan))) return res.sendStatus(403);
  const rows = (await pool.query(
    `${MEETING_SELECT} WHERE EXISTS (SELECT 1 FROM cqi_meeting_plans mp WHERE mp.meeting_id = m.id AND mp.plan_id = $1)
     ORDER BY m.meeting_date DESC`,
    [plan.id]
  )).rows;
  res.json(rows.map((m) => {
    const full = withState(m);
    return { ...full, reviewed: m.plans.find((p) => p.plan_id === plan.id)?.reviewed || '' };
  }));
}));

router.get('/:id', asyncRoute(async (req, res) => {
  if (!uuid.safeParse(req.params.id).success) return res.status(400).json({ error: 'Invalid meeting ID' });
  const m = await loadMeeting(pool, req.params.id);
  if (!m) return res.sendStatus(404);
  if (!(await canAccessFacility(req.user.id, m.facility_id))) return res.sendStatus(403);
  res.json(withState(m));
}));

/** Saves the minutes' plans and action points; makes activities where asked. */
async function saveMinutes(c, userId, meetingId, facilityId, data) {
  const planIds = [...new Set([...data.plans.map((p) => p.plan_id), ...data.action_points.map((a) => a.plan_id).filter(Boolean)])];
  const plans = planIds.length ? (await c.query(
    'SELECT id, facility_id, approval_status, reference_no FROM cqi_plans WHERE id = ANY($1::uuid[])', [planIds]
  )).rows : [];
  const byId = new Map(plans.map((p) => [p.id, p]));
  if (planIds.some((id) => byId.get(id)?.facility_id !== facilityId)) {
    return 'Only this facility\'s own plans can be discussed in its meeting.';
  }
  await c.query('DELETE FROM cqi_meeting_plans WHERE meeting_id = $1', [meetingId]);
  for (const p of data.plans) {
    await c.query('INSERT INTO cqi_meeting_plans (meeting_id, plan_id, reviewed) VALUES ($1, $2, $3)', [meetingId, p.plan_id, p.reviewed]);
  }
  // Points already made into activities keep their link.
  const kept = new Map((await c.query(
    'SELECT text, plan_id, action_plan_id FROM cqi_meeting_action_points WHERE meeting_id = $1 AND action_plan_id IS NOT NULL', [meetingId]
  )).rows.map((r) => [`${r.plan_id}|${r.text}`, r.action_plan_id]));
  await c.query('DELETE FROM cqi_meeting_action_points WHERE meeting_id = $1', [meetingId]);
  for (const [i, a] of data.action_points.entries()) {
    let activityId = kept.get(`${a.plan_id || null}|${a.text}`) || null;
    if (a.make_activity && !activityId) {
      const plan = byId.get(a.plan_id);
      if (!plan) return 'Choose the plan an action point should become an activity of.';
      if (!['draft', 'revision_required'].includes(plan.approval_status)) {
        return `${plan.reference_no} is not a draft, so it cannot take a new activity. Keep it as an action point.`;
      }
      activityId = (await c.query(
        `INSERT INTO action_plans (plan_id, title, due_date, frequency) VALUES ($1, $2, $3, 'once') RETURNING id`,
        [plan.id, a.text.slice(0, 250), a.due_date || null]
      )).rows[0].id;
      await audit(c, userId, 'cqi.action.created_from_meeting', 'action_plan', activityId, { meeting_id: meetingId });
    }
    await c.query(
      `INSERT INTO cqi_meeting_action_points (meeting_id, position, text, person, due_date, plan_id, action_plan_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [meetingId, i, a.text, a.person, a.due_date || null, a.plan_id || null, activityId]
    );
  }
  return null;
}

function badDate(data) {
  const today = new Date().toISOString().slice(0, 10);
  if (data.meeting_date > today) return 'The meeting date cannot be in the future.';
  return null;
}

router.post('/', asyncRoute(async (req, res) => {
  const parsed = meetingSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: problemsOf(parsed.error)[0], problems: problemsOf(parsed.error) });
  const data = parsed.data;
  const dateProblem = badDate(data);
  if (dateProblem) return res.status(400).json({ error: dateProblem });
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    if (!(await isFocalOf(c, req.user.id, data.facility_id))) {
      await c.query('ROLLBACK');
      return res.status(403).json({ error: 'Only the facility\'s CQI Focal Person records its meetings.' });
    }
    const id = (await c.query(
      `INSERT INTO cqi_meetings (facility_id, meeting_date, meeting_type, attended_count, roles_present, decisions, recorded_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [data.facility_id, data.meeting_date, data.meeting_type, data.attended_count ?? null, data.roles_present, data.decisions, req.user.id]
    )).rows[0].id;
    const problem = await saveMinutes(c, req.user.id, id, data.facility_id, data);
    if (problem) { await c.query('ROLLBACK'); return res.status(400).json({ error: problem }); }
    // Audit: no minutes text, only what happened.
    await audit(c, req.user.id, 'meeting.recorded', 'cqi_meeting', id, { facility_id: data.facility_id, meeting_date: data.meeting_date });
    await c.query('COMMIT');
    const saved = withState(await loadMeeting(pool, id));
    res.status(201).json({ ...saved, message: saved.counts ? 'Meeting saved. It counts for this period.' : `Meeting saved. To count, add ${saved.missing.join(', ')}.` });
  } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
}));

router.put('/:id', asyncRoute(async (req, res) => {
  if (!uuid.safeParse(req.params.id).success) return res.status(400).json({ error: 'Invalid meeting ID' });
  const parsed = meetingSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: problemsOf(parsed.error)[0], problems: problemsOf(parsed.error) });
  const data = parsed.data;
  const dateProblem = badDate(data);
  if (dateProblem) return res.status(400).json({ error: dateProblem });
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const m = (await c.query('SELECT id, facility_id FROM cqi_meetings WHERE id = $1 FOR UPDATE', [req.params.id])).rows[0];
    if (!m) { await c.query('ROLLBACK'); return res.sendStatus(404); }
    if (m.facility_id !== data.facility_id || !(await isFocalOf(c, req.user.id, m.facility_id))) {
      await c.query('ROLLBACK');
      return res.status(403).json({ error: 'Only the facility\'s CQI Focal Person changes its meetings.' });
    }
    await c.query(
      `UPDATE cqi_meetings SET meeting_date = $2, meeting_type = $3, attended_count = $4, roles_present = $5, decisions = $6, updated_at = now()
       WHERE id = $1`,
      [m.id, data.meeting_date, data.meeting_type, data.attended_count ?? null, data.roles_present, data.decisions]
    );
    const problem = await saveMinutes(c, req.user.id, m.id, m.facility_id, data);
    if (problem) { await c.query('ROLLBACK'); return res.status(400).json({ error: problem }); }
    await audit(c, req.user.id, 'meeting.changed', 'cqi_meeting', m.id, { facility_id: m.facility_id });
    await c.query('COMMIT');
    const saved = withState(await loadMeeting(pool, m.id));
    res.json({ ...saved, message: saved.counts ? 'Meeting updated. It counts for this period.' : `Meeting updated. To count, add ${saved.missing.join(', ')}.` });
  } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
}));

router.delete('/:id', asyncRoute(async (req, res) => {
  if (!uuid.safeParse(req.params.id).success) return res.status(400).json({ error: 'Invalid meeting ID' });
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const m = (await c.query('SELECT id, facility_id FROM cqi_meetings WHERE id = $1 FOR UPDATE', [req.params.id])).rows[0];
    if (!m) { await c.query('ROLLBACK'); return res.sendStatus(404); }
    if (!(await isFocalOf(c, req.user.id, m.facility_id))) {
      await c.query('ROLLBACK');
      return res.status(403).json({ error: 'Only the facility\'s CQI Focal Person removes its meetings.' });
    }
    const files = (await c.query('SELECT storage_key FROM cqi_attachments WHERE meeting_id = $1', [m.id])).rows;
    await c.query('DELETE FROM cqi_meetings WHERE id = $1', [m.id]);
    await audit(c, req.user.id, 'meeting.removed', 'cqi_meeting', m.id, { facility_id: m.facility_id, files: files.length });
    await c.query('COMMIT');
    await Promise.all(files.map((f) => removeStoredFile(f.storage_key)));
    res.json({ message: 'Meeting removed.' });
  } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
}));

export default router;
