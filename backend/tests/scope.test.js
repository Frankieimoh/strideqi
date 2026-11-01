import test, { mock } from 'node:test';
import assert from 'node:assert/strict';

// Ensure environment variables are set before importing modules that load db.js
process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgres://dummy:dummy@localhost:5432/dummy';

const { pool } = await import('../src/config/db.js');
const { rolesFor, canAccessFacility, isNationalAdmin, asyncRoute } = await import('../src/modules/shared/scope.js');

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

// ── isNationalAdmin ───────────────────────────────────────────────────────────

test('isNationalAdmin: returns true for user with national_admin role and national scope', async () => {
  mock.method(pool, 'query', async () => ({
    rowCount: 1,
    rows: [{ code: 'national_admin', scope_type: 'national', state_id: null, lga_id: null, facility_id: null }]
  }));

  const result = await isNationalAdmin(USER_ID);
  assert.equal(result, true);
  mock.restoreAll();
});

test('isNationalAdmin: returns false for user with state_admin role', async () => {
  mock.method(pool, 'query', async () => ({
    rowCount: 1,
    rows: [{ code: 'state_admin', scope_type: 'state', state_id: STATE_ID, lga_id: null, facility_id: null }]
  }));

  const result = await isNationalAdmin(USER_ID);
  assert.equal(result, false);
  mock.restoreAll();
});

test('isNationalAdmin: returns false for national_admin with non-national scope', async () => {
  mock.method(pool, 'query', async () => ({
    rowCount: 1,
    rows: [{ code: 'national_admin', scope_type: 'state', state_id: STATE_ID, lga_id: null, facility_id: null }]
  }));

  const result = await isNationalAdmin(USER_ID);
  assert.equal(result, false);
  mock.restoreAll();
});

test('isNationalAdmin: returns false when user has no roles', async () => {
  mock.method(pool, 'query', async () => ({ rowCount: 0, rows: [] }));

  const result = await isNationalAdmin(USER_ID);
  assert.equal(result, false);
  mock.restoreAll();
});

// ── canAccessFacility ─────────────────────────────────────────────────────────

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

test('canAccessFacility: returns false when facility does not exist', async () => {
  mockFacilityAndRoles(null, []);

  const result = await canAccessFacility(USER_ID, FACILITY_ID);
  assert.equal(result, false);
  mock.restoreAll();
});

test('canAccessFacility: national_admin with national scope can read and write', async () => {
  const facility = { id: FACILITY_ID, lga_id: LGA_ID, state_id: STATE_ID };
  const roles = [{ code: 'national_admin', scope_type: 'national', state_id: null, lga_id: null, facility_id: null }];

  mockFacilityAndRoles(facility, roles);
  assert.equal(await canAccessFacility(USER_ID, FACILITY_ID, { write: false }), true);
  assert.equal(await canAccessFacility(USER_ID, FACILITY_ID, { write: true }), true);
  mock.restoreAll();
});

test('canAccessFacility: non-national_admin with national scope cannot access', async () => {
  const facility = { id: FACILITY_ID, lga_id: LGA_ID, state_id: STATE_ID };
  const roles = [{ code: 'gon_administrator', scope_type: 'national', state_id: null, lga_id: null, facility_id: null }];

  mockFacilityAndRoles(facility, roles);
  assert.equal(await canAccessFacility(USER_ID, FACILITY_ID), false);
  mock.restoreAll();
});

test('canAccessFacility: state_coordinator can read and write in assigned state', async () => {
  const facility = { id: FACILITY_ID, lga_id: LGA_ID, state_id: STATE_ID };
  const roles = [{ code: 'state_coordinator', scope_type: 'state', state_id: STATE_ID, lga_id: null, facility_id: null }];

  mockFacilityAndRoles(facility, roles);
  assert.equal(await canAccessFacility(USER_ID, FACILITY_ID, { write: false }), true);
  assert.equal(await canAccessFacility(USER_ID, FACILITY_ID, { write: true }), true);
  mock.restoreAll();
});

