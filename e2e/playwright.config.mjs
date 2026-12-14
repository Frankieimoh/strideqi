// Playwright settings for the ECEWS Bridge CQI tests.
// Run with:  npm test   (makes a fresh test database first, then runs the tests)
import { defineConfig, devices } from '@playwright/test';
import { API_PORT, API_URL, BACKEND_DIR, FRONTEND_DIR, TEST_DB_URL, UPLOAD_DIR, WEB_PORT, WEB_URL } from './lib/env.mjs';

const watching = process.argv.includes('--headed');

export default defineConfig({
  testDir: './tests',
  // One test at a time: the tests share one database and test accounts.
  workers: 1,
  fullyParallel: false,
  // Slowed-down runs need more time per test.
  timeout: watching ? 900_000 : 60_000,
  expect: { timeout: 10_000 },
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: WEB_URL,
    viewport: { width: 1400, height: 1000 },
    screenshot: 'only-on-failure',
    launchOptions: {
      // With a visible browser (npm run test:headed), each step waits about a
      // second so a person can follow it. SLOW_MO changes the wait (milliseconds).
      slowMo: watching ? Number(process.env.SLOW_MO || 1000) : 0,
      // PW_CHROME lets a machine use an installed Chrome instead of Playwright's own.
      ...(process.env.PW_CHROME ? { executablePath: process.env.PW_CHROME, args: ['--no-sandbox'] } : {})
    },
    trace: 'retain-on-failure'
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1400, height: 1000 } } }],
  // Test copies of the app on their own ports, using the test database.
  // Your own app on 4000 and 5173 can keep running.
  webServer: [
    {
      command: 'node src/server.js',
      cwd: BACKEND_DIR,
      port: API_PORT,
      reuseExistingServer: false,
      timeout: 60_000,
      env: {
        DATABASE_URL: TEST_DB_URL,
        PORT: String(API_PORT),
        FRONTEND_ORIGIN: WEB_URL,
        NODE_ENV: 'test',
        COOKIE_SECURE: 'false',
        // Test photos and attendance sheets go to a folder of their own.
        UPLOAD_DIR: UPLOAD_DIR,
        // The tests never call an AI service.
        AI_PROVIDER: '',
        AI_API_KEY: ''
      }
    },
    {
      command: `npx vite --port ${WEB_PORT} --strictPort`,
      cwd: FRONTEND_DIR,
      url: WEB_URL,
      reuseExistingServer: false,
      timeout: 60_000,
      env: { VITE_API_BASE_URL: API_URL }
    }
  ]
});
