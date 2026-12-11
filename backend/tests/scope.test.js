import test, { mock } from 'node:test';
import assert from 'node:assert/strict';

// Ensure environment variables are set before importing modules that load db.js
process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgres://dummy:dummy@localhost:5432/dummy';

const { pool } = await import('../src/config/db.js');
const { ROOT_UNIT } = await import('./helpers/orgUnits.js');
const { rolesFor, canAccessFacility, canViewPlan, isSuperAdmin, asyncRoute } = await import('../src/modules/shared/scope.js');

const USER_ID = '11111111-1111-4111-8111-111111111111';
const FACILITY_ID = '22222222-2222-4222-8222-222222222222';
const LGA_ID = '33333333-3333-4333-8333-333333333333';
const STATE_ID = '44444444-4444-4444-8444-444444444444';

const OTHER_FACILITY_ID = '22222222-2222-4222-8222-999999999999';
const OTHER_LGA_ID = '33333333-3333-4333-8333-999999999999';
const OTHER_STATE_ID = '44444444-4444-4444-8444-999999999999';

// ── rolesFor ──────────────────────────────────────────────────────────────────

test('rolesFor: returns user role assignments from database', async () => {
  const mockRoles = [
    { code: 'facility_focal', scope_type: 'facility', state_id: null, lga_id: null, facility_id: FACILITY_ID }
  ];

  mock.method(pool, 'query', async (sql, params) => {
    assert.match(sql, /FROM user_role_assignments/);
    assert.deepEqual(params, [USER_ID]);
    return { rowCount: 1, rows: mockRoles };
  });

  const roles = await rolesFor(USER_ID);
  assert.deepEqual(roles, mockRoles);
  mock.restoreAll();
});

test('rolesFor: returns empty array when user has no assignments', async () => {
  mock.method(pool, 'query', async () => ({ rowCount: 0, rows: [] }));

  const roles = await rolesFor(USER_ID);
  assert.deepEqual(roles, []);
  mock.restoreAll();
});

// ── isSuperAdmin ──────────────────────────────────────────────────────────────

const role = (code, scope_type, ids = {}) => ({
  code,
  scope_type,
  state_id: ids.state_id ?? null,
  lga_id: ids.lga_id ?? null,
  facility_id: ids.facility_id ?? null,
  org_unit_id: ids.facility_id ?? ids.lga_id ?? ids.state_id ?? ROOT_UNIT
});

test('isSuperAdmin: true for super_admin with national scope', async () => {
  mock.method(pool, 'query', async () => ({ rowCount: 1, rows: [role('super_admin', 'national')] }));
  assert.equal(await isSuperAdmin(USER_ID), true);
  mock.restoreAll();
});

test('isSuperAdmin: false for the new national_admin oversight role', async () => {
  mock.method(pool, 'query', async () => ({ rowCount: 1, rows: [role('national_admin', 'national')] }));
  assert.equal(await isSuperAdmin(USER_ID), false);
  mock.restoreAll();
});

test('isSuperAdmin: false for super_admin with non-national scope', async () => {
  mock.method(pool, 'query', async () => ({ rowCount: 1, rows: [role('super_admin', 'state', { state_id: STATE_ID })] }));
  assert.equal(await isSuperAdmin(USER_ID), false);
  mock.restoreAll();
});

test('isSuperAdmin: false when user has no roles', async () => {
  mock.method(pool, 'query', async () => ({ rowCount: 0, rows: [] }));
  assert.equal(await isSuperAdmin(USER_ID), false);
  mock.restoreAll();
});

// ── canAccessFacility (role table: "Can see" = read, plan creation/editing = write) ──

function mockFacilityAndRoles(facilityRow, userRoles) {
  mock.method(pool, 'query', async (sql) => {
    if (sql.includes('FROM facilities')) {
      return facilityRow ? { rowCount: 1, rows: [facilityRow] } : { rowCount: 0, rows: [] };
    }
    if (sql.includes('FROM user_role_assignments')) {
      return { rowCount: userRoles.length, rows: userRoles };
    }
    throw new Error(`Unexpected query: ${sql}`);
  });
}

const facility = { id: FACILITY_ID, lga_id: LGA_ID, state_id: STATE_ID, ancestor_ids: [ROOT_UNIT, STATE_ID, LGA_ID] };

test('canAccessFacility: returns false when facility does not exist', async () => {
  mockFacilityAndRoles(null, []);
  assert.equal(await canAccessFacility(USER_ID, FACILITY_ID), false);
  mock.restoreAll();
});

