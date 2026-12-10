import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../../config/db.js';
import { requireAuth } from '../../middleware/auth.js';
import { COORDINATOR_ASSIGNABLE_ROLES, ROLE_SCOPES, canAssignRole } from '../shared/permissions.js';
import {
  ROLE_LABELS, adminScope, managesState, assignerOf, resolveGeography, ASSIGNMENT_STATE_SQL, ASSIGNMENT_JOINS_SQL,
  notify, audit
} from '../shared/admin.js';
import {
  OPEN_STATUSES, loadMove, placeLabel, isCrossState, nextStateId, stageOf, handoverSummary, applyMove
} from './service.js';

// Redeployment (move) requests. Mounted at /api/redeployments.
const router = Router();
router.use(requireAuth);
const uuid = z.string().uuid();
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date such as 2026-12-01');
// Local calendar day, not UTC: just after midnight WAT the UTC date is still yesterday.
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

// Moves are for the roles a State CQI Coordinator manages.
const MOVABLE_ROLES = [...COORDINATOR_ASSIGNABLE_ROLES];

const createBody = z.object({
  userId: uuid.optional(),
  fromAssignmentId: uuid.optional(),
  toRoleCode: z.enum(MOVABLE_ROLES),
  toStateId: uuid,
  toLgaId: uuid.nullish(),
  toFacilityId: uuid.nullish(),
  effectiveDate: isoDate,
  reason: z.string().trim().min(10, 'Give the reason for the move (at least 10 characters)').max(2000)
}).strict();

/** Scope type for a role at a chosen place: facility roles need a facility, LGA roles an LGA. */
export function destinationScope(roleCode, { toLgaId, toFacilityId }) {
  const allowed = ROLE_SCOPES[roleCode] || [];
  if (allowed.includes('facility')) return toFacilityId ? 'facility' : null;
  if (allowed.includes('lga') && allowed.length === 1) return toLgaId ? 'lga' : null;
  if (roleCode === 'me_officer') return toLgaId ? 'lga' : 'state';
  return allowed.includes('state') ? 'state' : null;
}

async function currentAssignments(client, userId) {
  const r = await client.query(
    `SELECT a.id, a.user_id, r.code AS role_code, a.scope_type, a.state_id, a.lga_id, a.facility_id,
       ${ASSIGNMENT_STATE_SQL} AS resolved_state_id, COALESCE(a.lga_id, af.lga_id) AS resolved_lga_id
     FROM user_role_assignments a JOIN roles r ON r.id = a.role_id ${ASSIGNMENT_JOINS_SQL}
     WHERE a.user_id = $1 ORDER BY a.created_at`,
    [userId]
  );
  return r.rows;
}

function present(m, scope, viewerId) {
  const stage = stageOf(m);
  const turnState = nextStateId(m);
  const mine = m.user_id === viewerId || m.requested_by === viewerId;
  return {
    id: m.id,
    user: { id: m.user_id, name: m.full_name, email: m.email },
    from: { role_code: m.from_role_code, role_label: ROLE_LABELS[m.from_role_code], place: placeLabel(m, 'from'), state_name: m.from_state_name, state_id: m.from_state_id },
    to: { role_code: m.to_role_code, role_label: ROLE_LABELS[m.to_role_code], scope_type: m.to_scope_type, place: placeLabel(m, 'to'), state_name: m.to_state_name, state_id: m.to_state_id },
    cross_state: isCrossState(m),
    effective_date: String(m.effective_date instanceof Date ? m.effective_date.toISOString() : m.effective_date).slice(0, 10),
    reason: m.reason,
    status: m.status,
    stage: stage.text,
    step: stage.step,
    requested_by: m.requested_by_name,
    created_at: m.created_at,
    released_by: m.released_by_name,
    released_at: m.released_at,
    decided_by: m.decided_by_name,
    decided_at: m.decided_at,
    decision_note: m.decision_note,
    can_act: Boolean(turnState && managesState(scope, turnState)),
    can_withdraw: mine && ['pending', 'released'].includes(m.status)
  };
}

