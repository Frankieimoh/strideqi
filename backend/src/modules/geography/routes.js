import { Router } from 'express';
import { z } from 'zod';

import { pool } from '../../config/db.js';
import { requireAuth } from '../../middleware/auth.js';
import {
  asyncRoute,
  isNationalAdmin,
  rolesFor
} from '../shared/scope.js';

const router = Router();

router.use(requireAuth);

const uuid = z.string().uuid();

const stateSchema = z.object({
  code: z.string().trim().min(2).max(8),
  name: z.string().trim().min(2).max(120)
});

const lgaSchema = z.object({
  state_id: uuid,
  name: z.string().trim().min(2).max(120)
});

const bulkLgaSchema = z.object({
  state_id: uuid,
  lgas: z.array(
    z.object({
      name: z.string().trim().min(2).max(120)
    }).strict()
  ).min(1).max(100)
}).strict();

const facilitySchema = z.object({
  lga_id: uuid,
  name: z.string().trim().min(2).max(220),
  code: z.string().max(80).optional(),
  facility_type: z.string().max(100).optional()
});

// ============================================
// STATES
// ============================================

// GET ALL STATES
router.get(
  '/states',
  asyncRoute(async (req, res) => {
    const result = await pool.query(
      'SELECT * FROM states ORDER BY name'
    );

    return res.json(result.rows);
  })
);

// CREATE STATE
router.post(
  '/states',
  asyncRoute(async (req, res) => {
    if (!(await isNationalAdmin(req.user.id))) {
      return res.sendStatus(403);
    }

    const parsed = stateSchema.safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json(parsed.error.flatten());
    }

    const result = await pool.query(
      `INSERT INTO states (code, name)
       VALUES ($1, $2)
       RETURNING *`,
      [parsed.data.code, parsed.data.name]
    );

    return res.status(201).json(result.rows[0]);
  })
);

// ============================================
// LGAS
// ============================================

// GET LGAS BY STATE
router.get(
  '/lgas',
  asyncRoute(async (req, res) => {
    const parsed = uuid.safeParse(req.query.state_id);

    if (!parsed.success) {
      return res.status(400).json({
        error: 'state_id UUID required'
      });
    }

    const result = await pool.query(
      `SELECT *
       FROM lgas
       WHERE state_id = $1
       ORDER BY name`,
      [parsed.data]
    );

    return res.json(result.rows);
  })
);

// CREATE SINGLE LGA
router.post(
  '/lgas',
  asyncRoute(async (req, res) => {
    if (!(await isNationalAdmin(req.user.id))) {
      return res.sendStatus(403);
    }

    const parsed = lgaSchema.safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json(parsed.error.flatten());
    }

    const result = await pool.query(
      `INSERT INTO lgas (state_id, name)
       VALUES ($1, $2)
       RETURNING *`,
      [
        parsed.data.state_id,
        parsed.data.name
      ]
    );

    return res.status(201).json(result.rows[0]);
  })
);

// ============================================
// BULK LGA IMPORT
// ============================================

// POST /api/geography/lgas/bulk
router.post(
  '/lgas/bulk',
  asyncRoute(async (req, res) => {
    const isAdmin = await isNationalAdmin(req.user.id);

    if (!isAdmin) {
      return res.status(403).json({
        error: 'Only National Administrators can import LGAs'
      });
    }

    const parsed = bulkLgaSchema.safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({
        error: 'Invalid bulk LGA import data',
        details: parsed.error.flatten()
      });
    }

    const { state_id, lgas } = parsed.data;

    const client = await pool.connect();

    let transactionStarted = false;

    try {
      await client.query('BEGIN');
      transactionStarted = true;

      // Serialize bulk imports for this state.
      await client.query(
        'SELECT pg_advisory_xact_lock(hashtext($1))',
        [`ecews-lga-import:${state_id}`]
      );

      // Confirm that the state exists and is active.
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

        return res.status(404).json({
          error: 'State not found or inactive'
        });
      }

      // Retrieve existing LGAs.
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

      // Import each LGA.
      for (const item of lgas) {
        const name = item.name.trim();
        const normalizedName = name.toLowerCase();

        // Skip existing or repeated names.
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

      return res.status(200).json({
        message: 'Bulk LGA import completed',
        state: stateResult.rows[0].name,
        totalSubmitted: lgas.length,
        createdCount: created.length,
        skippedCount: skipped.length,
        created,
        skipped
      });

    } catch (error) {
      if (transactionStarted) {
        await client.query('ROLLBACK');
      }

      throw error;

    } finally {
      client.release();
    }
  })
);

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
