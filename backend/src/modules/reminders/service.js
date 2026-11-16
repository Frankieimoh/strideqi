// Deadline reminders (agreed 16 November 2026), in-app only until email is set up.
//
// - An activity on an approved plan that is not completed or cancelled:
//   the responsible person is told 3 days before its due date (or the Focal
//   Person if nobody is responsible); once it is late, the responsible person
//   and the Focal Person are told, and again every 7 days while it stays late.
// - A plan waiting for review longer than its stage allows (5 days): the
//   reviewers at that stage are told, and again every 3 days until they decide.
//
// reminder_log remembers what was sent, so the hourly check never repeats a
// reminder, even after the server restarts.
import { pool } from '../../config/db.js';
import { notify } from '../shared/admin.js';
import { localToday } from '../cqi/resultsRules.js';
import { activityReminder, plural, reviewReminder } from './rules.js';

const STAGE_WORDS = { lga_supervisor: 'LGA review', state_coordinator: 'State CQI Coordinator review', gon_administrator: 'GON final approval' };

const longDate = (day) => new Date(`${day}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

// Records a reminder; false when it was already sent.
async function firstTime(client, kind, entityId, key) {
  const r = await client.query(
    `INSERT INTO reminder_log (kind, entity_id, period_key) VALUES ($1, $2, $3)
     ON CONFLICT (kind, entity_id, period_key) DO NOTHING RETURNING id`,
    [kind, entityId, key]
  );
  return r.rowCount === 1;
}

async function focalPeople(client, facilityId) {
  return (await client.query(
    `SELECT DISTINCT a.user_id FROM user_role_assignments a JOIN roles r ON r.id = a.role_id
       JOIN users u ON u.id = a.user_id AND u.is_active = true
      WHERE r.code = 'facility_focal' AND a.facility_id = $1`,
    [facilityId]
  )).rows.map((r) => r.user_id);
}

async function activeUser(client, userId) {
  if (!userId) return false;
  return (await client.query('SELECT 1 FROM users WHERE id = $1 AND is_active = true', [userId])).rowCount === 1;
}

async function activityReminders(today) {
  const rows = (await pool.query(
    `SELECT a.id, a.reference_no, a.title, a.assigned_to, to_char(a.due_date, 'YYYY-MM-DD') AS due_date,
            p.reference_no AS plan_ref, p.facility_id
     FROM action_plans a JOIN cqi_plans p ON p.id = a.plan_id
     WHERE p.approval_status = 'approved' AND p.implementation_status NOT IN ('completed', 'closed')
       AND NOT p.is_example AND a.status NOT IN ('completed', 'cancelled')
       AND a.due_date IS NOT NULL AND a.due_date <= $1::date + 3`,
    [today]
  )).rows;
  let sent = 0;
  for (const a of rows) {
    const due = activityReminder(a.due_date, today);
    if (!due) continue;
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      const kind = due.key === 'soon' ? 'activity.due_soon' : 'activity.overdue';
      if (!await firstTime(c, kind, a.id, due.key)) { await c.query('ROLLBACK'); continue; }
      const owner = await activeUser(c, a.assigned_to) ? [a.assigned_to] : [];
      const focals = await focalPeople(c, a.facility_id);
      const link = `/plans/${encodeURIComponent(a.plan_ref)}/progress`;
      if (due.key === 'soon') {
        const when = due.days === 0 ? 'today' : due.days === 1 ? 'tomorrow' : `in ${due.days} days, on ${longDate(a.due_date)}`;
        for (const u of owner.length ? owner : focals) {
          await notify(c, u, 'cqi.activity.due_soon', `Activity due soon: ${a.reference_no}`,
            `"${a.title}" on ${a.plan_ref} is due ${when}.`, link);
        }
      } else {
        for (const u of new Set([...owner, ...focals])) {
          await notify(c, u, 'cqi.activity.overdue', `Activity overdue: ${a.reference_no}`,
            `"${a.title}" on ${a.plan_ref} was due on ${longDate(a.due_date)} and is not completed (${plural(due.late, 'day', 'days')} late).`, link);
        }
      }
      await c.query('COMMIT');
      sent += 1;
    } catch (err) {
      await c.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      c.release();
    }
  }
  return sent;
}

async function reviewReminders(now) {
  const rows = (await pool.query(
    `SELECT i.id AS instance_id, i.current_step, i.started_at, i.workflow_snapshot,
            p.id AS plan_id, p.reference_no, p.title, f.lga_id, l.state_id,
            (SELECT max(x.created_at) FROM plan_approval_actions x
              WHERE x.instance_id = i.id AND x.step_order < i.current_step) AS stage_since
     FROM plan_approval_instances i
     JOIN cqi_plan_versions v ON v.id = i.plan_version_id
     JOIN cqi_plans p ON p.id = v.plan_id AND NOT p.is_example
     JOIN facilities f ON f.id = p.facility_id
     JOIN lgas l ON l.id = f.lga_id
     WHERE i.status = 'pending'`
  )).rows;
  let sent = 0;
  for (const r of rows) {
    const step = (r.workflow_snapshot?.steps || []).find((s) => s.step_order === r.current_step);
    if (!step) continue;
    const since = r.stage_since || r.started_at;
    const late = reviewReminder(since, Number(step.due_days || 5), now);
    if (!late) continue;
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      // One set of reminders per stage of each review.
      if (!await firstTime(c, 'review.overdue', r.instance_id, `step-${r.current_step}-${late.key}`)) { await c.query('ROLLBACK'); continue; }
      const reviewers = (await c.query(
        `SELECT DISTINCT a.user_id FROM user_role_assignments a JOIN roles ro ON ro.id = a.role_id
           JOIN users u ON u.id = a.user_id AND u.is_active = true
          WHERE ro.code = $1 AND ((a.scope_type = 'lga' AND a.lga_id = $2) OR (a.scope_type = 'state' AND a.state_id = $3))`,
        [step.role_code, r.lga_id, r.state_id]
      )).rows;
      const stage = STAGE_WORDS[step.role_code] || 'review';
      for (const u of reviewers) {
        await notify(c, u.user_id, 'cqi.review.overdue', `Review overdue: ${r.reference_no}`,
          `${r.title} has waited ${plural(late.waited, 'day', 'days')} for your ${stage}. The stage allows ${plural(Number(step.due_days || 5), 'day', 'days')}.`,
          `/plans/${encodeURIComponent(r.reference_no)}/review`);
      }
      await c.query('COMMIT');
      sent += 1;
    } catch (err) {
      await c.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      c.release();
    }
  }
  return sent;
}

/** Sends every reminder that is due now. Returns how many activities and reviews were reminded. */
export async function sendDueReminders(now = new Date()) {
  const today = localToday(now);
  const activities = await activityReminders(today);
  const reviews = await reviewReminders(now);
  return { activities, reviews };
}