router.post('/', async (req, res, next) => {
  const p = createBody.safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: p.error.issues[0]?.message || 'Check the move details', details: p.error.flatten() });
  const d = p.data;
  if (d.effectiveDate < today()) return res.status(400).json({ error: 'The move cannot take effect in the past.' });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const subjectId = d.userId || req.user.id;
    const scope = await adminScope(client, req.user.id);
    const assignments = await currentAssignments(client, subjectId);
    const from = d.fromAssignmentId
      ? assignments.find((a) => a.id === d.fromAssignmentId)
      : assignments.find((a) => a.scope_type !== 'national' && MOVABLE_ROLES.includes(a.role_code));
    if (!from || !MOVABLE_ROLES.includes(from.role_code) || from.scope_type === 'national') {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Only LGA, facility and M&E roles in a state can be moved this way.' });
    }
    if (subjectId !== req.user.id && !managesState(scope, from.resolved_state_id)) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'You can start a move only for staff in your own state.' });
    }
    const subject = await client.query('SELECT account_status FROM users WHERE id = $1', [subjectId]);
    if (subject.rows[0]?.account_status !== 'approved') {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Only active accounts can be moved.' });
    }
    const scopeType = destinationScope(d.toRoleCode, d);
    if (!scopeType) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: `Choose a ${ROLE_SCOPES[d.toRoleCode].includes('facility') ? 'facility' : 'LGA'} for ${ROLE_LABELS[d.toRoleCode]}.` });
    }
    const geo = await resolveGeography(client, {
      scopeType,
      stateId: scopeType === 'state' ? d.toStateId : null,
      lgaId: scopeType === 'lga' ? d.toLgaId : null,
      facilityId: scopeType === 'facility' ? d.toFacilityId : null
    });
    if (!geo || geo.stateId !== d.toStateId) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'The new LGA or facility is not in the chosen state.' });
    }
    const samePlace = from.role_code === d.toRoleCode && from.scope_type === scopeType
      && (from.state_id || null) === (scopeType === 'state' ? d.toStateId : null)
      && (from.lga_id || null) === (scopeType === 'lga' ? d.toLgaId : null)
      && (from.facility_id || null) === (scopeType === 'facility' ? d.toFacilityId : null);
    if (samePlace) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'That is the same role and place as now.' });
    }
    const open = await client.query(`SELECT 1 FROM redeployment_requests WHERE user_id = $1 AND status = ANY($2::text[])`, [subjectId, OPEN_STATUSES]);
    if (open.rowCount) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'There is already an open move request for this person. Withdraw it first.' });
    }
    const inserted = await client.query(
      `INSERT INTO redeployment_requests
         (user_id, from_assignment_id, from_role_code, from_scope_type, from_state_id, from_lga_id, from_facility_id,
          to_role_code, to_scope_type, to_state_id, to_lga_id, to_facility_id, effective_date, reason, requested_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15) RETURNING id`,
      [subjectId, from.id, from.role_code, from.scope_type, from.resolved_state_id, from.resolved_lga_id, from.facility_id,
        d.toRoleCode, scopeType, d.toStateId, geo.lgaId, scopeType === 'facility' ? d.toFacilityId : null,
        d.effectiveDate, d.reason, req.user.id]
    );
    const m = await loadMove(client, inserted.rows[0].id);
    const coordinators = await client.query(
      `SELECT DISTINCT a.user_id FROM user_role_assignments a JOIN roles r ON r.id = a.role_id
       WHERE r.code = 'state_coordinator' AND a.scope_type = 'state' AND a.state_id = $1`, [m.from_state_id]);
    for (const c of coordinators.rows) {
      await notify(client, c.user_id, 'redeployment_requested', 'Move request',
        `${m.full_name} asks to move to ${placeLabel(m, 'to')} from ${String(d.effectiveDate)}.`, '/users?tab=moves');
    }
    await audit(client, req.user.id, 'redeployment_requested', 'redeployment_request', m.id, { userId: subjectId, to: placeLabel(m, 'to') });
    await client.query('COMMIT');
    res.status(201).json({ message: 'Move request sent.', request: present(m, scope, req.user.id) });
  } catch (err) {
    await client.query('ROLLBACK');
    if (err.code === '23505') return res.status(409).json({ error: 'There is already an open move request for this person.' });
    next(err);
  } finally {
    client.release();
  }
});

