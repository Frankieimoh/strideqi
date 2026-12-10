import { pool } from '../../config/db.js';
import { ROLE_LABELS, startRoleHistory, endRoleHistory, notify, audit } from '../shared/admin.js';

// Redeployment (move) requests. Within a state: pending -> approved -> applied.
// Between states: pending -> released (by the current state's coordinator)
// -> approved (by the new state's coordinator) -> applied.
// A move is applied on its effective date: straight away if the date has come,
// otherwise by applyDueMoves(), which the server runs on start and every hour.

export const OPEN_STATUSES = ['pending', 'released', 'approved'];

export async function loadMove(client, id, lock = false) {
  const r = await client.query(
    `SELECT m.*, u.full_name, u.email, u.account_status,
       fs.name AS from_state_name, fl.name AS from_lga_name, ff.name AS from_facility_name, ffl.name AS from_facility_lga_name,
       ts.name AS to_state_name, tl.name AS to_lga_name, tf.name AS to_facility_name, tfl.name AS to_facility_lga_name,
       rb.full_name AS requested_by_name, relb.full_name AS released_by_name, db.full_name AS decided_by_name
     FROM redeployment_requests m
     JOIN users u ON u.id = m.user_id
     JOIN states fs ON fs.id = m.from_state_id
     LEFT JOIN lgas fl ON fl.id = m.from_lga_id
     LEFT JOIN facilities ff ON ff.id = m.from_facility_id
     LEFT JOIN lgas ffl ON ffl.id = ff.lga_id
     JOIN states ts ON ts.id = m.to_state_id
     LEFT JOIN lgas tl ON tl.id = m.to_lga_id
     LEFT JOIN facilities tf ON tf.id = m.to_facility_id
     LEFT JOIN lgas tfl ON tfl.id = tf.lga_id
     JOIN users rb ON rb.id = m.requested_by
     LEFT JOIN users relb ON relb.id = m.released_by
     LEFT JOIN users db ON db.id = m.decided_by
     WHERE m.id = $1 ${lock ? 'FOR UPDATE OF m' : ''}`,
    [id]
  );
  return r.rows[0] || null;
}

export function placeLabel(m, side) {
  const facility = m[`${side}_facility_name`];
  const lga = m[`${side}_lga_name`] || m[`${side}_facility_lga_name`];
  const state = m[`${side}_state_name`];
  if (facility) return `${facility}, ${lga} LGA, ${state}`;
  if (lga) return `${lga} LGA, ${state}`;
  return `${state} State`;
}

export const isCrossState = (m) => m.from_state_id !== m.to_state_id;

/** Whose turn it is: the state that acts next. */
export function nextStateId(m) {
  if (m.status === 'pending') return m.from_state_id;
  if (m.status === 'released') return m.to_state_id;
  return null;
}

export function stageOf(m) {
  if (m.status === 'pending') {
    return isCrossState(m)
      ? { step: 'release', text: `Step 1 of 2: waiting for release by ${m.from_state_name}` }
      : { step: 'approve', text: `Within ${m.from_state_name}: waiting for State CQI Coordinator approval` };
  }
  if (m.status === 'released') return { step: 'accept', text: `Step 2 of 2: released by ${m.from_state_name}, waiting for acceptance by ${m.to_state_name}` };
  if (m.status === 'approved') return { step: null, text: `Approved; takes effect on ${String(m.effective_date).slice(0, 10)}` };
  return { step: null, text: { applied: 'Done', returned: 'Returned for clarification', rejected: 'Rejected', withdrawn: 'Withdrawn' }[m.status] || m.status };
}

/** What the person leaves behind at the place they are leaving. */
export async function handoverSummary(client, m) {
  const items = [];
  const candidates = [];
  if (m.from_facility_id) {
    const acts = await client.query(
      `SELECT a.id, a.reference_no, a.title FROM action_plans a JOIN cqi_plans p ON p.id = a.plan_id
       WHERE a.assigned_to = $1 AND p.facility_id = $2 AND a.status NOT IN ('completed', 'cancelled') ORDER BY a.reference_no`,
      [m.user_id, m.from_facility_id]
    );
    if (acts.rowCount) items.push({ key: 'activities', count: acts.rowCount, titles: acts.rows.slice(0, 10).map((a) => `${a.reference_no}: ${a.title}`) });
    const people = await client.query(
      `SELECT DISTINCT u.id, u.full_name, r.code AS role_code FROM user_role_assignments a JOIN roles r ON r.id = a.role_id
       JOIN users u ON u.id = a.user_id
       WHERE a.facility_id = $1 AND u.id <> $2 AND u.account_status = 'approved'
         AND r.code IN ('facility_focal', 'facility_team_member') ORDER BY u.full_name`,
      [m.from_facility_id, m.user_id]
    );
    candidates.push(...people.rows.map((p) => ({ id: p.id, name: p.full_name, role_label: ROLE_LABELS[p.role_code] })));
    if (m.from_role_code === 'facility_focal') {
      const plans = await client.query(
        `SELECT count(*)::int AS n FROM cqi_plans WHERE facility_id = $1 AND approval_status IN ('draft', 'revision_required', 'submitted', 'under_review', 'approved')`,
        [m.from_facility_id]
      );
      const waiting = await client.query(
        `SELECT count(*)::int AS n FROM action_updates u JOIN action_plans a ON a.id = u.action_plan_id JOIN cqi_plans p ON p.id = a.plan_id
         WHERE p.facility_id = $1 AND u.validation_status = 'pending'`,
        [m.from_facility_id]
      );
      const otherFocal = candidates.some((c) => c.role_label === ROLE_LABELS.facility_focal);
      if (plans.rows[0].n) items.push({ key: 'plans', count: plans.rows[0].n, other_focal: otherFocal });
      if (waiting.rows[0].n) items.push({ key: 'validations', count: waiting.rows[0].n });
      if (!otherFocal) items.push({ key: 'no_focal' });
    }
  }
  if (m.from_role_code === 'lga_supervisor' && m.from_lga_id) {
    const reviews = await client.query(
      `SELECT count(*)::int AS n FROM plan_approval_instances i JOIN cqi_plan_versions v ON v.id = i.plan_version_id
       JOIN cqi_plans p ON p.id = v.plan_id JOIN facilities f ON f.id = p.facility_id
       WHERE i.status = 'pending' AND f.lga_id = $1
         AND EXISTS (SELECT 1 FROM jsonb_array_elements(i.workflow_snapshot -> 'steps') st
                     WHERE (st ->> 'step_order')::int = i.current_step AND st ->> 'role_code' = 'lga_supervisor')`,
      [m.from_lga_id]
    );
    if (reviews.rows[0].n) items.push({ key: 'reviews', count: reviews.rows[0].n });
  }
  return { items, candidates };
}

