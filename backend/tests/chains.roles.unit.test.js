// Approval chains and added roles (built 9 December 2026): the rules that do
// not need the database.
import test from 'node:test';
import assert from 'node:assert/strict';

process.env.JWT_SECRET ||= 'test-secret-that-is-at-least-32-characters-long';
const { chainProblems, stepLevel, stepName, MAX_STEPS } = await import('../src/modules/approvals/chains.js');
const {
  CUSTOM_ROLES, setCustomRoles, roleLevels, isAssignableRole, isSuperAdminOnlyRole, isPlanViewerRole,
  isValidRoleScope, canAssignRole
} = await import('../src/modules/shared/permissions.js');
const { codeFromName, roleRuleProblems } = await import('../src/modules/roles/routes.js');
const { setRoleRules, roleRule, seesPlansAtStep, canEditFacilitiesRole, canAssignRolesRole, canSetChainRole, FIXED_JOB_ROLES } =
  await import('../src/modules/shared/permissions.js');

const step = (role_code, level_code, extra = {}) => ({ role_code, level_code, name: 'A step', due_days: 5, ...extra });

test('the default three-step chain has no problems', () => {
  assert.deepEqual(chainProblems([
    step('lga_supervisor', 'lga'), step('state_coordinator', 'state'), step('gon_administrator', 'state')
  ]), []);
});

test('a chain is refused with plain reasons', () => {
  assert.deepEqual(chainProblems([]), ['A chain needs at least one step.']);
  const six = Array.from({ length: MAX_STEPS + 1 }, () => step('me_officer', 'state'));
  assert.ok(chainProblems(six).includes(`A chain has at most ${MAX_STEPS} steps.`));
  const problems = chainProblems([
    step('lga_supervisor', 'state'),
    step('facility_focal', 'facility'),
    step('state_coordinator', 'state', { name: 'x', due_days: 40 }),
    step('state_coordinator', 'state')
  ]);
  assert.ok(problems.includes('Step 1: this role is not given at that level.'));
  assert.ok(problems.includes('Step 2: this role cannot review plans.'));
  assert.ok(problems.includes('Step 3: give the step a name of at least 3 characters.'));
  assert.ok(problems.includes('Step 3: days to decide must be between 1 and 30.'));
  assert.ok(problems.includes('Step 4: a role can be in a chain only once.'));
});

test('a role given at facility level can be a facility step (Facility CQI Supervisor)', () => {
  const levelsFor = (code) => (code === 'facility_cqi_supervisor' ? ['facility'] : roleLevels(code));
  assert.deepEqual(chainProblems([step('facility_cqi_supervisor', 'facility'), step('state_coordinator', 'state')], levelsFor), []);
});

test('a facility step nobody holds at the facility is skipped and the rest are numbered again', async () => {
  const { stepsForFacility } = await import('../src/modules/approvals/chains.js');
  const holders = { facility_cqi_supervisor: [] };
  const client = { query: async (_sql, [role]) => ({ rows: holders[role] ?? [{ user_id: 'x' }] }) };
  const chain = [
    { step_order: 1, role_code: 'facility_cqi_supervisor', level_code: 'facility', name: 'Facility review' },
    { step_order: 2, role_code: 'lga_supervisor', level_code: 'lga', name: 'LGA review' },
    { step_order: 3, role_code: 'state_coordinator', level_code: 'state', name: 'State review' }
  ];
  let r = await stepsForFacility(client, chain, 'f1');
  assert.deepEqual(r.steps.map((s) => [s.step_order, s.role_code]), [[1, 'lga_supervisor'], [2, 'state_coordinator']]);
  assert.deepEqual(r.skipped.map((s) => s.name), ['Facility review']);
  holders.facility_cqi_supervisor = [{ user_id: 'sup' }];
  r = await stepsForFacility(client, chain, 'f1');
  assert.equal(r.steps.length, 3);
  assert.equal(r.skipped.length, 0);
});

test('steps of plans submitted before chains had levels and names still read correctly', () => {
  assert.equal(stepLevel({ role_code: 'lga_supervisor' }), 'lga');
  assert.equal(stepLevel({ role_code: 'gon_administrator' }), 'state');
  assert.equal(stepLevel({ role_code: 'me_officer', level_code: 'lga' }), 'lga');
  assert.equal(stepName({ role_code: 'gon_administrator', role_name: 'GON Administrator' }), 'GON Administrator');
  assert.equal(stepName({ name: 'GON sign-off', role_code: 'gon_administrator' }), 'GON sign-off');
});