router.get('/', async (req, res, next) => {
  try {
    const scope = await adminScope(pool, req.user.id);
    const which = req.query.status === 'all' ? null : OPEN_STATUSES;
    const ids = await pool.query(
      `SELECT id FROM redeployment_requests m
       WHERE ($1::text[] IS NULL OR m.status = ANY($1::text[]))
         AND ($2::boolean OR m.from_state_id = ANY($3::uuid[]) OR m.to_state_id = ANY($3::uuid[]) OR m.user_id = $4 OR m.requested_by = $4)
       ORDER BY m.created_at DESC LIMIT 200`,
      [which, scope.national, [...scope.states], req.user.id]
    );
    const list = [];
    for (const row of ids.rows) list.push(present(await loadMove(pool, row.id), scope, req.user.id));
    res.json({ requests: list });
  } catch (err) {
    next(err);
  }
});

async function visible(scope, viewerId, m) {
  return scope.national || managesState(scope, m.from_state_id) || managesState(scope, m.to_state_id)
    || m.user_id === viewerId || m.requested_by === viewerId;
}

router.get('/:id', async (req, res, next) => {
  try {
    if (!uuid.safeParse(req.params.id).success) return res.status(400).json({ error: 'Invalid request ID' });
    const m = await loadMove(pool, req.params.id);
    const scope = await adminScope(pool, req.user.id);
    if (!m || !await visible(scope, req.user.id, m)) return res.status(404).json({ error: 'Move request not found' });
    const out = present(m, scope, req.user.id);
    // The handover is decided by the state the person is leaving.
    const originStep = (m.status === 'pending') && managesState(scope, m.from_state_id);
    out.handover = originStep ? await handoverSummary(pool, m) : null;
    out.handover_decision = m.handover;
    out.role_options = out.can_act
      ? Object.keys(ROLE_LABELS).filter((code) => (ROLE_SCOPES[code] || []).includes(m.to_scope_type)
        && canAssignRole(assignerOf(scope), code, m.to_scope_type)
        && (m.to_scope_type !== 'state' || code === 'me_officer' || scope.national))
        .map((code) => ({ code, label: ROLE_LABELS[code] }))
      : [];
    res.json({ request: out });
  } catch (err) {
    next(err);
  }
});

const decisionBody = z.object({
  roleCode: z.string().max(60).refine((code) => code in ROLE_LABELS, 'Unknown role').optional(),
  handover: z.object({ activities: z.union([z.literal('unassign'), uuid]).optional() }).optional(),
  note: z.string().trim().max(2000).optional()
}).strict();