const accessCases = [
  ['super_admin sees all, cannot edit plans', role('super_admin', 'national'), true, false],
  ['national_admin sees all, read-only', role('national_admin', 'national'), true, false],
  ['state_admin sees own state, read-only', role('state_admin', 'state', { state_id: STATE_ID }), true, false],
  ['state_coordinator sees own state, read-only', role('state_coordinator', 'state', { state_id: STATE_ID }), true, false],
  ['state_coordinator cannot see another state', role('state_coordinator', 'state', { state_id: OTHER_STATE_ID }), false, false],
  ['gon_administrator does not get general state visibility', role('gon_administrator', 'state', { state_id: STATE_ID }), false, false],
  ['lga_supervisor sees own LGA, cannot edit plans', role('lga_supervisor', 'lga', { lga_id: LGA_ID }), true, false],
  ['lga_supervisor cannot see another LGA', role('lga_supervisor', 'lga', { lga_id: OTHER_LGA_ID }), false, false],
  ['facility_focal sees and edits own facility', role('facility_focal', 'facility', { facility_id: FACILITY_ID }), true, true],
  ['facility_focal cannot touch another facility', role('facility_focal', 'facility', { facility_id: OTHER_FACILITY_ID }), false, false],
  ['facility_team_member sees own facility, cannot edit plans', role('facility_team_member', 'facility', { facility_id: FACILITY_ID }), true, false],
  ['me_officer at LGA scope sees the LGA, read-only', role('me_officer', 'lga', { lga_id: LGA_ID }), true, false],
  ['me_officer at national scope sees all, read-only', role('me_officer', 'national'), true, false]
];

for (const [name, assignment, canRead, canWrite] of accessCases) {
  test(`canAccessFacility: ${name}`, async () => {
    mockFacilityAndRoles(facility, [assignment]);
    assert.equal(await canAccessFacility(USER_ID, FACILITY_ID, { write: false }), canRead);
    assert.equal(await canAccessFacility(USER_ID, FACILITY_ID, { write: true }), canWrite);
    mock.restoreAll();
  });
}

test('canAccessFacility: returns false when user has no role assignments', async () => {
  mockFacilityAndRoles(facility, []);
  assert.equal(await canAccessFacility(USER_ID, FACILITY_ID), false);
  mock.restoreAll();
});

// ── canViewPlan (GON sees only plans at the GON step in their state) ──────────

function mockPlanView(userRoles, gonMatches) {
  const calls = [];
  mock.method(pool, 'query', async (sql, params) => {
    calls.push({ sql, params });
    if (sql.includes('FROM facilities f JOIN lgas')) return { rowCount: 1, rows: [facility] };
    if (sql.includes('FROM user_role_assignments a JOIN roles r ON r.id=a.role_id WHERE a.user_id=$1')) {
      return { rowCount: userRoles.length, rows: userRoles };
    }
    if (sql.includes('FROM cqi_plans p')) return { rowCount: gonMatches ? 1 : 0, rows: [] };
    throw new Error(`Unexpected query: ${sql}`);
  });
  return calls;
}

const plan = { id: '55555555-5555-4555-8555-555555555555', facility_id: FACILITY_ID };

test('canViewPlan: GON sees a plan waiting at the GON step in their state', async () => {
  const calls = mockPlanView([role('gon_administrator', 'state', { state_id: STATE_ID })], true);
  assert.equal(await canViewPlan(USER_ID, plan), true);
  const gonQuery = calls.find(c => c.sql.includes('FROM cqi_plans p'));
  assert.deepEqual(gonQuery.params, [USER_ID, plan.id]);
  assert.match(gonQuery.sql, /plan_access = 'at_step'/);
  assert.match(gonQuery.sql, /current_step/);
  mock.restoreAll();
});

test('canViewPlan: GON cannot see a plan that is not at the GON step', async () => {
  mockPlanView([role('gon_administrator', 'state', { state_id: STATE_ID })], false);
  assert.equal(await canViewPlan(USER_ID, plan), false);
  mock.restoreAll();
});

test('canViewPlan: non-GON roles do not trigger the GON lookup', async () => {
  const calls = mockPlanView([role('lga_supervisor', 'lga', { lga_id: OTHER_LGA_ID })], true);
  assert.equal(await canViewPlan(USER_ID, plan), false);
  assert.equal(calls.some(c => c.sql.includes('FROM cqi_plans p')), false);
  mock.restoreAll();
});

// ── asyncRoute ────────────────────────────────────────────────────────────────

test('asyncRoute: forwards execution to handler', async () => {
  let called = false;
  const handler = async (req, res, next) => {
    called = true;
  };
  const wrapped = asyncRoute(handler);

  await wrapped({}, {}, () => {});
  assert.equal(called, true);
});

test('asyncRoute: catches async errors and forwards to next', async () => {
  const error = new Error('Async error');
  const handler = async () => {
    throw error;
  };
  const wrapped = asyncRoute(handler);

  let forwardedError = null;
  wrapped({}, {}, (err) => {
    forwardedError = err;
  });

  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(forwardedError, error);
});

test('asyncRoute: catches promise rejections and forwards to next', async () => {
  const error = new Error('Promise rejection');
  const handler = () => Promise.reject(error);
  const wrapped = asyncRoute(handler);

  let forwardedError = null;
  wrapped({}, {}, (err) => {
    forwardedError = err;
  });

  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(forwardedError, error);
});
