import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {pool} from '../config/db.js';
try {
  await pool.query(`CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`);
  for(const name of ['001_initial.sql','002_phase2.sql']){
    const exists=await pool.query('SELECT 1 FROM schema_migrations WHERE name=$1',[name]);
    if(exists.rowCount){console.log('Already applied:',name);continue;}
    const sql=await readFile(fileURLToPath(new URL('./migrations/'+name,import.meta.url)),'utf8');
    await pool.query(sql);
    await pool.query('INSERT INTO schema_migrations(name) VALUES($1) ON CONFLICT DO NOTHING',[name]);
    console.log('Applied:',name);
  }
}catch(err){console.error('Migration failed:',err);process.exitCode=1;}finally{await pool.end();}
