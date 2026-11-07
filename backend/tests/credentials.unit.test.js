import test from 'node:test';
import assert from 'node:assert/strict';
import { passwordProblem, temporaryPassword, issuedBeforePasswordChange } from '../src/modules/shared/credentials.js';

test('password rules', () => {
  assert.match(passwordProblem('short'), /at least 12/);
  assert.match(passwordProblem('x'.repeat(129)), /at most 128/);
  assert.match(passwordProblem('Same-Password-123', { current: 'Same-Password-123' }), /different/);
  assert.match(passwordProblem('frankie-is-here-2026', { email: 'frankie@x.org' }), /email name/);
  assert.equal(passwordProblem('Calabar-Clinic-2026', { email: 'ab@x.org', current: 'old' }), null);
});

test('temporary passwords are readable and long enough', () => {
  const seen = new Set();
  for (let i = 0; i < 200; i += 1) {
    const t = temporaryPassword();
    assert.match(t, /^[A-HJ-NP-Za-km-z2-9]{4}-[A-HJ-NP-Za-km-z2-9]{4}-[A-HJ-NP-Za-km-z2-9]{4}$/);
    assert.equal(passwordProblem(t), null);
    seen.add(t);
  }
  assert.equal(seen.size, 200);
});

test('sessions issued before a password change are refused', () => {
  const changed = new Date('2026-11-07T20:00:00.500Z');
  const at = Math.floor(changed.getTime() / 1000);
  assert.equal(issuedBeforePasswordChange(at - 60, changed), true);
  assert.equal(issuedBeforePasswordChange(at, changed), false);
  assert.equal(issuedBeforePasswordChange(at + 5, changed), false);
  assert.equal(issuedBeforePasswordChange(at - 60, null), false);
});
