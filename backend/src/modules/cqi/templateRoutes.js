import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../../config/db.js';
import { requireAuth } from '../../middleware/auth.js';
import { asyncRoute, isSuperAdmin } from '../shared/scope.js';
import { templateContentSchema, publishProblems, templateCounts } from './templates.js';

// CQI templates. Everyone signed in can list published templates (to start a
// plan); only the Super Administrator manages them. Editing a published
// template creates a new draft version, so plans keep the version they used.

const router = Router();
router.use(requireAuth);
const uuid = z.string().uuid();

const templateBody = z.object({
  title: z.string().trim().min(3).max(220),
  content: templateContentSchema
});

async function audit(client, actorId, event, templateId, metadata = {}) {
  await client.query(
    `INSERT INTO audit_logs(actor_id, event_code, entity_type, entity_id, metadata)
     VALUES ($1, $2, 'cqi_template', $3, $4::jsonb)`,
    [actorId, event, templateId, JSON.stringify(metadata)]
  );
}

async function requireSuperAdmin(req, res) {
  if (await isSuperAdmin(req.user.id)) return true;
  res.status(403).json({ error: 'Only the Super Administrator manages CQI templates.' });
  return false;
}

// Published, active templates for the New Plan page.
router.get('/templates', asyncRoute(async (_req, res) => {
  const r = await pool.query(`
    SELECT t.id, t.title, t.program_id, t.needs_review, v.id AS version_id, v.version_no, v.content
    FROM cqi_templates t
    JOIN LATERAL (
      SELECT * FROM cqi_template_versions v
      WHERE v.template_id = t.id AND v.published_at IS NOT NULL
      ORDER BY v.version_no DESC LIMIT 1
    ) v ON true
    WHERE t.is_active = true
    ORDER BY t.title`);
  res.json(r.rows.map((row) => ({ ...row, counts: templateCounts(row.content) })));
}));

// Every template with its latest version, for the Templates page.
router.get('/templates/manage', asyncRoute(async (req, res) => {
  if (!await requireSuperAdmin(req, res)) return;
  const r = await pool.query(`
    SELECT t.id, t.title, t.is_active, t.needs_review,
      latest.id AS version_id, latest.version_no, latest.content, latest.published_at,
      pub.version_no AS published_version_no, pub.published_at AS last_published_at,
      (SELECT count(*)::int FROM cqi_plans p
        JOIN cqi_template_versions tv ON tv.id = p.template_version_id
        WHERE tv.template_id = t.id) AS plans_count
    FROM cqi_templates t
    JOIN LATERAL (
      SELECT * FROM cqi_template_versions v WHERE v.template_id = t.id
      ORDER BY v.version_no DESC LIMIT 1
    ) latest ON true
    LEFT JOIN LATERAL (
      SELECT * FROM cqi_template_versions v WHERE v.template_id = t.id AND v.published_at IS NOT NULL
      ORDER BY v.version_no DESC LIMIT 1
    ) pub ON true
    ORDER BY t.is_active DESC, t.title`);
  res.json(r.rows.map((row) => {
    const parsed = templateContentSchema.safeParse(row.content);
    const content = parsed.success ? parsed.data : row.content;
    return {
      ...row,
      content,
      draft: !row.published_at,
      counts: templateCounts(row.content),
      publish_problems: parsed.success ? publishProblems(parsed.data) : ['The saved content is not in the expected format. Open and save it again.']
    };
  }));
}));

router.post('/templates', asyncRoute(async (req, res) => {
  if (!await requireSuperAdmin(req, res)) return;
  const p = templateBody.safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: 'Check the template details.', details: p.error.flatten() });
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const t = await c.query(
      'INSERT INTO cqi_templates (title, created_by) VALUES ($1, $2) RETURNING *',
      [p.data.title, req.user.id]
    );
    const v = await c.query(
      `INSERT INTO cqi_template_versions (template_id, version_no, content, published_at)
       VALUES ($1, 1, $2, NULL) RETURNING *`,
      [t.rows[0].id, JSON.stringify(p.data.content)]
    );
    await audit(c, req.user.id, 'cqi.template.created', t.rows[0].id, { title: p.data.title });
    await c.query('COMMIT');
    res.status(201).json({ template: t.rows[0], version: v.rows[0] });
  } catch (err) {
    await c.query('ROLLBACK');
    throw err;
  } finally {
    c.release();
  }
}));

