import { pool } from '../../config/db.js';

// The training example plan (requirements section 10.2): one complete,
// read-only CQI plan that every signed-in user can open from the guides.
// It sits at a closed placeholder facility so it never appears in
// registration, plan lists, dashboards or reports, and nobody can edit it.

export const EXAMPLE_REFERENCE = 'CQI-EXAMPLE-VL';
const FACILITY_NAME = 'Example Health Centre (training example)';

const PROBLEM = 'Between July and September, only 312 of the 520 clients on ART who were due a viral load test had a sample collected (60%). The national target is 95%. Most missed clients came on Tuesdays and Thursdays, the busiest clinic days.';

// [category, statement, priority]
const CAUSES = [
  ['health_workers', 'Clinicians do not check whether a client is due a VL test during consultation', true],
  ['health_workers', 'Two new clinicians have not been oriented on the VL schedule', false],
  ['clients_community', 'Clients leave before reaching the lab because of long queues', true],
  ['clients_community', 'Some clients refuse a repeat blood draw', false],
  ['processes', 'The VL due list is not printed from the EMR before clinic day', true],
  ['processes', 'No one follows up clients who miss sample collection', true],
  ['tools_supplies', 'Sample bottles ran out for three weeks in August', true],
  ['documentation_data', 'VL results are not updated in the EMR, so some clients look not due', false],
  ['management_policy', 'VL coverage is not reviewed at the CQI meeting', true],
  ['environment', 'The lab stops taking samples at 1 pm, before the afternoon clinic ends', false]
];

// [title, cause indexes, expected output, how often, status, responsible, due in days]
const ACTIVITIES = [
  ['Print the VL due list every Friday and clip it to each clinician’s register', [0, 4], 'Due list in every consulting room each Monday', 'weekly', 'completed', 'Data clerk', 30],
  ['Draw blood in the consulting room for clients due a VL test', [2], 'Sample taken at the same visit', 'every_visit', 'in_progress', 'ART nurse', 90],
  ['Call clients who missed sample collection and book them for the next clinic day', [5], 'Call log with a new date for every missed client', 'weekly', 'in_progress', 'Case manager', 90],
  ['Reorder sample bottles when stock falls below two weeks’ supply', [6], 'Stock card with a reorder level on the lab door', 'monthly', 'completed', 'Laboratory scientist', 21],
  ['Review VL coverage on a run chart at the monthly CQI meeting', [8], 'Updated run chart and meeting notes', 'monthly', 'in_progress', 'Facility CQI Focal Person', 120]
];

const isoDay = (date) => date.toISOString().slice(0, 10);
const inDays = (days) => isoDay(new Date(Date.now() + days * 86400000));

/** Creates the example plan once. Returns its reference, or null when it cannot be made yet. */
export async function ensureExamplePlan() {
  const existing = await pool.query('SELECT id FROM cqi_plans WHERE is_example');
  if (existing.rowCount) {
    // Keep the example's target date ahead of today so its objective stays SMART.
    await pool.query(
      `UPDATE cqi_objectives SET target_date = $2
       WHERE plan_id = $1 AND target_date < CURRENT_DATE + 30`,
      [existing.rows[0].id, inDays(150)]
    );
    return EXAMPLE_REFERENCE;
  }

  const admin = await pool.query(
    `SELECT a.user_id FROM user_role_assignments a JOIN roles r ON r.id = a.role_id
     WHERE r.code = 'super_admin' ORDER BY a.created_at LIMIT 1`
  );
  const lga = await pool.query(
    `SELECT l.id FROM lgas l JOIN states s ON s.id = l.state_id
     ORDER BY s.is_active DESC, s.name, l.name LIMIT 1`
  );
  if (!admin.rowCount || !lga.rowCount) return null;
  const createdBy = admin.rows[0].user_id;

  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    await c.query('LOCK TABLE cqi_plans IN SHARE ROW EXCLUSIVE MODE');
    if ((await c.query('SELECT 1 FROM cqi_plans WHERE is_example')).rowCount) {
      await c.query('ROLLBACK');
      return EXAMPLE_REFERENCE;
    }

    let facility = await c.query('SELECT id FROM facilities WHERE name = $1', [FACILITY_NAME]);
    if (!facility.rowCount) {
      facility = await c.query(
        `INSERT INTO facilities (lga_id, name, facility_type, is_active, closed_at, closed_reason)
         VALUES ($1, $2, 'Training example', false, now(),
           'Holds the training example CQI plan. Not a real facility.')
         RETURNING id`,
        [lga.rows[0].id, FACILITY_NAME]
      );
    }

    const plan = await c.query(
      `INSERT INTO cqi_plans (facility_id, title, description, created_by, approval_status,
         implementation_status, reference_no, gap_source, is_example)
       VALUES ($1, 'Increase viral load coverage among clients on ART', $2, $3, 'approved',
         'in_progress', $4, 'self_assessment', true)
       RETURNING id`,
      [facility.rows[0].id, PROBLEM, createdBy, EXAMPLE_REFERENCE]
    );
    const planId = plan.rows[0].id;

    const causeIds = [];
    for (const [index, [category, statement, priority]] of CAUSES.entries()) {
      const r = await c.query(
        `INSERT INTO cqi_root_causes (plan_id, category, statement, is_priority, position, created_by)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [planId, category, statement, priority, index + 1, createdBy]
      );
      causeIds.push(r.rows[0].id);
    }

    const objective = await c.query(
      `INSERT INTO cqi_objectives (plan_id, statement, baseline, target, unit, target_date,
         feasibility_evidence, relevance_rationale)
       VALUES ($1, $2, 60, 90, 'Percent', $3, $4, $5)
       RETURNING id`,
      [
        planId,
        `Increase the proportion of clients on ART who are due a viral load test and have a sample collected, from 60% to 90% by ${inDays(150)}`,
        inDays(150),
        'The facility already has a working phlebotomy point and sample transport twice a week. Most missed clients come on two clinic days, so a due list and same-room sample collection can reach them.',
        'A viral load result shows whether treatment is working. Clients without one cannot be switched to better treatment or supported with adherence counselling in time.'
      ]
    );

    for (const [index, [title, causes, output, frequency, status, responsible, due]] of ACTIVITIES.entries()) {
      const r = await c.query(
        `INSERT INTO action_plans (plan_id, objective_id, title, description, due_date, status,
           expected_output, frequency, reference_no)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING id`,
        [
          planId,
          objective.rows[0].id,
          title,
          `Responsible in a real plan: ${responsible}.`,
          inDays(due),
          status,
          output,
          frequency,
          `ACT-EXAMPLE-${String(index + 1).padStart(2, '0')}`
        ]
      );
      await c.query(
        `INSERT INTO action_root_causes (action_plan_id, root_cause_id, plan_id)
         SELECT $1, unnest($2::uuid[]), $3`,
        [r.rows[0].id, causes.map((i) => causeIds[i]), planId]
      );
    }

    await c.query('COMMIT');
    return EXAMPLE_REFERENCE;
  } catch (err) {
    await c.query('ROLLBACK');
    throw err;
  } finally {
    c.release();
  }
}