test('canAccessFacility: state_coordinator cannot access facility in different state', async () => {
  const facility = { id: FACILITY_ID, lga_id: LGA_ID, state_id: STATE_ID };
  const roles = [{ code: 'state_coordinator', scope_type: 'state', state_id: OTHER_STATE_ID, lga_id: null, facility_id: null }];

  mockFacilityAndRoles(facility, roles);
  assert.equal(await canAccessFacility(USER_ID, FACILITY_ID), false);
  mock.restoreAll();
});

test('canAccessFacility: state_admin can read in assigned state but CANNOT write', async () => {
  const facility = { id: FACILITY_ID, lga_id: LGA_ID, state_id: STATE_ID };
  const roles = [{ code: 'state_admin', scope_type: 'state', state_id: STATE_ID, lga_id: null, facility_id: null }];

  mockFacilityAndRoles(facility, roles);
  assert.equal(await canAccessFacility(USER_ID, FACILITY_ID, { write: false }), true);
  assert.equal(await canAccessFacility(USER_ID, FACILITY_ID, { write: true }), false);
  mock.restoreAll();
});

test('canAccessFacility: lga_supervisor can read and write in assigned LGA', async () => {
  const facility = { id: FACILITY_ID, lga_id: LGA_ID, state_id: STATE_ID };
  const roles = [{ code: 'lga_supervisor', scope_type: 'lga', state_id: null, lga_id: LGA_ID, facility_id: null }];

  mockFacilityAndRoles(facility, roles);
  assert.equal(await canAccessFacility(USER_ID, FACILITY_ID, { write: false }), true);
  assert.equal(await canAccessFacility(USER_ID, FACILITY_ID, { write: true }), true);
  mock.restoreAll();
});

test('canAccessFacility: lga_supervisor cannot access facility in different LGA', async () => {
  const facility = { id: FACILITY_ID, lga_id: LGA_ID, state_id: STATE_ID };
  const roles = [{ code: 'lga_supervisor', scope_type: 'lga', state_id: null, lga_id: OTHER_LGA_ID, facility_id: null }];

  mockFacilityAndRoles(facility, roles);
  assert.equal(await canAccessFacility(USER_ID, FACILITY_ID), false);
  mock.restoreAll();
});

test('canAccessFacility: facility_focal can read and write in assigned facility', async () => {
  const facility = { id: FACILITY_ID, lga_id: LGA_ID, state_id: STATE_ID };
  const roles = [{ code: 'facility_focal', scope_type: 'facility', state_id: null, lga_id: null, facility_id: FACILITY_ID }];

  mockFacilityAndRoles(facility, roles);
  assert.equal(await canAccessFacility(USER_ID, FACILITY_ID, { write: false }), true);
  assert.equal(await canAccessFacility(USER_ID, FACILITY_ID, { write: true }), true);
  mock.restoreAll();
});

test('canAccessFacility: facility_focal cannot access different facility', async () => {
  const facility = { id: FACILITY_ID, lga_id: LGA_ID, state_id: STATE_ID };
  const roles = [{ code: 'facility_focal', scope_type: 'facility', state_id: null, lga_id: null, facility_id: OTHER_FACILITY_ID }];

  mockFacilityAndRoles(facility, roles);
  assert.equal(await canAccessFacility(USER_ID, FACILITY_ID), false);
  mock.restoreAll();
});

test('canAccessFacility: me_officer can read but CANNOT write to facility', async () => {
  const facility = { id: FACILITY_ID, lga_id: LGA_ID, state_id: STATE_ID };
  const roles = [{ code: 'me_officer', scope_type: 'facility', state_id: null, lga_id: null, facility_id: FACILITY_ID }];

  mockFacilityAndRoles(facility, roles);
  assert.equal(await canAccessFacility(USER_ID, FACILITY_ID, { write: false }), true);
  assert.equal(await canAccessFacility(USER_ID, FACILITY_ID, { write: true }), false);
  mock.restoreAll();
});

test('canAccessFacility: returns false when user has no role assignments', async () => {
  const facility = { id: FACILITY_ID, lga_id: LGA_ID, state_id: STATE_ID };

  mockFacilityAndRoles(facility, []);
  assert.equal(await canAccessFacility(USER_ID, FACILITY_ID), false);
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
