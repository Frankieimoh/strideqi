import test from 'node:test';
import assert from 'node:assert/strict';
import { stepProblems } from '../src/modules/cqi/pdsaRules.js';
import {
  permissionsFor, roleCanRecommend, roleCanRecommendLegacy, roleResponds, roleRespondsLegacy
} from '../src/modules/recommendations/rules.js';
import { ROOT_UNIT, withUnit } from './helpers/orgUnits.js';

test('PDSA: each step names what is missing before it can move on', () => {
  assert.deepEqual(stepProblems({ status: 'plan' }), ['Say what you will try, with whom and where.', 'Say what you will count.']);
  assert.deepEqual(stepProblems({ status: 'plan', plan_text: 'Try it', measure: 'Count', started_on: '2026-11-10', ended_on: '2026-11-01' }), ['The end date is before the start date.']);
  assert.deepEqual(stepProblems({ status: 'do', do_text: '  ' }), ['Say what happened when you tried it.']);
  assert.equal(stepProblems({ status: 'study', result_numerator: 41, result_denominator: 47, expectation: 'as', study_text: 'Learned' }).length, 0);
  assert.deepEqual(stepProblems({ status: 'study', result_numerator: 50, result_denominator: 47, expectation: 'as', study_text: 'x' }), ['The first number cannot be bigger than the second.']);
  assert.deepEqual(stepProblems({ status: 'study', result_numerator: 0, result_denominator: 10, expectation: null, study_text: 'x' }), ['Say how the result compares with what you expected.']);
  assert.deepEqual(stepProblems({ status: 'act' }), ['Choose Adopt, Adapt or Abandon.']);
  assert.equal(stepProblems({ status: 'act', decision: 'adopt' }).length, 0);
});

const STATE = 's1', LGA = 'l1', FAC = 'f1';
const role = (code, scope_type, ids = {}) => withUnit({ code, scope_type, state_id: null, lga_id: null, facility_id: null, ...ids });
// The org unit a target is about, built the same way as in helpers/orgUnits.js.
const unitOf = (t) => {
  const above = [ROOT_UNIT, t.state_id, t.lga_id, t.facility_id].filter(Boolean);
  return { id: above.pop(), ancestor_ids: above };
};

test('Recommendations: authors stay within their area', () => {
  const facilityTarget = { target_type: 'facility', unit: unitOf({ state_id: STATE, lga_id: LGA, facility_id: FAC }) };
  const stateTarget = { target_type: 'state', unit: unitOf({ state_id: STATE }) };
  assert.equal(roleCanRecommend(role('lga_supervisor', 'lga', { lga_id: LGA }), facilityTarget), true);
  assert.equal(roleCanRecommend(role('lga_supervisor', 'lga', { lga_id: 'other' }), facilityTarget), false);
  assert.equal(roleCanRecommend(role('lga_supervisor', 'lga', { lga_id: LGA }), stateTarget), false, 'an LGA Supervisor cannot advise the whole state');
  assert.equal(roleCanRecommend(role('state_coordinator', 'state', { state_id: STATE }), stateTarget), true);
  assert.equal(roleCanRecommend(role('state_admin', 'state', { state_id: 'other' }), facilityTarget), false);
  assert.equal(roleCanRecommend(role('national_admin', 'national'), stateTarget), true);
  assert.equal(roleCanRecommend(role('me_officer', 'lga', { lga_id: LGA }), facilityTarget), true);
  assert.equal(roleCanRecommend(role('facility_focal', 'facility', { facility_id: FAC }), facilityTarget), false);
  assert.equal(roleCanRecommend(role('gon_administrator', 'state', { state_id: STATE }), facilityTarget), false);
});

test('Recommendations: the right person answers, and steps follow the status', () => {
  const rec = { author_id: 'a', target_type: 'facility', state_id: STATE, lga_id: LGA, facility_id: FAC, org_unit_id: FAC, status: 'open', kind: 'start_project' };
  const focal = [role('facility_focal', 'facility', { facility_id: FAC })];
  assert.equal(roleResponds(focal[0], rec), true);
  assert.equal(roleResponds(role('facility_team_member', 'facility', { facility_id: FAC }), rec), false);
  assert.equal(roleResponds(role('lga_supervisor', 'lga', { lga_id: LGA }), { ...rec, target_type: 'lga', facility_id: null, org_unit_id: LGA }), true);

  let can = permissionsFor('focal', focal, rec);
  assert.equal(can.can_acknowledge && can.can_address && can.can_start_plan, true);
  assert.equal(can.can_withdraw, false);
  can = permissionsFor('a', [], rec);
  assert.equal(can.can_withdraw, true);
  assert.equal(can.can_address, false);
  can = permissionsFor('a', [], { ...rec, status: 'addressed' });
  assert.equal(can.can_reopen && !can.can_withdraw, true);
  can = permissionsFor('focal', focal, { ...rec, status: 'withdrawn' });
  assert.equal(can.can_respond || can.can_address || can.can_start_plan, false);
  can = permissionsFor('focal', focal, { ...rec, kind: 'general', status: 'acknowledged' });
  assert.equal(can.can_acknowledge, false);
  assert.equal(can.can_start_plan, false);
});

test('Recommendations: the org unit rules give the same answers as the old rules', () => {
  const places = [
    { state_id: STATE, lga_id: null, facility_id: null },
    { state_id: STATE, lga_id: LGA, facility_id: null },
    { state_id: STATE, lga_id: LGA, facility_id: FAC },
    { state_id: STATE, lga_id: 'l2', facility_id: 'f2' },
    { state_id: 's2', lga_id: 'l3', facility_id: 'f3' }
  ];
  const typeOf = (p) => (p.facility_id ? 'facility' : p.lga_id ? 'lga' : 'state');
  const roles = [];
  for (const code of ['super_admin', 'national_admin', 'state_admin', 'state_coordinator', 'lga_supervisor', 'me_officer', 'facility_focal', 'facility_team_member', 'gon_administrator']) {
    roles.push(role(code, 'national'), role(code, 'state', { state_id: STATE }), role(code, 'lga', { state_id: STATE, lga_id: LGA }),
      role(code, 'facility', { state_id: STATE, lga_id: LGA, facility_id: FAC }));
  }
  let compared = 0;
  for (const place of places) {
    for (const target_type of [typeOf(place), ...(place.facility_id ? ['plan'] : [])]) {
      const rec = { ...place, target_type, org_unit_id: unitOf(place).id };
      const target = { target_type, unit: unitOf(place) };
      for (const r of roles) {
        assert.equal(roleCanRecommend(r, target), roleCanRecommendLegacy(r, { target_type, ...place }), `${r.code}/${r.scope_type} recommends ${target_type}`);
        assert.equal(roleResponds(r, rec), roleRespondsLegacy(r, rec), `${r.code}/${r.scope_type} answers ${target_type}`);
        compared += 1;
      }
    }
  }
  assert.ok(compared > 200);
});