async function decide(req, res, next, action) {
  if (!uuid.safeParse(req.params.id).success) return res.status(400).json({ error: 'Invalid request ID' });
  const p = decisionBody.safeParse(req.body || {});
  if (!p.success) return res.status(400).json({ error: 'Check the decision details', details: p.error.flatten() });
  const d = p.data;
  if (['return', 'reject'].includes(action) && (!d.note || d.note.length < 5)) {
    return res.status(400).json({ error: action === 'return' ? 'Say what needs clarifying (at least 5 characters).' : 'Give the reason for rejecting (at least 5 characters).' });
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const m = await loadMove(client, req.params.id, true);
    const scope = await adminScope(client, req.user.id);
    if (!m || !await visible(scope, req.user.id, m)) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Move request not found' });
    }

    if (action === 'withdraw') {
      if (!(m.user_id === req.user.id || m.requested_by === req.user.id) || !['pending', 'released'].includes(m.status)) {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: 'Only an open request can be withdrawn, by the person who made it.' });
      }
      await client.query(`UPDATE redeployment_requests SET status = 'withdrawn', decided_at = now(), decided_by = $2 WHERE id = $1`, [m.id, req.user.id]);
      await audit(client, req.user.id, 'redeployment_withdrawn', 'redeployment_request', m.id);
      await client.query('COMMIT');
      return res.json({ message: 'Move request withdrawn.' });
    }

    const turnState = nextStateId(m);
    if (!turnState || !managesState(scope, turnState)) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: turnState ? `This step belongs to the ${turnState === m.from_state_id ? m.from_state_name : m.to_state_name} State CQI Coordinator.` : 'This request is closed.' });
    }
    const stage = stageOf(m);
    if ((action === 'release' && stage.step !== 'release') || (action === 'approve' && !['approve', 'accept'].includes(stage.step))) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: stage.step === 'release' ? 'Release this move first; the new state then accepts it.' : 'This step is not a release.' });
    }

    if (action === 'return' || action === 'reject') {
      const status = action === 'return' ? 'returned' : 'rejected';
      await client.query(`UPDATE redeployment_requests SET status = $2, decided_by = $3, decided_at = now(), decision_note = $4 WHERE id = $1`, [m.id, status, req.user.id, d.note]);
      await notify(client, m.user_id, `redeployment_${status}`, action === 'return' ? 'Move request returned' : 'Move request not approved',
        `${action === 'return' ? 'Please clarify' : 'Reason'}: ${d.note}`, '/users');
      await audit(client, req.user.id, `redeployment_${status}`, 'redeployment_request', m.id, { note: d.note });
      await client.query('COMMIT');
      return res.json({ message: action === 'return' ? 'Returned to the staff member for clarification.' : 'Move request rejected.' });
    }

    // Handover is decided at the origin step (release, or approve within one state).
    let handover = m.handover || {};
    if (stage.step === 'release' || stage.step === 'approve') {
      const summary = await handoverSummary(client, m);
      const hasActivities = summary.items.some((i) => i.key === 'activities');
      const choice = d.handover?.activities;
      if (hasActivities && !choice) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'Decide who takes over the activities before you continue.' });
      }
      if (choice && choice !== 'unassign' && !summary.candidates.some((c) => c.id === choice)) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'Choose someone assigned to the same facility.' });
      }
      handover = { ...handover, activities: choice || null };
    }

    if (action === 'release') {
      await client.query(
        `UPDATE redeployment_requests SET status = 'released', released_by = $2, released_at = now(), handover = $3::jsonb WHERE id = $1`,
        [m.id, req.user.id, JSON.stringify(handover)]);
      const coordinators = await client.query(
        `SELECT DISTINCT a.user_id FROM user_role_assignments a JOIN roles r ON r.id = a.role_id
         WHERE r.code = 'state_coordinator' AND a.scope_type = 'state' AND a.state_id = $1`, [m.to_state_id]);
      for (const c of coordinators.rows) {
        await notify(client, c.user_id, 'redeployment_released', 'Staff member arriving',
          `${m.full_name} has been released by ${m.from_state_name} to ${placeLabel(m, 'to')}. Please review and accept.`, '/users?tab=moves');
      }
      await notify(client, m.user_id, 'redeployment_released', 'Move released',
        `${m.from_state_name} has released you. ${m.to_state_name} now reviews your move.`, '/users');
      await audit(client, req.user.id, 'redeployment_released', 'redeployment_request', m.id, { handover });
      await client.query('COMMIT');
      return res.json({ message: `Released. The ${m.to_state_name} State CQI Coordinator is told and decides next.` });
    }

    // approve (within a state) or accept (second step between states)
    const roleCode = d.roleCode || m.to_role_code;
    if (!ROLE_SCOPES[roleCode]?.includes(m.to_scope_type) || !canAssignRole(assignerOf(scope), roleCode, m.to_scope_type)) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: `You cannot assign ${ROLE_LABELS[roleCode] || roleCode} at this place.` });
    }
    await client.query(
      `UPDATE redeployment_requests SET status = 'approved', to_role_code = $2, decided_by = $3, decided_at = now(), decision_note = $4, handover = $5::jsonb WHERE id = $1`,
      [m.id, roleCode, req.user.id, d.note || null, JSON.stringify(handover)]);
    const approved = await loadMove(client, m.id, true);
    const due = String(approved.effective_date instanceof Date ? approved.effective_date.toISOString() : approved.effective_date).slice(0, 10) <= today();
    if (due) {
      await applyMove(client, approved, req.user.id);
    } else {
      await notify(client, m.user_id, 'redeployment_approved', 'Move approved',
        `Your move to ${placeLabel(approved, 'to')} as ${ROLE_LABELS[roleCode]} takes effect on ${String(approved.effective_date).slice(0, 10)}.`, '/users');
    }
    await audit(client, req.user.id, 'redeployment_approved', 'redeployment_request', m.id, { roleCode, applied_now: due });
    await client.query('COMMIT');
    res.json({ message: due ? 'Approved. The move has taken effect.' : 'Approved. The move takes effect on its date.', applied: due });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
}

router.post('/:id/release', (req, res, next) => decide(req, res, next, 'release'));
router.post('/:id/approve', (req, res, next) => decide(req, res, next, 'approve'));
router.post('/:id/return', (req, res, next) => decide(req, res, next, 'return'));
router.post('/:id/reject', (req, res, next) => decide(req, res, next, 'reject'));
router.post('/:id/withdraw', (req, res, next) => decide(req, res, next, 'withdraw'));

export default router;
