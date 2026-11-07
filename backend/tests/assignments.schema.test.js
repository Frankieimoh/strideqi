import test from 'node:test';
import assert from 'node:assert/strict';

import {
  assignmentSchema,
  ROLE_SCOPE_MAP,
  isValidRoleScope
} from '../src/modules/assignments/schema.js';

const VALID_USER_ID = '11111111-1111-4111-8111-111111111111';
const VALID_STATE_ID = '22222222-2222-4222-8222-222222222222';
const VALID_LGA_ID = '33333333-3333-4333-8333-333333333333';
const VALID_FACILITY_ID = '44444444-4444-4444-8444-444444444444';

// ── ROLE_SCOPE_MAP & isValidRoleScope ─────────────────────────────────────────

test('ROLE_SCOPE_MAP: matches the agreed role table', () => {
  assert.deepEqual(ROLE_SCOPE_MAP.super_admin, ['national']);
  assert.deepEqual(ROLE_SCOPE_MAP.national_admin, ['national']);
  assert.deepEqual(ROLE_SCOPE_MAP.state_admin, ['state']);
  assert.deepEqual(ROLE_SCOPE_MAP.state_coordinator, ['state']);
  assert.deepEqual(ROLE_SCOPE_MAP.gon_administrator, ['state']);
  assert.deepEqual(ROLE_SCOPE_MAP.lga_supervisor, ['lga']);
  assert.deepEqual(ROLE_SCOPE_MAP.facility_focal, ['facility']);
  assert.deepEqual(ROLE_SCOPE_MAP.facility_team_member, ['facility']);
  assert.deepEqual(ROLE_SCOPE_MAP.me_officer, ['national', 'state', 'lga']);
});

test('isValidRoleScope: accepts valid role-to-scope combinations', () => {
  assert.equal(isValidRoleScope('national_admin', 'national'), true);
  assert.equal(isValidRoleScope('state_coordinator', 'state'), true);
  assert.equal(isValidRoleScope('lga_supervisor', 'lga'), true);
  assert.equal(isValidRoleScope('facility_focal', 'facility'), true);
});

test('isValidRoleScope: me_officer is permitted at national, state or LGA scope but not facility', () => {
  assert.equal(isValidRoleScope('me_officer', 'national'), true);
  assert.equal(isValidRoleScope('me_officer', 'state'), true);
  assert.equal(isValidRoleScope('me_officer', 'lga'), true);
  assert.equal(isValidRoleScope('me_officer', 'facility'), false);
});

test('isValidRoleScope: GON Administrator is state scope only', () => {
  assert.equal(isValidRoleScope('gon_administrator', 'state'), true);
  assert.equal(isValidRoleScope('gon_administrator', 'national'), false);
});

test('isValidRoleScope: unknown roles are rejected', () => {
  assert.equal(isValidRoleScope('not_a_role', 'national'), false);
});

test('isValidRoleScope: rejects inconsistent national_admin combinations', () => {
  assert.equal(isValidRoleScope('national_admin', 'state'), false);
  assert.equal(isValidRoleScope('national_admin', 'lga'), false);
  assert.equal(isValidRoleScope('national_admin', 'facility'), false);
});

test('isValidRoleScope: rejects inconsistent state_coordinator combinations', () => {
  assert.equal(isValidRoleScope('state_coordinator', 'national'), false);
  assert.equal(isValidRoleScope('state_coordinator', 'lga'), false);
  assert.equal(isValidRoleScope('state_coordinator', 'facility'), false);
});

test('isValidRoleScope: rejects inconsistent lga_supervisor combinations', () => {
  assert.equal(isValidRoleScope('lga_supervisor', 'national'), false);
  assert.equal(isValidRoleScope('lga_supervisor', 'state'), false);
  assert.equal(isValidRoleScope('lga_supervisor', 'facility'), false);
});

test('isValidRoleScope: rejects inconsistent facility_focal combinations', () => {
  assert.equal(isValidRoleScope('facility_focal', 'national'), false);
  assert.equal(isValidRoleScope('facility_focal', 'state'), false);
  assert.equal(isValidRoleScope('facility_focal', 'lga'), false);
});

// ── Valid payloads ────────────────────────────────────────────────────────────

test('accepts valid national_admin assignment', () => {
  const result = assignmentSchema.safeParse({
    user_id: VALID_USER_ID,
    role_code: 'national_admin',
    scope_type: 'national'
  });
  assert.equal(result.success, true);
});

test('accepts valid state_coordinator assignment', () => {
  const result = assignmentSchema.safeParse({
    user_id: VALID_USER_ID,
    role_code: 'state_coordinator',
    scope_type: 'state',
    state_id: VALID_STATE_ID
  });
  assert.equal(result.success, true);
});

test('accepts valid lga_supervisor assignment', () => {
  const result = assignmentSchema.safeParse({
    user_id: VALID_USER_ID,
    role_code: 'lga_supervisor',
    scope_type: 'lga',
    lga_id: VALID_LGA_ID
  });
  assert.equal(result.success, true);
});

test('accepts valid facility_focal assignment', () => {
  const result = assignmentSchema.safeParse({
    user_id: VALID_USER_ID,
    role_code: 'facility_focal',
    scope_type: 'facility',
    facility_id: VALID_FACILITY_ID
  });
  assert.equal(result.success, true);
});

test('accepts valid me_officer assignment', () => {
  const result = assignmentSchema.safeParse({
    user_id: VALID_USER_ID,
    role_code: 'me_officer',
    scope_type: 'facility',
    facility_id: VALID_FACILITY_ID
  });
  assert.equal(result.success, true);
});

// ── Rejections ────────────────────────────────────────────────────────────────

test('rejects payload with invalid user_id', () => {
  const result = assignmentSchema.safeParse({
    user_id: 'not-a-uuid',
    role_code: 'national_admin',
    scope_type: 'national'
  });
  assert.equal(result.success, false);
});

test('rejects payload with unsupported role_code', () => {
  const result = assignmentSchema.safeParse({
    user_id: VALID_USER_ID,
    role_code: 'super_admin',
    scope_type: 'national'
  });
  assert.equal(result.success, false);
});

test('rejects payload with unsupported scope_type', () => {
  const result = assignmentSchema.safeParse({
    user_id: VALID_USER_ID,
    role_code: 'national_admin',
    scope_type: 'global'
  });
  assert.equal(result.success, false);
});

test('rejects payload with invalid state_id format', () => {
  const result = assignmentSchema.safeParse({
    user_id: VALID_USER_ID,
    role_code: 'state_coordinator',
    scope_type: 'state',
    state_id: 'invalid-id'
  });
  assert.equal(result.success, false);
});

test('rejects payload missing user_id', () => {
  const result = assignmentSchema.safeParse({
    role_code: 'national_admin',
    scope_type: 'national'
  });
  assert.equal(result.success, false);
});

test('rejects payload missing role_code', () => {
  const result = assignmentSchema.safeParse({
    user_id: VALID_USER_ID,
    scope_type: 'national'
  });
  assert.equal(result.success, false);
});

test('rejects payload missing scope_type', () => {
  const result = assignmentSchema.safeParse({
    user_id: VALID_USER_ID,
    role_code: 'national_admin'
  });
  assert.equal(result.success, false);
});
