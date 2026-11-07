import test from 'node:test';
import assert from 'node:assert/strict';

const { canAssignRole, roleCanViewFacility, PLAN_VIEWER_ROLES } =
  await import('../src/modules/shared/permissions.js');

const STATE = '44444444-4444-4444-8444-444444444444';
const superAdmin = { superAdmin: true, coordinatorStates: new Set() };
const coordinator = { superAdmin: false, coordinatorStates: new Set([STATE]) };
const nobody = { superAdmin: false, coordinatorStates: new Set() };

// ── Who may assign which role (role table, section 5) ─────────────────────────

test('Super Admin can assign every role except Super Admin', () => {
  assert.equal(canAssignRole(superAdmin, 'national_admin', 'national'), true);
  assert.equal(canAssignRole(superAdmin, 'state_admin', 'state'), true);
  assert.equal(canAssignRole(superAdmin, 'state_coordinator', 'state'), true);
  assert.equal(canAssignRole(superAdmin, 'gon_administrator', 'state'), true);
  assert.equal(canAssignRole(superAdmin, 'me_officer', 'national'), true);
  assert.equal(canAssignRole(superAdmin, 'super_admin', 'national'), false);
});

test('State CQI Coordinator can assign operational roles in their state', () => {
  assert.equal(canAssignRole(coordinator, 'lga_supervisor', 'lga'), true);
  assert.equal(canAssignRole(coordinator, 'facility_focal', 'facility'), true);
  assert.equal(canAssignRole(coordinator, 'facility_team_member', 'facility'), true);
  assert.equal(canAssignRole(coordinator, 'me_officer', 'state'), true);
  assert.equal(canAssignRole(coordinator, 'me_officer', 'lga'), true);
});

test('State CQI Coordinator cannot assign Super Admin-only roles', () => {
  for (const [code, scope] of [
    ['super_admin', 'national'],
    ['national_admin', 'national'],
    ['state_admin', 'state'],
    ['state_coordinator', 'state'],
    ['gon_administrator', 'state']
  ]) {
    assert.equal(canAssignRole(coordinator, code, scope), false, code);
  }
});

test('State CQI Coordinator cannot create a national M&E Officer', () => {
  assert.equal(canAssignRole(coordinator, 'me_officer', 'national'), false);
});

test('Nobody can assign a role at a scope the role does not allow', () => {
  assert.equal(canAssignRole(superAdmin, 'me_officer', 'facility'), false);
  assert.equal(canAssignRole(superAdmin, 'gon_administrator', 'national'), false);
  assert.equal(canAssignRole(coordinator, 'lga_supervisor', 'state'), false);
});

test('Users without an admin role cannot assign anything', () => {
  assert.equal(canAssignRole(nobody, 'facility_team_member', 'facility'), false);
});

// ── Plan visibility ───────────────────────────────────────────────────────────

test('GON Administrator is not a general plan viewer', () => {
  assert.equal(PLAN_VIEWER_ROLES.has('gon_administrator'), false);
  assert.equal(
    roleCanViewFacility(
      { code: 'gon_administrator', scope_type: 'state', state_id: STATE },
      { id: 'f', lga_id: 'l', state_id: STATE }
    ),
    false
  );
});
