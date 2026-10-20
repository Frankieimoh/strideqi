
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { pool } from '../config/db.js';

const migrationsDir = fileURLToPath(
  new URL('./migrations/', import.meta.url)
);

const lockId = 20261020;

// Existing SQL files have their own BEGIN/COMMIT.
// Remove only the outer wrappers so the runner can
// include the migration record in one transaction.
function prepareSql(sql) {
  const withoutStart = sql.replace(
    /^((?:\s|--[^\r\n]*(?:\r?\n|$))*)BEGIN\s*;/i,
    '$1'
  );

  const withoutEnd = withoutStart.replace(
    /\bCOMMIT\s*;\s*$/i,
    ''
  );

  if (
    withoutStart === sql ||
    withoutEnd === withoutStart
  ) {
    throw new Error(
      'Migration must have outer BEGIN and COMMIT statements'
    );
  }

  return withoutEnd;
}

async function migrate() {
  const client = await pool.connect();
  let locked = false;

  try {
    await client.query('SELECT pg_advisory_lock($1)', [lockId]);
    locked = true;

    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        name text PRIMARY KEY,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `);

    const files = (await readdir(migrationsDir))
      .filter(name => /^\d+_.+\.sql$/i.test(name))
      .sort();

    const { rows } = await client.query(
      'SELECT name FROM schema_migrations'
    );

    const applied = new Set(rows.map(row => row.name));

    for (const name of files) {
      if (applied.has(name)) {
        console.log(`Already applied: ${name}`);
        continue;
      }

      const file = new URL(
        `./migrations/${name}`,
        import.meta.url
      );

      const sql = prepareSql(await readFile(file, 'utf8'));

      await client.query('BEGIN');

      try {
        await client.query(sql);

        await client.query(
          'INSERT INTO schema_migrations (name) VALUES ($1)',
          [name]
        );

        await client.query('COMMIT');
        console.log(`Applied: ${name}`);
      } catch (error) {
        await client.query('ROLLBACK');
        throw new Error(`Failed: ${name}`, { cause: error });
      }
    }

    console.log('Database migrations are up to date.');
  } finally {
    if (locked) {
      await client.query('SELECT pg_advisory_unlock($1)', [lockId]);
    }

    client.release();
  }
}

try {
  await migrate();
} catch (error) {
  console.error('Migration failed:', error);
  process.exitCode = 1;
} finally {
  await pool.end();
}
