import { roleLevels } from '../shared/permissions.js';

// Approval chains (design Part 3, built 9 December 2026). A chain is an
// ordered list of 1 to 5 steps; each step is one role at one org unit level.
// The reviewers of a step for a plan are the active people with that role
// whose org unit is at that level and covers the plan's facility. When nobody
// holds the step, the Super Administrator can decide instead.

export const MAX_STEPS = 5;

// Plans submitted before chains had levels: where each reviewer sat.
const OLD_LEVELS = { lga_supervisor: 'lga', state_coordinator: 'state', gon_administrator: 'state' };
// SQL: the level of a snapshot step (jsonb alias), with the same fallback.
export const STEP_LEVEL_SQL = (alias) =>
  `coalesce(${alias} ->> 'level_code', CASE ${alias} ->> 'role_code' WHEN 'lga_supervisor' THEN 'lga' ELSE 'state' END)`;
export const stepLevel = (step) => step?.level_code || OLD_LEVELS[step?.role_code] || 'state';

// Roles that can never be a step: facility roles review nothing, and the
// Super Administrator is the fallback for every step, not a step.
export const NOT_REVIEWERS = new Set(['facility_focal', 'facility_team_member', 'super_admin']);

/**
 * The words used for a step: its own name, else the role's name.
 * @param {{ name?: string, role_name?: string, role_code?: string }} step
 */
export const stepName = (step) => step?.name || step?.role_name || step?.role_code || 'review';

/**
 * Problems with a chain the Super Administrator wants to save, in plain words.
 * steps: [{ role_code, level_code, name, due_days }]. levelsFor(roleCode)
 * gives the levels a role is given at (defaults to the built-in rules).
 */
export function chainProblems(steps, levelsFor = roleLevels) {
  const problems = [];
  if (!Array.isArray(steps) || steps.length < 1) return ['A chain needs at least one step.'];
  if (steps.length > MAX_STEPS) problems.push(`A chain has at most ${MAX_STEPS} steps.`);
  const seen = new Set();
  steps.forEach((s, i) => {
    const n = `Step ${i + 1}`;
    if (!s.role_code) { problems.push(`${n}: choose a role.`); return; }
    if (NOT_REVIEWERS.has(s.role_code)) problems.push(`${n}: this role cannot review plans.`);
    if (seen.has(s.role_code)) problems.push(`${n}: a role can be in a chain only once.`);
    seen.add(s.role_code);
    if (!levelsFor(s.role_code).includes(s.level_code)) problems.push(`${n}: this role is not given at that level.`);
    if (!s.name || String(s.name).trim().length < 3) problems.push(`${n}: give the step a name of at least 3 characters.`);
    if (!Number.isInteger(s.due_days) || s.due_days < 1 || s.due_days > 30) problems.push(`${n}: days to decide must be between 1 and 30.`);
  });
  return problems;
}

// SQL: active people with role $1 at level $2 whose unit covers facility $3.
export const STEP_REVIEWERS_SQL = `
  SELECT DISTINCT a.user_id
  FROM user_role_assignments a
  JOIN roles r ON r.id = a.role_id
  JOIN users u ON u.id = a.user_id AND u.is_active AND u.account_status = 'approved'
  JOIN org_units au ON au.id = a.org_unit_id
  JOIN org_unit_levels lv ON lv.id = au.level_id
  JOIN facilities f ON f.id = $3
  JOIN org_units fu ON fu.id = f.org_unit_id
  WHERE r.code = $1 AND lv.code = $2 AND (fu.id = au.id OR fu.ancestor_ids @> ARRAY[au.id])`;

const SUPER_ADMINS_SQL = `
  SELECT DISTINCT a.user_id FROM user_role_assignments a JOIN roles r ON r.id = a.role_id
  JOIN users u ON u.id = a.user_id AND u.is_active AND u.account_status = 'approved'
  WHERE r.code = 'super_admin' AND a.scope_type = 'national'`;

/**
 * Who decides this step for this plan. fallback is true when nobody holds the
 * step and the Super Administrators stand in.
 */
export async function stepReviewers(client, step, plan) {
  const people = (await client.query(STEP_REVIEWERS_SQL, [step.role_code, stepLevel(step), plan.facility_id])).rows.map((r) => r.user_id);
  if (people.length) return { people, fallback: false };
  const admins = (await client.query(SUPER_ADMINS_SQL)).rows.map((r) => r.user_id);
  return { people: admins, fallback: true };
}

export async function canDecideStep(client, userId, step, plan) {
  if (!step) return false;
  const { people } = await stepReviewers(client, step, plan);
  return people.some((id) => String(id) === String(userId));
}

/**
 * The chain's steps for one facility (agreed 11 December 2026). A step at
 * facility level (for example a Facility CQI Supervisor) is used only where
 * someone at that facility holds the role; elsewhere it is skipped and the
 * plan goes straight to the next step. The steps kept are numbered again from
 * 1, so the plan's own copy of its chain is the chain it really follows.
 * @returns {Promise<{ steps: object[], skipped: object[] }>}
 */
export async function stepsForFacility(client, steps, facilityId) {
  const kept = [];
  const skipped = [];
  for (const s of steps || []) {
    if (stepLevel(s) === 'facility') {
      const holders = (await client.query(STEP_REVIEWERS_SQL, [s.role_code, 'facility', facilityId])).rows;
      if (!holders.length) { skipped.push({ ...s }); continue; }
    }
    kept.push({ ...s, step_order: kept.length + 1 });
  }
  return { steps: kept, skipped };
}

// The chain a plan in this state would use now: the state's own chain. There
// is no default chain (migration 030), so a state without one gets null.
export async function chainFor(client, stateId, programId = null) {
  const w = (await client.query(
    `SELECT w.id, w.name, w.state_id FROM approval_workflows w
     WHERE w.is_active = true AND w.state_id = $1
       AND (w.program_id = $2 OR w.program_id IS NULL)
     ORDER BY (w.program_id IS NOT NULL) DESC, w.created_at DESC LIMIT 1`,
    [stateId, programId]
  )).rows[0];
  if (!w) return null;
  const steps = (await client.query(
    `SELECT s.step_order, r.code AS role_code, r.name AS role_name, s.due_days, s.name,
            lv.code AS level_code, lv.name AS level_name
     FROM approval_workflow_steps s JOIN roles r ON r.id = s.reviewer_role_id
     JOIN org_unit_levels lv ON lv.id = s.level_id
     WHERE s.workflow_id = $1 ORDER BY s.step_order`,
    [w.id]
  )).rows;
  return { ...w, steps };
}
