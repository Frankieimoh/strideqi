// Settings shared by the test scripts. The tests never touch your normal
// database: they use their own database, cqi_test, on the same PostgreSQL
// server as the one named in backend/.env.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export const E2E_DIR = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
export const ROOT = path.dirname(E2E_DIR);
export const BACKEND_DIR = path.join(ROOT, 'backend');
export const FRONTEND_DIR = path.join(ROOT, 'frontend');

// Ports for the test copies of the app, so they never clash with the app you
// run yourself on 4000 and 5173.
export const API_PORT = 4100;
export const WEB_PORT = 5180;
export const API_URL = `http://localhost:${API_PORT}/api`;
export const WEB_URL = `http://localhost:${WEB_PORT}`;

export const TEST_DB = 'cqi_test';
// Photos and attendance sheets saved during the tests (emptied by reset-db).
export const UPLOAD_DIR = path.join(E2E_DIR, 'test-uploads');

// Reads backend/.env (KEY=value lines). Nothing here is printed.
function readEnvFile(file) {
  const values = {};
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    let v = m[2];
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    values[m[1]] = v;
  }
  return values;
}

export const backendEnv = readEnvFile(path.join(BACKEND_DIR, '.env'));
if (!backendEnv.DATABASE_URL) throw new Error('backend/.env has no DATABASE_URL');

/** The same server and login as backend/.env, with another database name. */
export function databaseUrl(name) {
  const url = new URL(backendEnv.DATABASE_URL);
  url.pathname = `/${name}`;
  return url.toString();
}

export const TEST_DB_URL = databaseUrl(TEST_DB);
export const MAIN_DB_NAME = new URL(backendEnv.DATABASE_URL).pathname.slice(1);
if (MAIN_DB_NAME === TEST_DB) throw new Error('backend/.env already points at cqi_test. Point it at your normal database.');

// pg comes from the backend's own packages, so the tests need no extra install.
const backendRequire = createRequire(path.join(BACKEND_DIR, 'package.json'));
export const pg = backendRequire('pg');
