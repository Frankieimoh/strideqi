// Checks the org unit tree (migration 026) against the old state, LGA and
// facility columns, and checks that the org unit rules give every user
// exactly the same answers as the rules used before org units. Reads only;
// changes nothing.
//
// Run from the backend folder after `npm run migrate`:
//   npm run check:org-units
//
// It prints each check with OK or the problems found, and ends with exit
// code 1 if anything differs.

import { pool } from '../config/db.js';
import {
  PLAN_VIEW_SQL, PLAN_VIEW_LEGACY_SQL,
  GON_SEEN_SQL, GON_SEEN_LEGACY_SQL,
  GON_STATE_SQL, GON_STATE_LEGACY_SQL
} from '../modules/shared/permissions.js';
import {
  ME_COVERS_SQL, ME_COVERS_LEGACY_SQL,
  ME_TO_TELL_SQL, ME_TO_TELL_LEGACY_SQL
} from '../modules/cqi/resultsRules.js';
import {
  VISIBLE_SQL, VISIBLE_LEGACY_SQL,
  RESPONDS_SQL, RESPONDS_LEGACY_SQL
} from '../modules/recommendations/rules.js';
import { TEAM_VIEW_SQL, TEAM_VIEW_LEGACY_SQL } from '../modules/reports/routes.js';
import { STEP_REVIEWERS_SQL } from '../modules/approvals/chains.js';
import { ROLE_SCOPES } from '../modules/shared/permissions.js';
import { ASSIGNMENT_STATE_SQL, ASSIGNMENT_STATE_LEGACY_SQL, ASSIGNMENT_JOINS_SQL } from '../modules/shared/admin.js';

const checks = [
  {
    name: 'Exactly one top unit (Nigeria)',
    sql: `SELECT count(*)::int AS n FROM org_units WHERE parent_id IS NULL HAVING count(*) <> 1`
  },
  {
    name: 'Each state sits under the top unit at State level',
    sql: `SELECT s.name FROM states s JOIN org_units u ON u.id = s.org_unit_id
          JOIN org_unit_levels lv ON lv.id = u.level_id
          WHERE lv.code <> 'state' OR u.parent_id IS DISTINCT FROM (SELECT id FROM org_units WHERE parent_id IS NULL)
             OR u.name <> s.name`
  },
  {
    name: 'Each LGA sits under its own state at LGA level',
    sql: `SELECT l.name FROM lgas l JOIN states s ON s.id = l.state_id
          JOIN org_units u ON u.id = l.org_unit_id JOIN org_unit_levels lv ON lv.id = u.level_id
          WHERE lv.code <> 'lga' OR u.parent_id <> s.org_unit_id OR u.name <> l.name`
  },
  {
    name: 'Each facility sits under its own LGA at Facility level, open or closed as before',
    sql: `SELECT f.name FROM facilities f JOIN lgas l ON l.id = f.lga_id
          JOIN org_units u ON u.id = f.org_unit_id JOIN org_unit_levels lv ON lv.id = u.level_id
          WHERE lv.code <> 'facility' OR u.parent_id <> l.org_unit_id OR u.name <> f.name
             OR u.is_open <> (f.closed_at IS NULL)`
  },
  {
    name: 'Every unit lists the right units above it',
    sql: `WITH RECURSIVE tree AS (
            SELECT id, '{}'::uuid[] AS expected FROM org_units WHERE parent_id IS NULL
            UNION ALL
            SELECT c.id, t.expected || t.id FROM org_units c JOIN tree t ON c.parent_id = t.id
          )
          SELECT u.name FROM org_units u LEFT JOIN tree t ON t.id = u.id
          WHERE t.id IS NULL OR u.ancestor_ids <> t.expected`
  },
  {
    name: 'Every role assignment points at the unit of its place',
    sql: `SELECT a.id FROM user_role_assignments a
          WHERE a.org_unit_id IS DISTINCT FROM org_unit_for_place(a.scope_type, a.state_id, a.lga_id, a.facility_id)`
  },
  {
    name: 'Every role history row points at the unit of its place',
    sql: `SELECT h.id FROM role_assignment_history h
          WHERE h.org_unit_id IS DISTINCT FROM org_unit_for_place(h.scope_type, h.state_id, h.lga_id, h.facility_id)`
  },
  {
    name: 'Every plan points at the unit of its facility',
    sql: `SELECT p.reference_no FROM cqi_plans p JOIN facilities f ON f.id = p.facility_id
          WHERE p.org_unit_id IS DISTINCT FROM f.org_unit_id`
  },
  {
    name: 'Every role assignment is at a level its role is given at',
    sql: `SELECT u.email, r.code, a.scope_type FROM user_role_assignments a JOIN roles r ON r.id = a.role_id JOIN users u ON u.id = a.user_id
          WHERE r.code IN (${Object.keys(ROLE_SCOPES).map(c => `'${c}'`).join(', ')})
            AND NOT (a.scope_type = ANY(CASE r.code ${Object.entries(ROLE_SCOPES).map(([c, l]) => `WHEN '${c}' THEN ARRAY[${l.map(x => `'${x}'`).join(', ')}]`).join(' ')} END))`
  },
  {
    name: 'Every role assignment belongs to the same state as before (user management, moves)',
    sql: `SELECT a.id, s1.name AS before, s2.name AS after FROM user_role_assignments a ${ASSIGNMENT_JOINS_SQL}
          LEFT JOIN states s1 ON s1.id = (${ASSIGNMENT_STATE_LEGACY_SQL})
          LEFT JOIN states s2 ON s2.id = (${ASSIGNMENT_STATE_SQL})
          WHERE (${ASSIGNMENT_STATE_LEGACY_SQL}) IS DISTINCT FROM (${ASSIGNMENT_STATE_SQL})`
  },
  {
    name: 'Every recommendation points at the unit of what it is about',
    sql: `SELECT r.id, r.title FROM recommendations r
          WHERE r.org_unit_id IS DISTINCT FROM org_unit_for_place(
            CASE r.target_type WHEN 'plan' THEN 'facility' ELSE r.target_type END, r.state_id, r.lga_id, r.facility_id)`
  }
];

