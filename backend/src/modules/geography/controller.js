
import { uuid, stateSchema, lgaSchema } from './schema.js';
import {
  listStates,
  createState,
  listLgas,
  createLga
} from './service.js';
import { isNationalAdmin } from '../shared/scope.js';


export const getStates = async (req, res) => {
  const states = await listStates();

  return res.json(states);
};

export const postState = async (req, res) => {
  if (!(await isNationalAdmin(req.user.id))) {
    return res.sendStatus(403);
  }

  const parsed = stateSchema.safeParse(req.body);

  if (!parsed.success) {
    return res.status(400).json(parsed.error.flatten());
  }

  const state = await createState(parsed.data);

  return res.status(201).json(state);
};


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
  if (!(await isNationalAdmin(req.user.id))) {
    return res.sendStatus(403);
  }

  const parsed = lgaSchema.safeParse(req.body);

  if (!parsed.success) {
    return res.status(400).json(parsed.error.flatten());
  }

  const lga = await createLga(parsed.data);

  return res.status(201).json(lga);
};
