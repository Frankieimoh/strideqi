# ECEWS Bridge CQI — Phase 1 Backend Foundation

Multi-state CQI management system, initially targeting Akwa Ibom State. The repository contains a PostgreSQL schema and starter Node.js/Express authentication API.

## Requirements
- Node.js 20 or later
- PostgreSQL 14 or later

## Setup
1. Create PostgreSQL database `ecews_bridge_cqi` and ensure the application DB user can create tables and the `pgcrypto` extension.
2. `cd backend && cp .env.example .env` (on Windows, use `copy .env.example .env`).
3. Update `.env` with a real DB connection, strong random JWT secret, and initial administrator credentials. Never commit `.env`.
4. `npm install`
5. `npm run migrate` (initial migration; intended for a fresh database only).
6. `npm run seed:admin` (once only).
7. `npm run dev`
8. Verify `GET http://localhost:4000/api/health`.

## Available endpoints
- `GET /api/health` — health status
- `POST /api/auth/login` — email/password, returns a short-lived bearer token
- `GET /api/auth/me` — current user and role assignments, requires bearer token
- `POST /api/users` — create user, national admin only
- `GET /api/users` — list up to 100 users, national admin only

Example login JSON: `{"email":"admin@example.org","password":"your-admin-password"}`.

## Important scope and security notes
This is a **development starter**, not production-ready software. The schema defines CQI entities, but CQI submission/approval endpoints, scope-aware permissions for all roles, refresh-token flow, password reset, MFA, audit hooks, document storage, background email jobs, and frontend are not implemented yet. National admin authorization is enforced for user endpoints. Do not use with real facility or patient data until security review, tests, and operational controls are complete.

The first migration uses a single transactional SQL file and should only be run once on a fresh DB. Future migrations should use a versioned migration tracker. Approval workflow snapshots and plan snapshots are represented in the schema; service-layer logic must enforce immutability and valid transitions.

## Next development steps
1. Seed states and LGAs using verified official data, starting with Akwa Ibom.
2. Implement scoped user role assignment and facility management endpoints.
3. Implement templates, CQI plan drafts, immutable submissions, and SMART checks.
4. Implement approval workflow execution, notification outbox, and email queue.
5. Build the React frontend and automated tests.
