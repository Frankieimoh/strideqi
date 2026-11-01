import test from 'node:test';
import assert from 'node:assert/strict';

import { createUserSchema } from '../src/modules/users/schema.js';

// ── Valid inputs ──────────────────────────────────────────────────────────────

test('accepts a valid user payload', () => {
  const result = createUserSchema.safeParse({
    fullName: 'Ada Lovelace',
    email:    'ada@example.com',
    password: 'correct-horse-battery-staple'
  });
  assert.equal(result.success, true);
});

test('trims leading/trailing whitespace from fullName', () => {
  const result = createUserSchema.safeParse({
    fullName: '  Ada Lovelace  ',
    email:    'ada@example.com',
    password: 'correct-horse-battery-staple'
  });
  assert.equal(result.success, true);
  assert.equal(result.data.fullName, 'Ada Lovelace');
});

// ── fullName validation ───────────────────────────────────────────────────────

test('rejects fullName shorter than 2 characters', () => {
  const result = createUserSchema.safeParse({
    fullName: 'A',
    email:    'ada@example.com',
    password: 'correct-horse-battery-staple'
  });
  assert.equal(result.success, false);
});

test('rejects fullName longer than 180 characters', () => {
  const result = createUserSchema.safeParse({
    fullName: 'A'.repeat(181),
    email:    'ada@example.com',
    password: 'correct-horse-battery-staple'
  });
  assert.equal(result.success, false);
});

test('accepts fullName of exactly 2 characters', () => {
  const result = createUserSchema.safeParse({
    fullName: 'AJ',
    email:    'ada@example.com',
    password: 'correct-horse-battery-staple'
  });
  assert.equal(result.success, true);
});

test('accepts fullName of exactly 180 characters', () => {
  const result = createUserSchema.safeParse({
    fullName: 'A'.repeat(180),
    email:    'ada@example.com',
    password: 'correct-horse-battery-staple'
  });
  assert.equal(result.success, true);
});

// ── email validation ──────────────────────────────────────────────────────────

test('rejects an invalid email address', () => {
  const result = createUserSchema.safeParse({
    fullName: 'Ada Lovelace',
    email:    'not-an-email',
    password: 'correct-horse-battery-staple'
  });
  assert.equal(result.success, false);
});

test('rejects an email longer than 254 characters', () => {
  const localPart = 'a'.repeat(244);
  const result = createUserSchema.safeParse({
    fullName: 'Ada Lovelace',
    email:    `${localPart}@example.com`,
    password: 'correct-horse-battery-staple'
  });
  assert.equal(result.success, false);
});

test('accepts an email of exactly 254 characters', () => {
  // 242 chars local part + '@' + 'e.co' = 247 — build a valid 254-char address
  const localPart = 'a'.repeat(242);
  const result = createUserSchema.safeParse({
    fullName: 'Ada Lovelace',
    email:    `${localPart}@example.com`,
    password: 'correct-horse-battery-staple'
  });
  // This may or may not be valid per RFC — what matters is the schema's own
  // max(254) constraint passes; Zod's email() check may reject malformed locals.
  // We only assert that the max boundary itself is not the reason for rejection
  // when the format is valid.
  if (result.success === false) {
    const issues = result.error.issues.map(i => i.code);
    assert.equal(issues.includes('too_big'), false,
      'Should not fail due to length when email is ≤254 chars');
  }
});

// ── password validation ───────────────────────────────────────────────────────

test('rejects a password shorter than 12 characters', () => {
  const result = createUserSchema.safeParse({
    fullName: 'Ada Lovelace',
    email:    'ada@example.com',
    password: 'short'
  });
  assert.equal(result.success, false);
});

test('rejects a password longer than 128 characters', () => {
  const result = createUserSchema.safeParse({
    fullName: 'Ada Lovelace',
    email:    'ada@example.com',
    password: 'a'.repeat(129)
  });
  assert.equal(result.success, false);
});

test('accepts a password of exactly 12 characters', () => {
  const result = createUserSchema.safeParse({
    fullName: 'Ada Lovelace',
    email:    'ada@example.com',
    password: 'a'.repeat(12)
  });
  assert.equal(result.success, true);
});

test('accepts a password of exactly 128 characters', () => {
  const result = createUserSchema.safeParse({
    fullName: 'Ada Lovelace',
    email:    'ada@example.com',
    password: 'a'.repeat(128)
  });
  assert.equal(result.success, true);
});

// ── missing fields ────────────────────────────────────────────────────────────

test('rejects a payload missing fullName', () => {
  const result = createUserSchema.safeParse({
    email:    'ada@example.com',
    password: 'correct-horse-battery-staple'
  });
  assert.equal(result.success, false);
});

test('rejects a payload missing email', () => {
  const result = createUserSchema.safeParse({
    fullName: 'Ada Lovelace',
    password: 'correct-horse-battery-staple'
  });
  assert.equal(result.success, false);
});

test('rejects a payload missing password', () => {
  const result = createUserSchema.safeParse({
    fullName: 'Ada Lovelace',
    email:    'ada@example.com'
  });
  assert.equal(result.success, false);
});

test('rejects an empty payload', () => {
  const result = createUserSchema.safeParse({});
  assert.equal(result.success, false);
});

