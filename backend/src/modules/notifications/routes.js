// In-app notifications for the signed-in user: the bell in the header.
// Each person sees and changes only their own notifications.
import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../../config/db.js';
import { requireAuth } from '../../middleware/auth.js';
import { asyncRoute } from '../shared/scope.js';

const router = Router();
router.use(requireAuth);

// Older notifications were written with addresses that have since moved.
const MOVED = { '/admin/registrations': '/users?tab=pending', '/registrations': '/users?tab=pending', '/login': '/' };

// Only addresses inside the app are passed on, never another site.
export function safeLink(path) {
  if (typeof path !== 'string' || !path.startsWith('/') || path.startsWith('//') || path.includes('\\')) return '/';
  return MOVED[path] ?? path;
}

const listQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(30),
  unread: z.enum(['true', 'false']).optional()
});

router.get('/', asyncRoute(async (req, res) => {
  const p = listQuery.safeParse(req.query);
  if (!p.success) return res.status(400).json({ error: 'Invalid list options' });
  const onlyUnread = p.data.unread === 'true';
  const rows = await pool.query(
    `SELECT id, event_code, title, body, link_path, read_at, created_at
       FROM notifications
      WHERE user_id = $1 AND ($2::boolean = false OR read_at IS NULL)
      ORDER BY created_at DESC, id DESC
      LIMIT $3`,
    [req.user.id, onlyUnread, p.data.limit]);
  const unread = await pool.query(
    'SELECT count(*)::int AS n FROM notifications WHERE user_id = $1 AND read_at IS NULL', [req.user.id]);
  res.json({
    notifications: rows.rows.map((n) => ({ ...n, link_path: safeLink(n.link_path) })),
    unread: unread.rows[0].n
  });
}));

// Just the number, for the badge on the bell.
router.get('/unread-count', asyncRoute(async (req, res) => {
  const r = await pool.query(
    'SELECT count(*)::int AS n FROM notifications WHERE user_id = $1 AND read_at IS NULL', [req.user.id]);
  res.json({ unread: r.rows[0].n });
}));

router.post('/read-all', asyncRoute(async (req, res) => {
  const r = await pool.query(
    'UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL', [req.user.id]);
  res.json({ marked: r.rowCount, unread: 0 });
}));

router.post('/:id/read', asyncRoute(async (req, res) => {
  if (!z.string().uuid().safeParse(req.params.id).success) return res.status(400).json({ error: 'Invalid notification ID' });
  const r = await pool.query(
    `UPDATE notifications SET read_at = coalesce(read_at, now())
      WHERE id = $1 AND user_id = $2 RETURNING id`, [req.params.id, req.user.id]);
  if (!r.rowCount) return res.status(404).json({ error: 'Notification not found' });
  const unread = await pool.query(
    'SELECT count(*)::int AS n FROM notifications WHERE user_id = $1 AND read_at IS NULL', [req.user.id]);
  res.json({ unread: unread.rows[0].n });
}));

export default router;