/** Applies an approved move: closes the old role, starts the new one, does the handover. */
export async function applyMove(client, m, actorId) {
  const to = placeLabel(m, 'to');
  const from = placeLabel(m, 'from');
  if (m.from_assignment_id) {
    const old = await client.query('SELECT id FROM user_role_assignments WHERE id = $1 AND user_id = $2', [m.from_assignment_id, m.user_id]);
    if (old.rowCount) {
      await endRoleHistory(client, m.from_assignment_id, { reason: `Redeployed to ${to}`, actorId });
      await client.query('DELETE FROM user_role_assignments WHERE id = $1', [m.from_assignment_id]);
    }
  }
  const role = await client.query('SELECT id FROM roles WHERE code = $1', [m.to_role_code]);
  const geo = {
    state_id: m.to_scope_type === 'state' ? m.to_state_id : null,
    lga_id: m.to_scope_type === 'lga' ? m.to_lga_id : null,
    facility_id: m.to_scope_type === 'facility' ? m.to_facility_id : null
  };
  const existing = await client.query(
    `SELECT id FROM user_role_assignments WHERE user_id = $1 AND role_id = $2 AND scope_type = $3
       AND state_id IS NOT DISTINCT FROM $4::uuid AND lga_id IS NOT DISTINCT FROM $5::uuid AND facility_id IS NOT DISTINCT FROM $6::uuid`,
    [m.user_id, role.rows[0].id, m.to_scope_type, geo.state_id, geo.lga_id, geo.facility_id]
  );
  if (!existing.rowCount) {
    const inserted = await client.query(
      `INSERT INTO user_role_assignments (user_id, role_id, scope_type, state_id, lga_id, facility_id)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [m.user_id, role.rows[0].id, m.to_scope_type, geo.state_id, geo.lga_id, geo.facility_id]
    );
    await startRoleHistory(client, inserted.rows[0], m.to_role_code, { reason: `Redeployed from ${from}`, actorId });
  }

  const choice = m.handover?.activities;
  if (m.from_facility_id && choice) {
    let target = null;
    if (choice !== 'unassign') {
      const ok = await client.query(
        `SELECT 1 FROM user_role_assignments a JOIN roles r ON r.id = a.role_id JOIN users u ON u.id = a.user_id
         WHERE a.user_id = $1 AND a.facility_id = $2 AND u.account_status = 'approved' AND r.code IN ('facility_focal', 'facility_team_member')`,
        [choice, m.from_facility_id]
      );
      target = ok.rowCount ? choice : null;
    }
    await client.query(
      `UPDATE action_plans a SET assigned_to = $3 FROM cqi_plans p
       WHERE p.id = a.plan_id AND a.assigned_to = $1 AND p.facility_id = $2 AND a.status NOT IN ('completed', 'cancelled')`,
      [m.user_id, m.from_facility_id, target]
    );
  }

  await client.query(`UPDATE redeployment_requests SET status = 'applied', applied_at = now() WHERE id = $1`, [m.id]);
  await notify(client, m.user_id, 'redeployment_applied', 'Your move has taken effect',
    `You are now ${ROLE_LABELS[m.to_role_code]} at ${to}.`, '/');
  await audit(client, actorId, 'redeployment_applied', 'redeployment_request', m.id, { userId: m.user_id, from, to, role: m.to_role_code });
}

/** Applies approved moves whose effective date has come. Safe to run often. */
export async function applyDueMoves() {
  const due = await pool.query(
    `SELECT id, decided_by FROM redeployment_requests WHERE status = 'approved' AND effective_date <= current_date ORDER BY effective_date`
  );
  let applied = 0;
  for (const row of due.rows) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const m = await loadMove(client, row.id, true);
      if (m && m.status === 'approved') {
        await applyMove(client, m, row.decided_by);
        applied += 1;
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      console.error('Could not apply redeployment', row.id, err.message);
    } finally {
      client.release();
    }
  }
  return applied;
}
