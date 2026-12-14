import { coversSql } from '../shared/permissions.js';
// Results against SMART objectives (requirements section 13). Pure rules, so
// the unit tests can load them without a database.

export const KINDS = ['baseline', 'monthly', 'endline'];
export const KIND_LABELS = { baseline: 'Baseline', monthly: 'Monthly result', endline: 'Endline' };

/** Objectives measured as a percentage need a count (for example 28 of 47). */
export function isPercentUnit(unit) {
  return /percent|%/i.test(String(unit || ''));
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/** '2026-10' → ['2026-10-01', '2026-10-31']. */
export function monthRange(month) {
  if (!MONTH.test(String(month || ''))) return null;
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return [`${month}-01`, `${month}-${String(last).padStart(2, '0')}`];
}

/** Today as YYYY-MM-DD in the server's local calendar. */
export function localToday(now = new Date()) {
  return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
}

/** The value to store: a percentage from the count, or the value entered. */
export function resultValue(input, unit) {
  if (isPercentUnit(unit)) {
    if (input.numerator == null || input.denominator == null || !(input.denominator > 0)) return null;
    return Math.round((input.numerator / input.denominator) * 10000) / 100;
  }
  return input.value == null ? null : input.value;
}

/**
 * What is missing or wrong in a result before it can be saved, in plain words.
 * input: { kind, period_start, period_end, numerator, denominator, value, source_note }
 */
export function resultProblems(input, objective, today = localToday()) {
  const problems = [];
  const percent = isPercentUnit(objective?.unit);
  const hasNum = input.numerator != null;
  const hasDen = input.denominator != null;

  if (!input.period_start || !input.period_end || !DAY.test(input.period_start) || !DAY.test(input.period_end)) {
    problems.push(input.kind === 'monthly' ? 'Choose the month.' : 'Enter the start and end of the period the numbers cover.');
  } else {
    if (input.period_end < input.period_start) problems.push('The end of the period is before its start.');
    if (input.period_start > today) problems.push('The period has not started yet. Record results for a period that has begun.');
    else if (input.kind === 'baseline' && input.period_end > today) {
      problems.push('A baseline describes what already happened, so its period must end on or before today.');
    }
  }

  if (percent) {
    if (!hasNum || !hasDen) problems.push('Enter the count, for example 28 of 47.');
  } else if (input.value == null) {
    problems.push(`Enter the value${objective?.unit ? ` (${objective.unit})` : ''}.`);
  }
  if (hasNum !== hasDen) problems.push('Enter both numbers of the count, or neither.');
  if (hasDen && !(input.denominator > 0)) problems.push('The second number of the count must be more than 0.');
  if (hasNum && input.numerator < 0) problems.push('The count cannot be negative.');
  if (hasNum && hasDen && input.numerator > input.denominator) problems.push('The first number cannot be bigger than the second.');

  if ((input.source_note || '').trim().length < 3) {
    problems.push('Say where the numbers came from, for example "VL register, October 2026".');
  }
  return problems;
}

/** Which kinds of result the Focal Person may record on a plan in this state. */
export function recordableKinds(plan) {
  if (!plan || plan.is_example || ['completed', 'closed'].includes(plan.implementation_status)) return [];
  if (['draft', 'revision_required'].includes(plan.approval_status)) return ['baseline'];
  if (plan.approval_status === 'approved') return [...KINDS];
  return [];
}

/** Previous calendar month as 'YYYY-MM', the month facilities should have reported. */
export function lastFullMonth(now = new Date()) {
  const d = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/**
 * How far a result has moved from the baseline towards the target, as a
 * percentage (0 = still at baseline, 100 = target reached). Works for targets
 * that go up or down. Null when it cannot be worked out.
 */
export function towardsTarget(baseline, latest, target) {
  const b = Number(baseline);
  const l = Number(latest);
  const t = Number(target);
  if (![b, l, t].every(Number.isFinite) || t === b) return null;
  return Math.round(((l - b) / (t - b)) * 100);
}

// SQL: the role (alias) verifies results: the M&E Officer always, and any
// role given "Verifies results" on System setup › Roles (migration 033).
// Held at facility level it never does, so a facility does not check itself.
export const verifierSql = (role, assignment) =>
  `(${role}.code = 'me_officer' OR ${role}.can_verify_results) AND ${assignment}.scope_type <> 'facility'`;

// SQL: the user ($1) verifies results and their org unit covers the facility
// (alias f): the unit is the facility or sits above it.
export const ME_COVERS_SQL = `
  EXISTS (
    SELECT 1 FROM user_role_assignments ma JOIN roles mr ON mr.id = ma.role_id
    JOIN org_units mfu ON mfu.id = f.org_unit_id
    WHERE ma.user_id = $1 AND ${verifierSql('mr', 'ma')}
      AND ${coversSql('mfu', 'ma.org_unit_id')}
  )`;

// SQL: the M&E Officers to tell about a result at facility $1. The closest
// level answers: of the active officers whose unit covers the facility, only
// those whose unit is lowest in the tree (LGA before state, state before
// national), so national officers are not told about every number.
export const ME_TO_TELL_SQL = `
  WITH m AS (
    SELECT a.user_id, cardinality(ou.ancestor_ids) AS depth
    FROM facilities f
    JOIN org_units fu ON fu.id = f.org_unit_id
    JOIN user_role_assignments a ON ${coversSql('fu', 'a.org_unit_id')}
    JOIN roles r ON r.id = a.role_id AND ${verifierSql('r', 'a')}
    JOIN org_units ou ON ou.id = a.org_unit_id
    JOIN users u ON u.id = a.user_id AND u.is_active = true
    WHERE f.id = $1
  )
  SELECT DISTINCT user_id FROM m WHERE depth = (SELECT max(depth) FROM m)`;

// Before org units (kept for npm run check:org-units).
// SQL: the user ($1) is an M&E Officer whose area covers the facility (alias f).
export const ME_COVERS_LEGACY_SQL = `
  EXISTS (
    SELECT 1 FROM user_role_assignments ma JOIN roles mr ON mr.id = ma.role_id
    JOIN lgas ml ON ml.id = f.lga_id
    WHERE ma.user_id = $1 AND mr.code = 'me_officer' AND (
      ma.scope_type = 'national'
      OR (ma.scope_type = 'state' AND ma.state_id = ml.state_id)
      OR (ma.scope_type = 'lga' AND ma.lga_id = f.lga_id)
    )
  )`;

// Before org units (kept for npm run check:org-units).
export const ME_TO_TELL_LEGACY_SQL = `
  WITH f AS (SELECT f.lga_id, l.state_id FROM facilities f JOIN lgas l ON l.id = f.lga_id WHERE f.id = $1),
  m AS (
    SELECT a.user_id, CASE a.scope_type WHEN 'lga' THEN 1 WHEN 'state' THEN 2 ELSE 3 END AS level
      FROM user_role_assignments a JOIN roles r ON r.id = a.role_id
      JOIN users u ON u.id = a.user_id AND u.is_active = true, f
     WHERE r.code = 'me_officer' AND (a.scope_type = 'national'
       OR (a.scope_type = 'state' AND a.state_id = f.state_id) OR (a.scope_type = 'lga' AND a.lga_id = f.lga_id)))
  SELECT DISTINCT user_id FROM m WHERE level = (SELECT min(level) FROM m)`;

// SQL: the user ($1) may see verification lists for the facility (alias f):
// M&E Officers in their area, and the Super Administrator.
export const VERIFY_LIST_SQL = `(
  ${ME_COVERS_SQL}
  OR EXISTS (
    SELECT 1 FROM user_role_assignments sa JOIN roles sr ON sr.id = sa.role_id
    WHERE sa.user_id = $1 AND sr.code = 'super_admin' AND sa.scope_type = 'national'
  )
)`;

// Run chart signal (board 16), the same rule as the page's run chart
// (frontend lib/runChart.js): the median of the verified numbers in time
// order (baseline, months, endline), and a shift when 6 or more verified
// points in a row sit on one side of it. Needs 3 verified numbers.
export const SHIFT_RUN = 6;
export function runSignal(values) {
  const v = values.filter((x) => Number.isFinite(x));
  if (v.length < 3) return { median: null, shift: null, text: v.length ? 'Too few verified numbers' : '' };
  const sorted = [...v].sort((a, b) => a - b);
  const mid = sorted.length % 2 ? sorted[(sorted.length - 1) / 2] : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2;
  let best = null;
  let run = null;
  for (const x of v) {
    if (x === mid) continue;
    const side = x > mid ? 'above' : 'below';
    run = run && run.side === side ? { side, count: run.count + 1 } : { side, count: 1 };
    if (!best || run.count >= best.count) best = { ...run }; // an equal later run wins: it is the latest news
  }
  const shift = best && best.count >= SHIFT_RUN ? best : null;
  return { median: mid, shift, text: shift ? `Shift: ${shift.count} points ${shift.side} the median` : 'No shift yet' };
}
