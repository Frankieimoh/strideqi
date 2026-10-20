import test from 'node:test';
import assert from 'node:assert/strict';

import {
  stateSchema,
  lgaSchema,
  bulkLgaSchema,
  facilitySchema
} from '../src/modules/geography/schema.js';

const stateId = '5d784e8b-9951-4386-898c-87c2581c9c59';
const lgaId = 'e0b78bde-7691-4438-9d6f-77c0843fa51d';

test('accepts a valid state', () => {
  const result = stateSchema.safeParse({
    code: 'CR',
    name: 'Cross River'
  });

  assert.equal(result.success, true);
});

test('rejects a state with a short code', () => {
  const result = stateSchema.safeParse({
    code: 'C',
    name: 'Cross River'
  });

  assert.equal(result.success, false);
});

test('accepts a valid LGA', () => {
  const result = lgaSchema.safeParse({
    state_id: stateId,
    name: 'Abi'
  });

  assert.equal(result.success, true);
});

test('rejects an invalid state ID', () => {
  const result = lgaSchema.safeParse({
    state_id: 'invalid-id',
    name: 'Abi'
  });

  assert.equal(result.success, false);
});

test('accepts a valid bulk LGA import', () => {
  const result = bulkLgaSchema.safeParse({
    state_id: stateId,
    lgas: [
      { name: 'Abi' },
      { name: 'Akamkpa' }
    ]
  });

  assert.equal(result.success, true);
});

test('rejects an empty bulk LGA import', () => {
  const result = bulkLgaSchema.safeParse({
    state_id: stateId,
    lgas: []
  });

  assert.equal(result.success, false);
});

test('rejects more than 100 LGAs', () => {
  const result = bulkLgaSchema.safeParse({
    state_id: stateId,
    lgas: Array.from(
      { length: 101 },
      (_, index) => ({ name: `LGA ${index + 1}` })
    )
  });

  assert.equal(result.success, false);
});

test('accepts a valid facility', () => {
  const result = facilitySchema.safeParse({
    lga_id: lgaId,
    name: 'Test Health Facility',
    code: 'TEST001',
    facility_type: 'Primary Health Centre'
  });

  assert.equal(result.success, true);
});

test('rejects a facility without an LGA', () => {
  const result = facilitySchema.safeParse({
    name: 'Test Health Facility'
  });

  assert.equal(result.success, false);
});
