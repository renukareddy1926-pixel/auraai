import { Router, type Response } from 'express';
import { z } from 'zod';
import { getDb } from '../../db/database.ts';
import { generateUuid } from '../../lib/crypto.ts';
import { writeAuditLog } from '../../lib/audit.ts';
import { requireAuth, type AuthenticatedRequest } from '../../middleware/auth.ts';

const memorySchema = z.object({
  category: z.enum(['preference', 'project', 'workflow', 'profile', 'general']).default('general'),
  content: z.string().trim().min(2, 'Memory content is required').max(1000),
  importance: z.number().int().min(1).max(3).default(2),
});

const updateMemorySchema = z.object({
  category: z.enum(['preference', 'project', 'workflow', 'profile', 'general']).optional(),
  content: z.string().trim().min(2).max(1000).optional(),
  importance: z.number().int().min(1).max(3).optional(),
});

export function createMemoryRouter(): Router {
  const router = Router();
  router.use(requireAuth);

  router.get('/', (req: AuthenticatedRequest, res: Response) => {
    const db = getDb();
    const search = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';

    let query = 'SELECT * FROM memories WHERE user_id = ?';
    const params: Array<string> = [req.user!.id];

    if (category && category !== 'all') {
      query += ' AND category = ?';
      params.push(category);
    }
    if (search) {
      query += ' AND content LIKE ?';
      params.push(`%${search}%`);
    }
    query += ' ORDER BY importance DESC, updated_at DESC';

    const memories = db.prepare(query).all(...params);
    res.json({ memories });
  });

  router.post('/', (req: AuthenticatedRequest, res: Response) => {
    const parsed = memorySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid memory data' });
      return;
    }

    const db = getDb();
    const id = generateUuid();
    const nowIso = new Date().toISOString();

    db.prepare(
      `INSERT INTO memories (id, user_id, category, content, importance, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(id, req.user!.id, parsed.data.category, parsed.data.content, parsed.data.importance, nowIso, nowIso);

    writeAuditLog(db, {
      userId: req.user!.id,
      action: 'memory.create',
      resourceType: 'memory',
      resourceId: id,
    });

    const memory = db.prepare('SELECT * FROM memories WHERE id = ? AND user_id = ?').get(id, req.user!.id);
    res.status(201).json({ memory });
  });

  router.patch('/:id', (req: AuthenticatedRequest, res: Response) => {
    const parsed = updateMemorySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid memory update' });
      return;
    }

    const db = getDb();
    const existing = db
      .prepare('SELECT * FROM memories WHERE id = ? AND user_id = ?')
      .get(req.params.id, req.user!.id) as
      | { id: string; category: string; content: string; importance: number }
      | undefined;

    if (!existing) {
      res.status(404).json({ error: 'Memory not found' });
      return;
    }

    const nowIso = new Date().toISOString();
    db.prepare(
      `UPDATE memories
       SET category = ?, content = ?, importance = ?, updated_at = ?
       WHERE id = ? AND user_id = ?`
    ).run(
      parsed.data.category ?? existing.category,
      parsed.data.content ?? existing.content,
      parsed.data.importance ?? existing.importance,
      nowIso,
      req.params.id,
      req.user!.id
    );

    const memory = db.prepare('SELECT * FROM memories WHERE id = ? AND user_id = ?').get(req.params.id, req.user!.id);
    res.json({ memory });
  });

  router.delete('/:id', (req: AuthenticatedRequest, res: Response) => {
    const db = getDb();
    const result = db.prepare('DELETE FROM memories WHERE id = ? AND user_id = ?').run(req.params.id, req.user!.id);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Memory not found' });
      return;
    }
    writeAuditLog(db, {
      userId: req.user!.id,
      action: 'memory.delete',
      resourceType: 'memory',
      resourceId: req.params.id,
    });
    res.json({ message: 'Memory deleted' });
  });

  return router;
}
