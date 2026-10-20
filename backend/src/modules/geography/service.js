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


export const listLgas = async (stateId) => {
  const result = await pool.query(
    `SELECT *
     FROM lgas
     WHERE state_id = $1
     ORDER BY name`,
    [stateId]
  );

  return result.rows;
};

export const createLga = async ({ state_id, name }) => {
  const result = await pool.query(
    `INSERT INTO lgas (state_id, name)
     VALUES ($1, $2)
     RETURNING *`,
    [state_id, name]
  );

  return result.rows[0];
};
