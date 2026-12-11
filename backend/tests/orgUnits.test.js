import test from 'node:test';
import assert from 'node:assert/strict';

const { unitCovers, roleCanViewUnit, coversSql, PLAN_VIEW_OU_SQL } =
  await import('../src/modules/shared/orgUnits.js');
const { roleCanViewFacility, ROLE_SCOPES, PLAN_VIEWER_ROLES } =
  await import('../src/modules/shared/permissions.js');

// A small tree: Nigeria > two states > two LGAs each > two facilities each.
// Ids are readable strings; the rules only compare them.
function buildTree() {
  const units = new Map();
  const add = (id, parent) => {
    const ancestors = parent ? [...units.get(parent).ancestor_ids, parent] : [];
    units.set(id, { id, ancestor_ids: ancestors });
  };
  add('ng', null);
  const states = ['ak', 'cr'];
  const lgas = [];
  const facilities = [];
  for (const s of states) {
    add(s, 'ng');
    for (const n of [1, 2]) {
      const l = `${s}-lga${n}`;
      add(l, s);
      lgas.push({ id: l, state_id: s });
      for (const m of [1, 2]) {
        const f = `${l}-fac${m}`;
        add(f, l);
        facilities.push({ id: f, lga_id: l, state_id: s });
      }
    }
  }
  return { units, states, lgas, facilities };
}

// ── The covering rule ─────────────────────────────────────────────────────────

test('a unit covers itself and everything below it', () => {
  const { units } = buildTree();
  assert.equal(unitCovers('ak', units.get('ak')), true);
  assert.equal(unitCovers('ak', units.get('ak-lga1')), true);
  assert.equal(unitCovers('ak', units.get('ak-lga1-fac2')), true);
  assert.equal(unitCovers('ng', units.get('cr-lga2-fac1')), true);
});

test('a unit does not cover places above it or beside it', () => {
  const { units } = buildTree();
  assert.equal(unitCovers('ak-lga1', units.get('ak')), false);
  assert.equal(unitCovers('ak-lga1', units.get('ak-lga2-fac1')), false);
  assert.equal(unitCovers('ak', units.get('cr-lga1-fac1')), false);
  assert.equal(unitCovers('ak-lga1-fac1', units.get('ak-lga1-fac2')), false);
});

test('a missing unit covers nothing', () => {
  const { units } = buildTree();
  assert.equal(unitCovers(null, units.get('ak')), false);
  assert.equal(unitCovers(undefined, units.get('ak')), false);
  assert.equal(unitCovers('ak', null), false);
  assert.equal(unitCovers('ak', { id: 'x' }), false);
});

// ── Same answers as today's rule, for every role, place and facility ──────────

test('roleCanViewUnit gives the same answer as roleCanViewFacility for every case', () => {
  const { units, states, lgas, facilities } = buildTree();
  const placesFor = {
    national: [{ unit: 'ng' }],
    state: states.map(s => ({ unit: s, state_id: s })),
    lga: lgas.map(l => ({ unit: l.id, lga_id: l.id })),
    facility: facilities.map(f => ({ unit: f.id, facility_id: f.id }))
  };

  let compared = 0;
  // Every role at every scope type, including scopes the role is not normally
  // given at, so the two rules are compared beyond everyday data.
  for (const code of Object.keys(ROLE_SCOPES)) {
    for (const scope_type of ['national', 'state', 'lga', 'facility']) {
      for (const place of placesFor[scope_type]) {
        const oldRole = {
          code, scope_type,
          state_id: place.state_id ?? null,
          lga_id: place.lga_id ?? null,
          facility_id: place.facility_id ?? null
        };
        const newRole = { code, org_unit_id: place.unit };
        for (const facility of facilities) {
          const before = roleCanViewFacility(oldRole, facility);
          const after = roleCanViewUnit(newRole, units.get(facility.id));
          assert.equal(after, before, `${code} at ${scope_type} ${place.unit} on ${facility.id}`);
          compared++;
        }
      }
    }
  }
  assert.ok(compared > 1000, `compared ${compared} cases`);
});

test('roles that cannot read plans (GON) are still refused by the org unit rule', () => {
  const { units } = buildTree();
  assert.equal(PLAN_VIEWER_ROLES.has('gon_administrator'), false);
  assert.equal(roleCanViewUnit({ code: 'gon_administrator', org_unit_id: 'ak' }, units.get('ak-lga1-fac1')), false);
});

// ── SQL fragments ─────────────────────────────────────────────────────────────

test('coversSql builds the covering check', () => {
  assert.equal(coversSql('fu', 'a.org_unit_id'),
    '(fu.id = a.org_unit_id OR fu.ancestor_ids @> ARRAY[a.org_unit_id])');
});

test('PLAN_VIEW_OU_SQL: fixed-job viewers by code, the other roles by their plan access', () => {
  for (const code of ['super_admin', 'facility_focal', 'facility_team_member', 'me_officer']) {
    assert.match(PLAN_VIEW_OU_SQL, new RegExp(`'${code}'`));
  }
  assert.ok(PLAN_VIEWER_ROLES.has('lga_supervisor'));
  assert.match(PLAN_VIEW_OU_SQL, /r\.plan_access = 'area'/);
  assert.doesNotMatch(PLAN_VIEW_OU_SQL, /gon_administrator/);
  assert.match(PLAN_VIEW_OU_SQL, /a\.user_id = \$1/);
});

test('GON rules use the org unit check and the roles that see plans at their step', async () => {
  const { GON_SEEN_SQL, GON_STATE_SQL } = await import('../src/modules/shared/permissions.js');
  assert.match(GON_SEEN_SQL, /gs ->> 'role_code' = gr\.code/);
  for (const sql of [GON_SEEN_SQL, GON_STATE_SQL]) {
    assert.match(sql, /gfu\.ancestor_ids @> ARRAY\[ga\.org_unit_id\]/);
    assert.match(sql, /gr\.plan_access = 'at_step'/);
    assert.doesNotMatch(sql, /state_id/);
  }
  assert.match(GON_SEEN_SQL, /NOT p\.is_example/);
});

test('M&E rules use the org unit check; the closest officers are the lowest in the tree', async () => {
  const { ME_COVERS_SQL, ME_TO_TELL_SQL } = await import('../src/modules/cqi/resultsRules.js');
  assert.match(ME_COVERS_SQL, /mfu\.ancestor_ids @> ARRAY\[ma\.org_unit_id\]/);
  assert.match(ME_COVERS_SQL, /'me_officer'/);
  assert.doesNotMatch(ME_COVERS_SQL, /state_id|lga_id/);
  assert.match(ME_TO_TELL_SQL, /fu\.ancestor_ids @> ARRAY\[a\.org_unit_id\]/);
  assert.match(ME_TO_TELL_SQL, /depth = \(SELECT max\(depth\) FROM m\)/);
  assert.match(ME_TO_TELL_SQL, /u\.is_active = true/);
});
