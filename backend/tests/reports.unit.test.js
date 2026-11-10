import test from 'node:test';
import assert from 'node:assert/strict';
import { approvalLabel, canUseReport, progressStatus, quarterOf, reportsFor } from '../src/modules/reports/rules.js';

test('reports: who may run which report', () => {
  assert.deepEqual(reportsFor([{ code: 'state_coordinator' }]), ['team_registry', 'plans', 'results', 'activities', 'recommendations']);
  assert.deepEqual(reportsFor([{ code: 'gon_administrator' }]), ['plans', 'results', 'activities']);
  assert.deepEqual(reportsFor([{ code: 'facility_team_member' }]), []);
  assert.equal(canUseReport([{ code: 'gon_administrator' }], 'team_registry'), false);
  assert.equal(canUseReport([{ code: 'facility_focal' }], 'team_registry'), true);
  assert.equal(canUseReport([{ code: 'me_officer' }], 'nonsense'), false);
});

test('reports: quarters, approval and progress wording', () => {
  assert.equal(quarterOf('2026-11-03'), '2026 Q4');
  assert.equal(quarterOf('2026-01-01'), '2026 Q1');
  assert.equal(approvalLabel('under_review', 'gon_administrator'), 'In review: GON review');
  assert.equal(approvalLabel('revision_required'), 'Returned for revision');
  assert.equal(progressStatus({ approval_status: 'approved', implementation_status: 'completed' }), 'Completed');
  assert.equal(progressStatus({ approval_status: 'approved', average_progress: 0 }), 'Not started');
  assert.equal(progressStatus({ approval_status: 'approved', average_progress: 35 }), 'In progress');
  assert.equal(progressStatus({ approval_status: 'draft' }), 'Not started (plan not approved yet)');
});
