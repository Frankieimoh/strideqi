import test from 'node:test';
import assert from 'node:assert/strict';
import {
  nhfrProblem, normalizeNhfr, coordinateProblem, toCoordinate, farFromState,
  compareNames, bestCandidate, guessGrid3Columns, closestName, placeKey
} from '../src/modules/locations/rules.js';

test('NHFR code format', () => {
  assert.equal(nhfrProblem('03/31/1/2/1/0004'), null);
  assert.match(nhfrProblem('3/31/1/2/1/4'), /look like/);
  assert.equal(normalizeNhfr(' 03/31/1/2/1/0004 '), '03/31/1/2/1/0004');
  assert.equal(normalizeNhfr('  '), null);
});

test('coordinates', () => {
  assert.equal(coordinateProblem(toCoordinate('5.0303'), toCoordinate('7.9587')), null);
  assert.equal(coordinateProblem(null, null), null);
  assert.match(coordinateProblem(5.03, null), /both/);
  assert.match(coordinateProblem(toCoordinate('abc'), 7.9), /numbers/);
  assert.match(coordinateProblem(64.2, 3.35), /outside Nigeria/);
  assert.match(coordinateProblem(3.35, 6.6), /swapped/, 'a Lagos point with latitude and longitude swapped');
  assert.equal(coordinateProblem(7.95, 5.03), null, 'Akwa Ibom swapped lands inside Nigeria; the far-from-state check catches it');
});

test('far from the state', () => {
  const pts = [[5.0, 7.9], [5.1, 7.8], [4.6, 7.9], [5.2, 7.7], [4.9, 8.0]].map(([latitude, longitude]) => ({ latitude, longitude }));
  assert.equal(farFromState(5.03, 7.95, pts), false);
  assert.equal(farFromState(9.06, 7.49, pts), true, 'Abuja is far from Akwa Ibom');
  assert.equal(farFromState(9.06, 7.49, pts.slice(0, 3)), false, 'too few points to judge');
});

test('name matching on real examples from the coordinates workbook', () => {
  assert.equal(compareNames('Iko Town Primary Health Centre', 'Iko Town Health Center').strength, 'strong');
  assert.equal(compareNames('Ekparakwa Health Centre', 'Ekparakwa Health Center').strength, 'strong');
  assert.equal(compareNames("St. Luke's Hospital Anua", 'St Lukes Hospital Anua').strength, 'strong');
  assert.equal(compareNames('Ekpene Obom QIC Rehabilitation Hosp', 'Ekpene Obom Leprosy Hospital').strength, 'check');
  assert.equal(compareNames('Okon Eket Comprehensive Health Centre', 'Iko Eket Health Center').strength, 'weak');
  assert.equal(compareNames('Okon Eket Comprehensive Health Centre', 'Iko Eket Health Center', ['Eket']), null, 'the LGA name alone is not a match');
  assert.equal(compareNames('Uyo Police Hospital', 'University Of Uyo Medical Center', ['Uyo']), null);
  assert.equal(compareNames('Iko Town Primary Health Centre', 'Iko Town Health Center', ['Eastern Obolo']).strength, 'strong');
  assert.equal(compareNames('Effoi Primary Health Centre', 'Itreto Primary Health Center'), null, 'different distinctive words: no suggestion');
  assert.equal(compareNames('Ikot Ekpene General Hospital', 'Abak General Hospital'), null);
});

test('best candidate skips rejected and already-used records', () => {
  const cands = [{ ref: 'a', name: 'Iko Town Health Center' }, { ref: 'b', name: 'Iko Health Post' }];
  assert.equal(bestCandidate('Iko Town Primary Health Centre', cands).candidate.ref, 'a');
  assert.equal(bestCandidate('Iko Town Primary Health Centre', cands, { rejected: new Set(['a']) }).candidate.ref, 'b');
  assert.equal(bestCandidate('Iko Town Primary Health Centre', cands, { usedRefs: new Map([['a', 'other'], ['b', 'other']]), facilityId: 'me' }), null);
});

test('GRID3 columns are recognised', () => {
  const c = guessGrid3Columns(['OBJECTID', 'Facility Name', 'state_name', 'lga_name', 'Latitude', 'Longitude', 'hfr_code']);
  assert.deepEqual(c, { ref: 'OBJECTID', name: 'Facility Name', state: 'state_name', lga: 'lga_name', lat: 'Latitude', lon: 'Longitude', nhfr: 'hfr_code', type: null });
});

test('place names and closest LGA', () => {
  assert.equal(placeKey('Akwa Ibom State'), placeKey('AKWA-IBOM'));
  assert.equal(closestName('Akpabuyor', ['Akpabuyo', 'Akamkpa', 'Biase']), 'Akpabuyo');
  assert.equal(closestName('Lagos Island', ['Akpabuyo', 'Biase']), null);
});
