import { Router, type Response } from 'express';
import { z } from 'zod';
import { getDb } from '../../db/database.ts';
import { generateUuid } from '../../lib/crypto.ts';
import { requireAuth, type AuthenticatedRequest } from '../../middleware/auth.ts';

const eventSchema = z.object({
  title: z.string().trim().min(1, 'Event title is required').max(200),
  description: z.string().trim().max(2000).optional().default(''),
  startTime: z.string().refine((v) => !Number.isNaN(new Date(v).getTime()), 'Invalid start time'),
  endTime: z.string().refine((v) => !Number.isNaN(new Date(v).getTime()), 'Invalid end time'),
  timezone: z.string().trim().max(64).optional(),
  location: z.string().trim().max(255).optional().default(''),
  taskId: z.string().uuid().nullable().optional(),
});

const updateEventSchema = eventSchema.partial();

export function createCalendarRouter(): Router {
  const router = Router();
  router.use(requireAuth);

  router.get('/', (req: AuthenticatedRequest, res: Response) => {
    const db = getDb();
    const start = typeof req.query.start === 'string' ? req.query.start : null;
    const end = typeof req.query.end === 'string' ? req.query.end : null;

    let sql = `
      SELECT e.*, t.title AS linked_task_title, t.status AS linked_task_status
      FROM calendar_events e
      LEFT JOIN tasks t ON t.id = e.task_id AND t.user_id = e.user_id
      WHERE e.user_id = ?
    `;
    const params: string[] = [req.user!.id];

    if (start) {
      sql += ' AND e.end_time >= ?';
      params.push(start);
    }
    if (end) {
      sql += ' AND e.start_time <= ?';
      params.push(end);
    }
    sql += ' ORDER BY e.start_time ASC';

    const events = db.prepare(sql).all(...params);
    res.json({ events });
  });

  router.post('/', (req: AuthenticatedRequest, res: Response) => {
    const parsed = eventSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid event data' });
      return;
    }

    const start = new Date(parsed.data.startTime);
    const end = new Date(parsed.data.endTime);
    if (end <= start) {
      res.status(400).json({ error: 'End time must be after start time' });
      return;
    }

    const db = getDb();
    if (parsed.data.taskId) {
      const task = db
        .prepare('SELECT id FROM tasks WHERE id = ? AND user_id = ?')
        .get(parsed.data.taskId, req.user!.id);
      if (!task) {
        res.status(404).json({ error: 'Linked task not found' });
        return;
      }
    }

    const id = generateUuid();
    const nowIso = new Date().toISOString();

    db.prepare(
      `INSERT INTO calendar_events (id, user_id, task_id, title, description, start_time, end_time, timezone, location, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      req.user!.id,
      parsed.data.taskId ?? null,
      parsed.data.title,
      parsed.data.description,
      start.toISOString(),
      end.toISOString(),
      parsed.data.timezone || req.user!.timezone || 'UTC',
      parsed.data.location,
      nowIso,
      nowIso
    );

    const event = db
      .prepare('SELECT * FROM calendar_events WHERE id = ? AND user_id = ?')
      .get(id, req.user!.id);
    res.status(201).json({ event });
  });

  router.patch('/:id', (req: AuthenticatedRequest, res: Response) => {
    const parsed = updateEventSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid event update' });
      return;
    }

    const db = getDb();
    const existing = db
      .prepare('SELECT * FROM calendar_events WHERE id = ? AND user_id = ?')
      .get(req.params.id, req.user!.id) as
      | {
          id: string;
          task_id: string | null;
          title: string;
          description: string;
          start_time: string;
          end_time: string;
          timezone: string;
          location: string;
        }
      | undefined;

    if (!existing) {
      res.status(404).json({ error: 'Calendar event not found' });
      return;
    }

    const nextStart = parsed.data.startTime
      ? new Date(parsed.data.startTime).toISOString()
      : existing.start_time;
    const nextEnd = parsed.data.endTime
      ? new Date(parsed.data.endTime).toISOString()
      : existing.end_time;

    if (new Date(nextEnd) <= new Date(nextStart)) {
      res.status(400).json({ error: 'End time must be after start time' });
      return;
    }

    if (parsed.data.taskId) {
      const task = db
        .prepare('SELECT id FROM tasks WHERE id = ? AND user_id = ?')
        .get(parsed.data.taskId, req.user!.id);
      if (!task) {
        res.status(404).json({ error: 'Linked task not found' });
        return;
      }
    }

    db.prepare(
      `UPDATE calendar_events
       SET task_id = ?, title = ?, description = ?, start_time = ?, end_time = ?, timezone = ?, location = ?, updated_at = ?
       WHERE id = ? AND user_id = ?`
    ).run(
      parsed.data.taskId !== undefined ? parsed.data.taskId : existing.task_id,
      parsed.data.title ?? existing.title,
      parsed.data.description ?? existing.description,
      nextStart,
      nextEnd,
      parsed.data.timezone ?? existing.timezone,
      parsed.data.location ?? existing.location,
      new Date().toISOString(),
      req.params.id,
      req.user!.id
    );

    const event = db
      .prepare('SELECT * FROM calendar_events WHERE id = ? AND user_id = ?')
      .get(req.params.id, req.user!.id);
    res.json({ event });
  });

  router.delete('/:id', (req: AuthenticatedRequest, res: Response) => {
    const db = getDb();
    const result = db
      .prepare('DELETE FROM calendar_events WHERE id = ? AND user_id = ?')
      .run(req.params.id, req.user!.id);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Calendar event not found' });
      return;
    }
    res.json({ message: 'Calendar event deleted' });
  });

  return router;
}
