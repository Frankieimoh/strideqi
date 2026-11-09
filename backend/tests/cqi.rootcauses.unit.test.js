import test from 'node:test';
import assert from 'node:assert/strict';
import { causeCodes, repeatsProblem } from '../src/modules/cqi/rootCauses.js';

const problem = 'Only 60% of clients on ART due a viral load test had a sample collected.';

test('a cause that only repeats the problem is flagged', () => {
  assert.equal(repeatsProblem('Low viral load coverage', 'Viral load coverage is 60%.'), true);
  assert.equal(repeatsProblem('Inadequate patient tracking', 'No functional patient tracking system'), true);
});

test('a real cause is not flagged', () => {
  assert.equal(repeatsProblem('The VL due list is not printed before clinic day', problem), false);
  assert.equal(repeatsProblem('Sample bottles ran out for three weeks in August', problem), false);
  assert.equal(repeatsProblem('', problem), false);
});

test('causes are numbered RC1, RC2 in list order', () => {
  const codes = causeCodes([{ id: 'b' }, { id: 'a' }]);
  assert.equal(codes.get('b'), 'RC1');
  assert.equal(codes.get('a'), 'RC2');
});
