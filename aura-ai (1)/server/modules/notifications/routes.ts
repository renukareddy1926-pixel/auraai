import { Router, type Response } from 'express';
import { getDb } from '../../db/database.ts';
import { requireAuth, type AuthenticatedRequest } from '../../middleware/auth.ts';

export function createNotificationsRouter(): Router {
  const router = Router();
  router.use(requireAuth);

  router.get('/', (req: AuthenticatedRequest, res: Response) => {
    const db = getDb();
    const notifications = db
      .prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 50')
      .all(req.user!.id);
    const unreadRow = db
      .prepare('SELECT COUNT(*) as count FROM notifications WHERE user_id = ? AND is_read = 0')
      .get(req.user!.id) as { count: number };
    res.json({ notifications, unreadCount: unreadRow.count });
  });

  router.post('/:id/read', (req: AuthenticatedRequest, res: Response) => {
    const db = getDb();
    const result = db
      .prepare('UPDATE notifications SET is_read = 1, read_at = ? WHERE id = ? AND user_id = ?')
      .run(new Date().toISOString(), req.params.id, req.user!.id);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Notification not found' });
      return;
    }
    res.json({ message: 'Marked as read' });
  });

  router.post('/read-all', (req: AuthenticatedRequest, res: Response) => {
    const db = getDb();
    db.prepare('UPDATE notifications SET is_read = 1, read_at = ? WHERE user_id = ? AND is_read = 0').run(
      new Date().toISOString(),
      req.user!.id
    );
    res.json({ message: 'All notifications marked as read' });
  });

  router.delete('/:id', (req: AuthenticatedRequest, res: Response) => {
    const db = getDb();
    const result = db
      .prepare('DELETE FROM notifications WHERE id = ? AND user_id = ?')
      .run(req.params.id, req.user!.id);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Notification not found' });
      return;
    }
    res.json({ message: 'Notification deleted' });
  });

  return router;
}