router.put('/templates/:id', asyncRoute(async (req, res) => {
  if (!uuid.safeParse(req.params.id).success) return res.sendStatus(400);
  if (!await requireSuperAdmin(req, res)) return;
  const p = templateBody.safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: 'Check the template details.', details: p.error.flatten() });
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const t = await c.query('SELECT id FROM cqi_templates WHERE id = $1 FOR UPDATE', [req.params.id]);
    if (!t.rowCount) {
      await c.query('ROLLBACK');
      return res.sendStatus(404);
    }
    await c.query('UPDATE cqi_templates SET title = $1 WHERE id = $2', [p.data.title, req.params.id]);
    const latest = await c.query(
      'SELECT * FROM cqi_template_versions WHERE template_id = $1 ORDER BY version_no DESC LIMIT 1',
      [req.params.id]
    );
    let version;
    if (latest.rowCount && !latest.rows[0].published_at) {
      // Still a draft: change it in place.
      version = (await c.query(
        'UPDATE cqi_template_versions SET content = $1 WHERE id = $2 RETURNING *',
        [JSON.stringify(p.data.content), latest.rows[0].id]
      )).rows[0];
    } else {
      // Published: start a new draft version; plans keep the published one.
      version = (await c.query(
        `INSERT INTO cqi_template_versions (template_id, version_no, content, published_at)
         VALUES ($1, $2, $3, NULL) RETURNING *`,
        [req.params.id, (latest.rows[0]?.version_no || 0) + 1, JSON.stringify(p.data.content)]
      )).rows[0];
    }
    await audit(c, req.user.id, 'cqi.template.edited', req.params.id, { version: version.version_no });
    await c.query('COMMIT');
    res.json({ version });
  } catch (err) {
    await c.query('ROLLBACK');
    throw err;
  } finally {
    c.release();
  }
}));

router.post('/templates/:id/publish', asyncRoute(async (req, res) => {
  if (!uuid.safeParse(req.params.id).success) return res.sendStatus(400);
  if (!await requireSuperAdmin(req, res)) return;
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const latest = await c.query(
      `SELECT v.* FROM cqi_template_versions v WHERE v.template_id = $1
       ORDER BY v.version_no DESC LIMIT 1 FOR UPDATE`,
      [req.params.id]
    );
    if (!latest.rowCount) {
      await c.query('ROLLBACK');
      return res.sendStatus(404);
    }
    const version = latest.rows[0];
    if (version.published_at) {
      await c.query('ROLLBACK');
      return res.status(409).json({ error: `Version ${version.version_no} is already published. Edit the template to start a new version.` });
    }
    const parsed = templateContentSchema.safeParse(version.content);
    const problems = parsed.success ? publishProblems(parsed.data) : ['The saved content is not in the expected format.'];
    if (problems.length) {
      await c.query('ROLLBACK');
      return res.status(400).json({ error: 'This template is not ready to publish.', problems });
    }
    await c.query('UPDATE cqi_template_versions SET published_at = now() WHERE id = $1', [version.id]);
    await audit(c, req.user.id, 'cqi.template.published', req.params.id, { version: version.version_no });
    await c.query('COMMIT');
    res.json({ message: `Version ${version.version_no} published. Focal persons can now choose it.`, version_no: version.version_no });
  } catch (err) {
    await c.query('ROLLBACK');
    throw err;
  } finally {
    c.release();
  }
}));

router.patch('/templates/:id', asyncRoute(async (req, res) => {
  if (!uuid.safeParse(req.params.id).success) return res.sendStatus(400);
  if (!await requireSuperAdmin(req, res)) return;
  // Switch a template on or off, or record that the CQI Coordinator has
  // checked its suggested content (needs_review false).
  const p = z.object({
    is_active: z.boolean().optional(),
    needs_review: z.boolean().optional()
  }).refine((b) => b.is_active !== undefined || b.needs_review !== undefined).safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: 'Send is_active or needs_review as true or false.' });
  const r = await pool.query(
    `UPDATE cqi_templates
     SET is_active = coalesce($1, is_active), needs_review = coalesce($2, needs_review)
     WHERE id = $3
     RETURNING id, is_active, needs_review`,
    [p.data.is_active ?? null, p.data.needs_review ?? null, req.params.id]
  );
  if (!r.rowCount) return res.sendStatus(404);
  if (p.data.is_active !== undefined) {
    await audit(pool, req.user.id, p.data.is_active ? 'cqi.template.activated' : 'cqi.template.deactivated', req.params.id);
  }
  if (p.data.needs_review !== undefined) {
    await audit(pool, req.user.id, p.data.needs_review ? 'cqi.template.review_requested' : 'cqi.template.reviewed', req.params.id);
  }
  res.json(r.rows[0]);
}));

export default router;
