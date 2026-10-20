
import { pool } from '../../config/db.js';

// STATES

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

// LGAS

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

// BULK LGA IMPORT

export const importLgas = async ({ state_id, lgas }) => {
  const client = await pool.connect();
  let transactionStarted = false;

  try {
    await client.query('BEGIN');
    transactionStarted = true;

    // Prevent concurrent bulk imports for the same state.
    await client.query(
      'SELECT pg_advisory_xact_lock(hashtext($1))',
      [`ecews-lga-import:${state_id}`]
    );

    const stateResult = await client.query(
      `SELECT id, name
       FROM states
       WHERE id = $1
         AND is_active = true`,
      [state_id]
    );

    if (stateResult.rowCount === 0) {
      await client.query('ROLLBACK');
      transactionStarted = false;

      return null;
    }

    const existingResult = await client.query(
      `SELECT name
       FROM lgas
       WHERE state_id = $1`,
      [state_id]
    );

    const existingNames = new Set(
      existingResult.rows.map(row =>
        row.name.trim().toLowerCase()
      )
    );

    const created = [];
    const skipped = [];

    for (const item of lgas) {
      const name = item.name.trim();
      const normalizedName = name.toLowerCase();

      if (existingNames.has(normalizedName)) {
        skipped.push({
          name,
          reason: 'Already exists or duplicated in request'
        });

        continue;
      }

      const result = await client.query(
        `INSERT INTO lgas (state_id, name)
         VALUES ($1, $2)
         RETURNING id, state_id, name`,
        [state_id, name]
      );

      created.push(result.rows[0]);
      existingNames.add(normalizedName);
    }

    await client.query('COMMIT');
    transactionStarted = false;

    return {
      message: 'Bulk LGA import completed',
      state: stateResult.rows[0].name,
      totalSubmitted: lgas.length,
      createdCount: created.length,
      skippedCount: skipped.length,
      created,
      skipped
    };

  } catch (error) {
    if (transactionStarted) {
      await client.query('ROLLBACK');
    }

    throw error;

  } finally {
    client.release();
  }
};
