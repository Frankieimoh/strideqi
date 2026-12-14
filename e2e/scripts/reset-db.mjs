// Makes a fresh test database: drops cqi_test, creates it again, runs every
// migration, then adds the test places and accounts. Runs before each test run
// (npm test). Your normal database is never touched.
import { spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { BACKEND_DIR, MAIN_DB_NAME, TEST_DB, TEST_DB_URL, UPLOAD_DIR, databaseUrl, pg } from '../lib/env.mjs';
import { PEOPLE, PLACES } from '../lib/people.mjs';

const admin = new pg.Client({ connectionString: databaseUrl('postgres') });
await admin.connect();
await admin.query(`SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`, [TEST_DB]);
await admin.query(`DROP DATABASE IF EXISTS ${TEST_DB}`);
await admin.query(`CREATE DATABASE ${TEST_DB}`);
await admin.end();
rmSync(UPLOAD_DIR, { recursive: true, force: true });
console.log(`Test database ${TEST_DB} created (your database ${MAIN_DB_NAME} is not touched).`);

const migrate = spawnSync(process.execPath, ['src/database/migrate.js'], {
  cwd: BACKEND_DIR,
  env: { ...process.env, DATABASE_URL: TEST_DB_URL },
  encoding: 'utf8'
});
if (migrate.status !== 0) {
  console.error(migrate.stdout, migrate.stderr);
  throw new Error('Migrations failed on the test database');
}
console.log('Migrations applied.');

const db = new pg.Client({ connectionString: TEST_DB_URL });
await db.connect();
const P = PLACES;
for (const s of [P.ak, P.cr]) {
  await db.query('INSERT INTO states (id, code, name, is_active) VALUES ($1, $2, $3, true)', [s.id, s.code, s.name]);
}
for (const l of [P.uyo, P.eket, P.calabar]) {
  await db.query('INSERT INTO lgas (id, state_id, name) VALUES ($1, $2, $3)', [l.id, P[l.state].id, l.name]);
}
for (const f of [P.stLukes, P.ikotEbok, P.calabarGh]) {
  await db.query('INSERT INTO facilities (id, lga_id, name, facility_type) VALUES ($1, $2, $3, $4)', [f.id, P[f.lga].id, f.name, f.type]);
}
// An added role at facility level, as a Super Administrator would make it.
await db.query(
  `INSERT INTO roles (code, name, description, is_builtin, levels, plan_access, can_view_plans, is_active)
   VALUES ('facility_cqi_supervisor', 'Facility CQI Supervisor', 'Approves the facility''s plans where the state chain asks for it.',
           false, ARRAY['facility'], 'area', true, true)`
);
const roles = Object.fromEntries((await db.query('SELECT id, code FROM roles')).rows.map((r) => [r.code, r.id]));
// Every state has its own approval chain (migration 030): the usual three steps.
const levels = Object.fromEntries((await db.query('SELECT id, code FROM org_unit_levels')).rows.map((r) => [r.code, r.id]));
for (const s of [P.ak, P.cr]) {
  const w = (await db.query(
    `INSERT INTO approval_workflows (name, state_id, program_id, is_active) VALUES ($1, $2, NULL, true) RETURNING id`,
    [`${s.name} approval chain`, s.id]
  )).rows[0];
  const steps = [
    ['lga_supervisor', 'lga', 'LGA review'],
    ['state_coordinator', 'state', 'State CQI Coordinator review'],
    ['gon_administrator', 'state', 'GON final approval']
  ];
  for (const [i, [role, level, name]] of steps.entries()) {
    await db.query(
      `INSERT INTO approval_workflow_steps (workflow_id, step_order, reviewer_role_id, due_days, level_id, name)
       VALUES ($1, $2, $3, 5, $4, $5)`,
      [w.id, i + 1, roles[role], levels[level], name]
    );
  }
}
for (const [key, p] of Object.entries(PEOPLE)) {
  // Tests sign in without a password (see lib/session.mjs), so this hash is never used.
  await db.query(
    `INSERT INTO users (id, full_name, email, password_hash, is_active, account_status)
     VALUES ($1, $2, $3, 'not-a-real-hash', true, 'approved')`,
    [p.id, p.name, `${key.toLowerCase()}@e2e.test`]
  );
  const place = p.place ? P[p.place] : null;
  await db.query(
    `INSERT INTO user_role_assignments (user_id, role_id, scope_type, state_id, lga_id, facility_id)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [p.id, roles[p.role], p.scope,
      p.scope === 'state' ? place.id : null,
      p.scope === 'lga' ? place.id : null,
      p.scope === 'facility' ? place.id : null]
  );
}
await db.end();
console.log('Test places and accounts added.');
