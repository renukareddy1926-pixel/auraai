import { Router, type Response } from 'express';
import { z } from 'zod';
import { getDb } from '../../db/database.ts';
import { generateUuid } from '../../lib/crypto.ts';
import { requireAuth, type AuthenticatedRequest } from '../../middleware/auth.ts';

const noteSchema = z.object({
  title: z.string().trim().min(1, 'Note title is required').max(200),
  content: z.string().max(50000).optional().default(''),
  folder: z.string().trim().min(1).max(64).optional().default('General'),
  isPinned: z.boolean().optional().default(false),
});

const updateNoteSchema = noteSchema.partial();

export function createNotesRouter(): Router {
  const router = Router();
  router.use(requireAuth);

  router.get('/', (req: AuthenticatedRequest, res: Response) => {
    const db = getDb();
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const folder = typeof req.query.folder === 'string' ? req.query.folder.trim() : '';

    let sql = 'SELECT * FROM notes WHERE user_id = ?';
    const params: string[] = [req.user!.id];

    if (folder && folder !== 'All') {
      sql += ' AND folder = ?';
      params.push(folder);
    }
    if (q) {
      sql += ' AND (title LIKE ? OR content LIKE ? OR folder LIKE ?)';
      params.push(`%${q}%`, `%${q}%`, `%${q}%`);
    }
    sql += ' ORDER BY is_pinned DESC, updated_at DESC';

    const notes = db.prepare(sql).all(...params);
    const folders = db
      .prepare('SELECT DISTINCT folder FROM notes WHERE user_id = ? ORDER BY folder ASC')
      .all(req.user!.id) as Array<{ folder: string }>;

    res.json({ notes, folders: folders.map((f) => f.folder) });
  });

  router.post('/', (req: AuthenticatedRequest, res: Response) => {
    const parsed = noteSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid note data' });
      return;
    }

    const db = getDb();
    const id = generateUuid();
    const nowIso = new Date().toISOString();

    db.prepare(
      `INSERT INTO notes (id, user_id, title, content, folder, is_pinned, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      req.user!.id,
      parsed.data.title,
      parsed.data.content,
      parsed.data.folder,
      parsed.data.isPinned ? 1 : 0,
      nowIso,
      nowIso
    );

    const note = db.prepare('SELECT * FROM notes WHERE id = ? AND user_id = ?').get(id, req.user!.id);
    res.status(201).json({ note });
  });

  router.patch('/:id', (req: AuthenticatedRequest, res: Response) => {
    const parsed = updateNoteSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid note update' });
      return;
    }

    const db = getDb();
    const existing = db
      .prepare('SELECT * FROM notes WHERE id = ? AND user_id = ?')
      .get(req.params.id, req.user!.id) as
      | {
          id: string;
          title: string;
          content: string;
          folder: string;
          is_pinned: number;
        }
      | undefined;

    if (!existing) {
      res.status(404).json({ error: 'Note not found' });
      return;
    }

    db.prepare(
      `UPDATE notes
       SET title = ?, content = ?, folder = ?, is_pinned = ?, updated_at = ?
       WHERE id = ? AND user_id = ?`
    ).run(
      parsed.data.title ?? existing.title,
      parsed.data.content ?? existing.content,
      parsed.data.folder ?? existing.folder,
      parsed.data.isPinned !== undefined ? (parsed.data.isPinned ? 1 : 0) : existing.is_pinned,
      new Date().toISOString(),
      req.params.id,
      req.user!.id
    );

    const note = db.prepare('SELECT * FROM notes WHERE id = ? AND user_id = ?').get(req.params.id, req.user!.id);
    res.json({ note });
  });

  router.delete('/:id', (req: AuthenticatedRequest, res: Response) => {
    const db = getDb();
    const result = db.prepare('DELETE FROM notes WHERE id = ? AND user_id = ?').run(req.params.id, req.user!.id);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Note not found' });
      return;
    }
    res.json({ message: 'Note deleted' });
  });

  return router;
}
