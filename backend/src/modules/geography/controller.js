import {
  uuid,
  stateSchema,
  lgaSchema,
  bulkLgaSchema,
  facilitySchema
} from './schema.js';

import {
  listStates,
  createState,
  listLgas,
  createLga,
  importLgas,
  listFacilities,
  getFacilityStateId,
  createFacility
} from './service.js';

import {
  isSuperAdmin,
  rolesFor
} from '../shared/scope.js';
import { canEditFacilitiesRole } from '../shared/permissions.js';


// STATES

export const getStates = async (req, res) => {
  const states = await listStates();
  return res.json(states);
};

export const postState = async (req, res) => {
  if (!(await isSuperAdmin(req.user.id))) {
    return res.sendStatus(403);
  }

  const parsed = stateSchema.safeParse(req.body);

  if (!parsed.success) {
    return res.status(400).json(parsed.error.flatten());
  }

  const state = await createState(parsed.data);
  return res.status(201).json(state);
};

// LGAS

export const getLgas = async (req, res) => {
  const parsed = uuid.safeParse(req.query.state_id);

  if (!parsed.success) {
    return res.status(400).json({
      error: 'state_id UUID required'
    });
  }

  const lgas = await listLgas(parsed.data);
  return res.json(lgas);
};

export const postLga = async (req, res) => {
  if (!(await isSuperAdmin(req.user.id))) {
    return res.sendStatus(403);
  }

  const parsed = lgaSchema.safeParse(req.body);

  if (!parsed.success) {
    return res.status(400).json(parsed.error.flatten());
  }

  const lga = await createLga(parsed.data);
  return res.status(201).json(lga);
};

// BULK LGA IMPORT

export const postBulkLgas = async (req, res) => {
  const isAdmin = await isSuperAdmin(req.user.id);

  if (!isAdmin) {
    return res.status(403).json({
      error: 'Only Super Administrators can import LGAs'
    });
  }

  const parsed = bulkLgaSchema.safeParse(req.body);

  if (!parsed.success) {
    return res.status(400).json({
      error: 'Invalid bulk LGA import data',
      details: parsed.error.flatten()
    });
  }

  const result = await importLgas(parsed.data);

  if (result === null) {
    return res.status(404).json({
      error: 'State not found or inactive'
    });
  }

  return res.status(200).json(result);
};


 // ============================================
 // FACILITIES
 // ============================================

export const getFacilities = async (req, res) => {
  const roles = await rolesFor(req.user.id);

  const facilities = await listFacilities(roles);

  return res.json(facilities);
};

export const postFacility = async (req, res) => {
  const parsed = facilitySchema.safeParse(req.body);

  if (!parsed.success) {
    return res.status(400).json(
      parsed.error.flatten()
    );
  }

  const stateId = await getFacilityStateId(
    parsed.data.lga_id
  );

  if (stateId === null) {
    return res.sendStatus(404);
  }

  const roles = await rolesFor(req.user.id);

  const permitted = roles.some(role =>
    (
      role.code === 'super_admin' &&
      role.scope_type === 'national'
    ) ||
    (
      canEditFacilitiesRole(role.code) &&
      role.scope_type === 'state' &&
      role.state_id === stateId
    )
  );

  if (!permitted) {
    return res.sendStatus(403);
  }

  const facility = await createFacility(parsed.data);

  return res.status(201).json(facility);
};
