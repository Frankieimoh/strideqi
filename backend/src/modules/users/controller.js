import { createUserSchema } from './schema.js';
import { createUser, listUsers } from './service.js';

// POST /api/users
// Create a user directly. Requires National Administrator role.
export async function createUserHandler(req, res, next) {
  try {
    const parsed = createUserSchema.safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({
        error:   'Invalid user details',
        details: parsed.error.flatten()
      });
    }

    const { fullName, email, password } = parsed.data;

    const user = await createUser(fullName, email, password);

    return res.status(201).json(user);
  } catch (error) {
    if (error.code === '23505') {
      return res.status(409).json({ error: 'Email already registered' });
    }

    next(error);
  }
}

// GET /api/users
// List users (newest first, capped at 100). Requires National Administrator role.
export async function listUsersHandler(req, res, next) {
  try {
    const users = await listUsers();

    return res.json({ users });
  } catch (error) {
    next(error);
  }
}

