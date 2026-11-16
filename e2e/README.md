# Automatic browser tests (Playwright)

These tests open the app in a hidden Chrome window and click through it as
different people: Focal Person, team member, LGA Supervisor, State
Coordinator, GON Administrator, M&E Officer and Super Administrator.

## Run them

```
cd C:\Users\Frankie\ecews-bridge-cqi\e2e
npm test
```

`npm test` does three things:

1. Makes a fresh test database called `cqi_test` on the same PostgreSQL
   server as `backend/.env`, runs every migration, and adds test places and
   accounts. Your normal database is never touched.
2. Starts test copies of the app on ports 4100 (API) and 5180 (screens), so
   your own app on 4000 and 5173 can keep running.
3. Runs every test in `tests/`.

To see the results as a page with screenshots of anything that failed:

```
npm run report
```

To watch the browser while the tests run:

```
npm run test:headed
```

## What is tested

- `pages.spec.mjs`: every main page opens for each role, with no errors.
- `baseline-checklist.spec.mjs`: the baseline entered on the objective form,
  M&E return and verify, and the submit checklist.
- `progress.spec.mjs`: progress rules, changing and withdrawing a waiting
  report, and status changes.
- `completion.spec.mjs`: undo verification, who is told when a plan is
  completed, reopening and completing again.

## Notes

- Tests sign in by adding a session to the test database, so no passwords
  are needed or stored.
- The test accounts and places are in `lib/people.mjs`.
- `lib/plans.mjs` builds an approved plan through the API in a second, so
  each test starts from a known plan.
