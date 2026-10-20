
import { stateSchema } from './schema.js';
import { listStates, createState } from './service.js';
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
