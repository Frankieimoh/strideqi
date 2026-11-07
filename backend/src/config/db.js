import 'dotenv/config';
import pg from 'pg';
// Return SQL date columns as 'YYYY-MM-DD' text. Turning them into JS dates at
// local midnight shifted them a day back once sent as UTC (server runs on WAT).
pg.types.setTypeParser(pg.types.builtins.DATE, (value) => value);
if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
export const pool = new pg.Pool({connectionString:process.env.DATABASE_URL});