let problems = 0;

function report(name, rows, describe) {
  if (rows.length === 0) {
    console.log(`OK    ${name}`);
    return;
  }
  problems += rows.length;
  console.log(`FAIL  ${name}: ${rows.length} problem(s)`);
  for (const row of rows.slice(0, 10)) console.log(`        ${describe(row)}`);
  if (rows.length > 10) console.log(`        … and ${rows.length - 10} more`);
}

try {
  for (const check of checks) {
    const { rows } = await pool.query(check.sql);
    report(check.name, rows, row => Object.values(row).join(', '));
  }

  // Roles the Super Administrator added (migration 029) are only given at their levels.
  const { rows: addedRoleProblems } = await pool.query(
    `SELECT u.email, r.name AS role, a.scope_type
     FROM user_role_assignments a JOIN roles r ON r.id = a.role_id JOIN users u ON u.id = a.user_id
     WHERE NOT r.is_builtin AND NOT (a.scope_type = ANY(r.levels))`
  );
  report('Every assignment of an added role is at one of its levels', addedRoleProblems, (row) => Object.values(row).join(', '));

  // Same answers for every user under the old rules and the org unit rules.
  // The old rules only know the built-in roles, so people who hold a role the
  // Super Administrator added are left out of these comparisons.
  const users = (await pool.query(
    `SELECT DISTINCT u.id, u.email FROM users u JOIN user_role_assignments a ON a.user_id = u.id
     WHERE NOT EXISTS (SELECT 1 FROM user_role_assignments xa JOIN roles xr ON xr.id = xa.role_id
                       WHERE xa.user_id = u.id AND NOT xr.is_builtin)
     ORDER BY u.email`
  )).rows;
  const skipped = (await pool.query(
    `SELECT count(DISTINCT a.user_id)::int AS n FROM user_role_assignments a JOIN roles r ON r.id = a.role_id WHERE NOT r.is_builtin`
  )).rows[0].n;
  if (skipped) console.log(`Note: ${skipped} user(s) holding an added role are not compared with the old rules.`);
  const comparisons = [
    {
      name: 'facilities whose plans each user can read',
      sql: `SELECT f.name AS place, (${PLAN_VIEW_LEGACY_SQL}) AS before, (${PLAN_VIEW_SQL}) AS after
            FROM facilities f JOIN lgas l ON l.id = f.lga_id`
    },
    {
      name: 'facilities each GON Administrator covers',
      sql: `SELECT f.name AS place, (${GON_STATE_LEGACY_SQL}) AS before, (${GON_STATE_SQL}) AS after
            FROM facilities f JOIN lgas l ON l.id = f.lga_id`
    },
    {
      name: 'facilities each M&E Officer can verify',
      sql: `SELECT f.name AS place, (${ME_COVERS_LEGACY_SQL}) AS before, (${ME_COVERS_SQL}) AS after
            FROM facilities f`
    },
    {
      name: 'plans each GON Administrator can read',
      sql: `SELECT p.reference_no AS place, (${GON_SEEN_LEGACY_SQL}) AS before, (${GON_SEEN_SQL}) AS after
            FROM cqi_plans p JOIN facilities f ON f.id = p.facility_id JOIN lgas l ON l.id = f.lga_id`
    },
    {
      name: 'recommendations each user can see',
      sql: `SELECT r.title AS place, (${VISIBLE_LEGACY_SQL}) AS before, (${VISIBLE_SQL}) AS after
            FROM recommendations r`
    },
    {
      name: 'team registry rows each user can download',
      sql: `WITH x AS (
              SELECT ra.id::text AS place, ra.scope_type, coalesce(ra.state_id, ll.state_id, fl.state_id) AS state_id,
                     coalesce(ra.lga_id, ff.lga_id) AS lga_id, ra.facility_id, ra.org_unit_id
              FROM user_role_assignments ra
              LEFT JOIN lgas ll ON ll.id = ra.lga_id
              LEFT JOIN facilities ff ON ff.id = ra.facility_id
              LEFT JOIN lgas fl ON fl.id = ff.lga_id
              UNION ALL
              SELECT gf.name, 'facility', gl.state_id, gf.lga_id, gf.id, gf.org_unit_id
              FROM facilities gf JOIN lgas gl ON gl.id = gf.lga_id
            )
            SELECT x.place, (${TEAM_VIEW_LEGACY_SQL}) AS before, (${TEAM_VIEW_SQL}) AS after
            FROM x JOIN org_units xu ON xu.id = x.org_unit_id`
    },
    {
      name: 'recommendations each user answers',
      sql: `SELECT r.title AS place, (${RESPONDS_LEGACY_SQL}) AS before, (${RESPONDS_SQL}) AS after
            FROM recommendations r`
    }
  ];
  for (const comparison of comparisons) {
    const differences = [];
    for (const user of users) {
      const { rows } = await pool.query(comparison.sql, [user.id]);
      for (const row of rows) {
        if (row.before !== row.after) differences.push({ email: user.email, ...row });
      }
    }
    report(
      `Same ${comparison.name}, old rule and org unit rule (${users.length} users with a role)`,
      differences,
      d => `${d.email} on ${d.place}: old ${d.before ? 'yes' : 'no'}, new ${d.after ? 'yes' : 'no'}`
    );
  }

  // Same M&E Officers told about a new result at each facility.
  const facilities = (await pool.query('SELECT id, name FROM facilities ORDER BY name')).rows;
  const told = [];
  for (const facility of facilities) {
    const before = (await pool.query(ME_TO_TELL_LEGACY_SQL, [facility.id])).rows.map(r => r.user_id).sort();
    const after = (await pool.query(ME_TO_TELL_SQL, [facility.id])).rows.map(r => r.user_id).sort();
    if (before.join() !== after.join()) told.push({ facility: facility.name, before: before.length, after: after.length });
  }
  report(
    `Same M&E Officers told about a new result, for each of ${facilities.length} facilities`,
    told,
    d => `${d.facility}: old ${d.before} officer(s), new ${d.after}`
  );

  // Same reviewers for each of today's three approval steps at each facility.
  // Before chains: the role's LGA or state assignment matching the facility.
  const OLD_REVIEWERS_SQL = `
    SELECT DISTINCT a.user_id FROM user_role_assignments a JOIN roles r ON r.id = a.role_id
      JOIN users u ON u.id = a.user_id AND u.is_active AND u.account_status = 'approved'
      JOIN facilities f ON f.id = $2 JOIN lgas l ON l.id = f.lga_id
     WHERE r.code = $1 AND a.scope_type = $3
       AND ((a.scope_type = 'lga' AND a.lga_id = f.lga_id) OR (a.scope_type = 'state' AND a.state_id = l.state_id))`;
  const steps = [['lga_supervisor', 'lga'], ['state_coordinator', 'state'], ['gon_administrator', 'state']];
  const reviewerDiffs = [];
  for (const facility of facilities) {
    for (const [role, level] of steps) {
      const before = (await pool.query(OLD_REVIEWERS_SQL, [role, facility.id, level])).rows.map(r => r.user_id).sort();
      const after = (await pool.query(STEP_REVIEWERS_SQL, [role, level, facility.id])).rows.map(r => r.user_id).sort();
      if (before.join() !== after.join()) reviewerDiffs.push({ facility: facility.name, role, before: before.length, after: after.length });
    }
  }
  report(
    `Same reviewers at each approval step, for each of ${facilities.length} facilities`,
    reviewerDiffs,
    d => `${d.facility}, ${d.role}: old ${d.before} reviewer(s), new ${d.after}`
  );

  console.log(problems === 0 ? '\nAll org unit checks passed.' : `\n${problems} problem(s) found.`);
  if (problems) process.exitCode = 1;
} catch (error) {
  console.error('Org unit check failed:', error.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
