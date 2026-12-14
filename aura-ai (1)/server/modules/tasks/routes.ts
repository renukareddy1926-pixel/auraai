import { Router, type Response } from 'express';
import { z } from 'zod';
import { getDb } from '../../db/database.ts';
import { generateUuid } from '../../lib/crypto.ts';
import { requireAuth, type AuthenticatedRequest } from '../../middleware/auth.ts';

const createTaskSchema = z.object({
  title: z.string().trim().min(1, 'Task title is required').max(200),
  description: z.string().trim().max(2000).optional().default(''),
  priority: z.enum(['low', 'medium', 'high', 'urgent']).optional().default('medium'),
  dueDate: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Due date must be YYYY-MM-DD')
    .nullable()
    .optional()
    .or(z.literal('')),
  dueTime: z
    .string()
    .trim()
    .regex(/^\d{2}:\d{2}$/, 'Due time must be HH:MM')
    .nullable()
    .optional()
    .or(z.literal('')),
  status: z.enum(['todo', 'in_progress', 'completed']).optional().default('todo'),
});

const updateTaskSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  description: z.string().trim().max(2000).optional(),
  priority: z.enum(['low', 'medium', 'high', 'urgent']).optional(),
  dueDate: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional()
    .or(z.literal('')),
  dueTime: z
    .string()
    .trim()
    .regex(/^\d{2}:\d{2}$/)
    .nullable()
    .optional()
    .or(z.literal('')),
  status: z.enum(['todo', 'in_progress', 'completed']).optional(),
});

export function createTasksRouter(): Router {
  const router = Router();
  router.use(requireAuth);

  router.get('/', (req: AuthenticatedRequest, res: Response) => {
    const db = getDb();
    const view = typeof req.query.view === 'string' ? req.query.view : 'all';
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const priority = typeof req.query.priority === 'string' ? req.query.priority : 'all';
    const sort = typeof req.query.sort === 'string' ? req.query.sort : 'due_date';
    const today = new Date().toISOString().slice(0, 10);

    let sql = 'SELECT * FROM tasks WHERE user_id = ?';
    const params: string[] = [req.user!.id];

    if (view === 'today') {
      sql += " AND status != 'completed' AND due_date = ?";
      params.push(today);
    } else if (view === 'upcoming') {
      sql += " AND status != 'completed' AND due_date IS NOT NULL AND due_date >= ?";
      params.push(today);
    } else if (view === 'completed') {
      sql += " AND status = 'completed'";
    }

    if (priority !== 'all' && ['low', 'medium', 'high', 'urgent'].includes(priority)) {
      sql += ' AND priority = ?';
      params.push(priority);
    }

    if (q) {
      sql += ' AND (title LIKE ? OR description LIKE ?)';
      params.push(`%${q}%`, `%${q}%`);
    }

    if (sort === 'priority') {
      sql += ` ORDER BY CASE priority WHEN 'urgent' THEN 1 WHEN 'high' THEN 2 WHEN 'medium' THEN 3 ELSE 4 END ASC, due_date ASC`;
    } else if (sort === 'created_at') {
      sql += ' ORDER BY created_at DESC';
    } else {
      sql += " ORDER BY CASE WHEN status = 'completed' THEN 1 ELSE 0 END ASC, CASE WHEN due_date IS NULL THEN 1 ELSE 0 END ASC, due_date ASC, due_time ASC";
    }

    const tasks = db.prepare(sql).all(...params);
    res.json({ tasks });
  });

  router.post('/', (req: AuthenticatedRequest, res: Response) => {
    const parsed = createTaskSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid task data',
        fieldErrors: parsed.error.flatten().fieldErrors,
      });
      return;
    }

    const db = getDb();
    const id = generateUuid();
    const nowIso = new Date().toISOString();
    const dueDate = parsed.data.dueDate ? parsed.data.dueDate : null;
    const dueTime = parsed.data.dueTime ? parsed.data.dueTime : null;
    const completedAt = parsed.data.status === 'completed' ? nowIso : null;

    db.prepare(
      `INSERT INTO tasks (id, user_id, title, description, priority, due_date, due_time, status, completed_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      req.user!.id,
      parsed.data.title,
      parsed.data.description,
      parsed.data.priority,
      dueDate,
      dueTime,
      parsed.data.status,
      completedAt,
      nowIso,
      nowIso
    );

    const task = db.prepare('SELECT * FROM tasks WHERE id = ? AND user_id = ?').get(id, req.user!.id);
    res.status(201).json({ task });
  });

  router.patch('/:id', (req: AuthenticatedRequest, res: Response) => {
    const parsed = updateTaskSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid task update' });
      return;
    }

    const db = getDb();
    const existing = db
      .prepare('SELECT * FROM tasks WHERE id = ? AND user_id = ?')
      .get(req.params.id, req.user!.id) as
      | {
          id: string;
          title: string;
          description: string;
          priority: string;
          due_date: string | null;
          due_time: string | null;
          status: string;
          completed_at: string | null;
        }
      | undefined;

    if (!existing) {
      res.status(404).json({ error: 'Task not found' });
      return;
    }

    const nowIso = new Date().toISOString();
    const nextStatus = parsed.data.status ?? existing.status;
    let nextCompletedAt = existing.completed_at;
    if (nextStatus === 'completed' && existing.status !== 'completed') {
      nextCompletedAt = nowIso;
    } else if (nextStatus !== 'completed') {
      nextCompletedAt = null;
    }

    const nextDueDate =
      parsed.data.dueDate !== undefined
        ? parsed.data.dueDate === '' || parsed.data.dueDate === null
          ? null
          : parsed.data.dueDate
        : existing.due_date;

    const nextDueTime =
      parsed.data.dueTime !== undefined
        ? parsed.data.dueTime === '' || parsed.data.dueTime === null
          ? null
          : parsed.data.dueTime
        : existing.due_time;

    db.prepare(
      `UPDATE tasks
       SET title = ?, description = ?, priority = ?, due_date = ?, due_time = ?, status = ?, completed_at = ?, updated_at = ?
       WHERE id = ? AND user_id = ?`
    ).run(
      parsed.data.title ?? existing.title,
      parsed.data.description ?? existing.description,
      parsed.data.priority ?? existing.priority,
      nextDueDate,
      nextDueTime,
      nextStatus,
      nextCompletedAt,
      nowIso,
      req.params.id,
      req.user!.id
    );

    const task = db
      .prepare('SELECT * FROM tasks WHERE id = ? AND user_id = ?')
      .get(req.params.id, req.user!.id);
    res.json({ task });
  });

  router.delete('/:id', (req: AuthenticatedRequest, res: Response) => {
    const db = getDb();
    const result = db.prepare('DELETE FROM tasks WHERE id = ? AND user_id = ?').run(req.params.id, req.user!.id);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Task not found' });
      return;
    }
    res.json({ message: 'Task deleted' });
  });

  return router;
}
