import test from 'node:test';
import assert from 'node:assert/strict';

process.env.DATABASE_URL ||= 'postgres://dummy:dummy@localhost:5432/dummy';
process.env.JWT_SECRET ||= 'test-secret-that-is-at-least-32-characters-long';

const { canManageUser, scopeLabel } = await import('../src/modules/admin/directory.js');
const { destinationScope } = await import('../src/modules/redeploy/routes.js');
const { stageOf, nextStateId, placeLabel, isCrossState } = await import('../src/modules/redeploy/service.js');

const AK = 'ak', CR = 'cr';
const coordinator = { national: false, states: new Set([AK]) };
const superAdmin = { national: true, states: new Set() };
const user = (roles, extra = {}) => ({ id: 'u1', account_status: 'approved', roles, ...extra });

test('coordinator manages facility and LGA roles in their own state only', () => {
  assert.equal(canManageUser(coordinator, 'me', user([{ role_code: 'facility_focal', state_id: AK }])), true);
  assert.equal(canManageUser(coordinator, 'me', user([{ role_code: 'facility_focal', state_id: CR }])), false);
  assert.equal(canManageUser(coordinator, 'me', user([{ role_code: 'gon_administrator', state_id: AK }])), false);
  assert.equal(canManageUser(coordinator, 'me', user([{ role_code: 'facility_focal', state_id: AK }, { role_code: 'state_admin', state_id: AK }])), false);
});

test('nobody manages themselves or a Super Administrator; the Super Admin manages the rest', () => {
  assert.equal(canManageUser(superAdmin, 'u1', user([{ role_code: 'facility_focal', state_id: AK }])), false);
  assert.equal(canManageUser(superAdmin, 'me', user([{ role_code: 'super_admin', state_id: null }])), false);
  assert.equal(canManageUser(superAdmin, 'me', user([{ role_code: 'state_coordinator', state_id: CR }])), true);
});

test('pending applicants belong to the state they asked for', () => {
  const applicant = user([], { account_status: 'pending', request: { state_id: AK } });
  assert.equal(canManageUser(coordinator, 'me', applicant), true);
  assert.equal(canManageUser({ national: false, states: new Set([CR]) }, 'me', applicant), false);
});

test('scope labels', () => {
  assert.equal(scopeLabel({ scope_type: 'facility', facility_name: 'Ikot Ebok PHC', lga_name: 'Eket' }), 'Ikot Ebok PHC, Eket LGA');
  assert.equal(scopeLabel({ scope_type: 'state', state_name: 'Cross River' }), 'Cross River State');
  assert.equal(scopeLabel({ scope_type: 'national' }), 'National');
});

test('destination scope follows the role', () => {
  assert.equal(destinationScope('facility_focal', { toFacilityId: 'f' }), 'facility');
  assert.equal(destinationScope('facility_focal', {}), null);
  assert.equal(destinationScope('lga_supervisor', { toLgaId: 'l' }), 'lga');
  assert.equal(destinationScope('me_officer', { toLgaId: 'l' }), 'lga');
  assert.equal(destinationScope('me_officer', {}), 'state');
});

test('stages: within a state one approval; between states release then accept', () => {
  const base = { from_state_id: AK, to_state_id: AK, from_state_name: 'Akwa Ibom', to_state_name: 'Akwa Ibom', status: 'pending' };
  assert.equal(stageOf(base).step, 'approve');
  assert.equal(nextStateId(base), AK);
  const cross = { ...base, to_state_id: CR, to_state_name: 'Cross River' };
  assert.equal(isCrossState(cross), true);
  assert.equal(stageOf(cross).step, 'release');
  assert.equal(nextStateId(cross), AK);
  assert.equal(stageOf({ ...cross, status: 'released' }).step, 'accept');
  assert.equal(nextStateId({ ...cross, status: 'released' }), CR);
  assert.equal(nextStateId({ ...cross, status: 'applied' }), null);
});

test('place labels', () => {
  assert.equal(placeLabel({ to_facility_name: 'Calabar General Hospital', to_facility_lga_name: 'Calabar Municipal', to_state_name: 'Cross River' }, 'to'),
    'Calabar General Hospital, Calabar Municipal LGA, Cross River');
  assert.equal(placeLabel({ from_lga_name: 'Uyo', from_state_name: 'Akwa Ibom' }, 'from'), 'Uyo LGA, Akwa Ibom');
});
