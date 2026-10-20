
import { Router } from 'express';

import { facilitySchema } from './schema.js';

import {
  getStates,
  postState,
  getLgas,
  postLga,
  postBulkLgas
} from './controller.js';

import { pool } from '../../config/db.js';
import { requireAuth } from '../../middleware/auth.js';

import {
  asyncRoute,
  rolesFor
} from '../shared/scope.js';

const router = Router();

router.use(requireAuth);

// ============================================
// STATES
// ============================================

router.get('/states', asyncRoute(getStates));

router.post('/states', asyncRoute(postState));

// ============================================
// LGAS
// ============================================

router.get('/lgas', asyncRoute(getLgas));

router.post('/lgas', asyncRoute(postLga));

// ============================================
// BULK LGA IMPORT
// ============================================

router.post('/lgas/bulk', asyncRoute(postBulkLgas));

// ============================================
// FACILITIES
// ============================================

// GET FACILITIES

router.get(
  '/facilities',
  asyncRoute(async (req, res) => {
    const roles = await rolesFor(req.user.id);

    const isAdmin = roles.some(
      role =>
        role.code === 'national_admin' &&
        role.scope_type === 'national'
    );

    let sql = `
      SELECT
        f.*,
        l.name AS lga_name,
        l.state_id
      FROM facilities f
      JOIN lgas l ON l.id = f.lga_id
      WHERE
    `;

    let params = [];

    if (isAdmin) {
      sql += 'true';
    } else {
      const stateIds = roles
        .filter(role => role.scope_type === 'state')
        .map(role => role.state_id);

      const lgaIds = roles
        .filter(role => role.scope_type === 'lga')
        .map(role => role.lga_id);

      const facilityIds = roles
        .filter(role => role.scope_type === 'facility')
        .map(role => role.facility_id);

      sql += `
        (
          l.state_id = ANY($1::uuid[])
          OR f.lga_id = ANY($2::uuid[])
          OR f.id = ANY($3::uuid[])
        )
      `;

      params = [
        stateIds,
        lgaIds,
        facilityIds
      ];
    }

    sql += ' ORDER BY f.name LIMIT 500';

    const result = await pool.query(sql, params);

    return res.json(result.rows);
  })
);

// CREATE FACILITY

router.post(
  '/facilities',
  asyncRoute(async (req, res) => {
    const parsed = facilitySchema.safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json(parsed.error.flatten());
    }

    const lgaResult = await pool.query(
      `SELECT state_id
       FROM lgas
       WHERE id = $1`,
      [parsed.data.lga_id]
    );

    if (lgaResult.rowCount === 0) {
      return res.sendStatus(404);
    }

    const stateId = lgaResult.rows[0].state_id;

    const roles = await rolesFor(req.user.id);

    const permitted = roles.some(role =>
      (
        role.code === 'national_admin' &&
        role.scope_type === 'national'
      ) ||
      (
        role.code === 'state_coordinator' &&
        role.scope_type === 'state' &&
        role.state_id === stateId
      )
    );

    if (!permitted) {
      return res.sendStatus(403);
    }

    const result = await pool.query(
      `INSERT INTO facilities (
        lga_id,
        name,
        code,
        facility_type
      )
      VALUES ($1, $2, $3, $4)
      RETURNING *`,
      [
        parsed.data.lga_id,
        parsed.data.name,
        parsed.data.code ?? null,
        parsed.data.facility_type ?? null
      ]
    );

    return res.status(201).json(result.rows[0]);
  })
);

export default router;
