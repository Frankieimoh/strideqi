import { pool } from '../../config/db.js';

export const listStates = async () => {
  const result = await pool.query(
    'SELECT * FROM states ORDER BY name'
  );

  return result.rows;
};

export const createState = async ({ code, name }) => {
  const result = await pool.query(
    `INSERT INTO states (code, name)
     VALUES ($1, $2)
     RETURNING *`,
    [code, name]
  );

  return result.rows[0];
};