test('an added role follows its own levels and switches', () => {
  try {
    setCustomRoles([
      { code: 'clinical_mentor', name: 'Clinical Mentor', levels: ['lga', 'state'], can_view_plans: true, can_review: true, is_active: true },
      { code: 'old_role', name: 'Old role', levels: ['state'], can_view_plans: true, can_review: false, is_active: false }
    ]);
    assert.deepEqual(roleLevels('clinical_mentor'), ['lga', 'state']);
    assert.ok(isValidRoleScope('clinical_mentor', 'lga'));
    assert.ok(!isValidRoleScope('clinical_mentor', 'facility'));
    assert.ok(isAssignableRole('clinical_mentor'));
    assert.ok(!isAssignableRole('old_role'), 'a switched-off role is not given');
    assert.ok(!isPlanViewerRole('old_role'));
    assert.ok(isPlanViewerRole('clinical_mentor'));
    assert.ok(isSuperAdminOnlyRole('clinical_mentor'));
    // Only the Super Administrator gives an added role.
    assert.ok(canAssignRole({ superAdmin: true, coordinatorStates: new Set() }, 'clinical_mentor', 'lga'));
    assert.ok(!canAssignRole({ superAdmin: false, coordinatorStates: new Set(['s1']) }, 'clinical_mentor', 'lga'));
    // A chain may use it at its levels.
    assert.deepEqual(chainProblems([step('clinical_mentor', 'lga')]), []);
    // Built-in rules are unchanged.
    assert.deepEqual(roleLevels('lga_supervisor'), ['lga']);
    assert.ok(!isAssignableRole('super_admin'));
    assert.ok(!isAssignableRole('no_such_role'));
  } finally {
    setCustomRoles([]);
  }
  assert.equal(CUSTOM_ROLES.size, 0);
});

test('an added role gets a code from its name and its switches must make sense', () => {
  assert.equal(codeFromName('Clinical Mentor', new Set()), 'clinical_mentor');
  assert.equal(codeFromName('Clinical Mentor', new Set(['clinical_mentor'])), 'clinical_mentor_2');
  assert.equal(codeFromName('LGA Supervisor', new Set()), 'lga_supervisor_2', 'never takes a built-in code');
  assert.equal(codeFromName('!!!', new Set()), 'role');
  assert.deepEqual(roleRuleProblems({ levels: ['lga'], can_edit_facilities: false, can_assign_roles: false }), []);
  assert.deepEqual(roleRuleProblems({ levels: ['lga'], can_edit_facilities: true, can_assign_roles: false }),
    ['Editing facilities, giving roles and setting the approval chain are done by state-level holders, so this role needs the State level.']);
  assert.deepEqual(roleRuleProblems({ levels: ['state', 'state'] }), ['Choose each level once.']);
});

test('without the roles table, built-in roles keep the rules they had before 30', () => {
  setRoleRules([]);
  assert.equal(isPlanViewerRole('state_admin'), true);
  assert.equal(isPlanViewerRole('gon_administrator'), false);
  assert.equal(seesPlansAtStep('gon_administrator'), true);
  assert.equal(canEditFacilitiesRole('state_coordinator'), true);
  assert.equal(canAssignRolesRole('state_coordinator'), true);
  assert.equal(canEditFacilitiesRole('lga_supervisor'), false);
  assert.deepEqual(roleLevels('lga_supervisor'), ['lga']);
  assert.equal(canSetChainRole('state_coordinator'), true);
  assert.equal(canSetChainRole('gon_administrator'), false);
});

test('the roles table shapes built-in roles, but not the fixed-job roles', () => {
  try {
    setRoleRules([
      { code: 'gon_administrator', is_active: true, levels: ['state', 'lga'], plan_access: 'area', can_edit_facilities: false, can_assign_roles: false },
      { code: 'lga_supervisor', is_active: true, levels: ['lga'], plan_access: 'none', can_edit_facilities: false, can_assign_roles: false },
      { code: 'state_coordinator', is_active: true, levels: ['state'], plan_access: 'area', can_edit_facilities: false, can_assign_roles: true },
      { code: 'me_officer', is_active: true, levels: ['state'], plan_access: 'none', can_edit_facilities: true, can_assign_roles: true }
    ]);
    assert.equal(isPlanViewerRole('gon_administrator'), true);
    assert.equal(seesPlansAtStep('gon_administrator'), false);
    assert.deepEqual(roleLevels('gon_administrator'), ['state', 'lga']);
    assert.equal(isPlanViewerRole('lga_supervisor'), false);
    assert.equal(canEditFacilitiesRole('state_coordinator'), false);
    assert.equal(canAssignRolesRole('state_coordinator'), true);
    // The M&E Officer has a fixed job: the table does not change it.
    assert.ok(FIXED_JOB_ROLES.has('me_officer'));
    assert.equal(isPlanViewerRole('me_officer'), true);
    assert.deepEqual(roleLevels('me_officer'), ['national', 'state', 'lga']);
    assert.equal(canEditFacilitiesRole('me_officer'), false);
    assert.equal(roleRule('no_such_role'), null);
  } finally {
    setRoleRules([]);
  }
});
