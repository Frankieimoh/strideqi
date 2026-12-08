// Test helpers for org units (migration 026). In these tests the org unit of
// a place simply uses the place's own id, and the top unit (Nigeria) has the
// id below. A facility's unit then lists [Nigeria, its state, its LGA] above
// it, which is exactly what the real tree stores.

export const ROOT_UNIT = '00000000-0000-4000-8000-000000000001';

// A role assignment row with the org unit of its place.
export const withUnit = (role) => ({
  ...role,
  org_unit_id: role.facility_id ?? role.lga_id ?? role.state_id ?? ROOT_UNIT
});

// A facility row with the units above it.
export const facilityWithUnit = (facility) => ({
  ...facility,
  ancestor_ids: [ROOT_UNIT, facility.state_id, facility.lga_id]
});
