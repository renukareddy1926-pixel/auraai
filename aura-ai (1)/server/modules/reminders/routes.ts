import { Router, type Response } from 'express';
import { z } from 'zod';
import { getDb } from '../../db/database.ts';
import { generateUuid } from '../../lib/crypto.ts';
import { requireAuth, type AuthenticatedRequest } from '../../middleware/auth.ts';

const reminderSchema = z.object({
  title: z.string().trim().min(1, 'Title is required').max(200),
  description: z.string().trim().max(1000).optional().default(''),
  remindAt: z.string().refine((v) => !Number.isNaN(new Date(v).getTime()), 'Invalid reminder date/time'),
  recurrence: z.enum(['none', 'daily', 'weekly', 'monthly']).optional().default('none'),
  timezone: z.string().trim().max(64).optional(),
});

const updateReminderSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  description: z.string().trim().max(1000).optional(),
  remindAt: z.string().refine((v) => !Number.isNaN(new Date(v).getTime())).optional(),
  recurrence: z.enum(['none', 'daily', 'weekly', 'monthly']).optional(),
  timezone: z.string().trim().max(64).optional(),
  isActive: z.boolean().optional(),
});

export function createRemindersRouter(): Router {
  const router = Router();
  router.use(requireAuth);

  router.get('/', (req: AuthenticatedRequest, res: Response) => {
    const db = getDb();
    const reminders = db
      .prepare('SELECT * FROM reminders WHERE user_id = ? ORDER BY is_active DESC, remind_at ASC')
      .all(req.user!.id);
    res.json({ reminders });
  });

  router.post('/', (req: AuthenticatedRequest, res: Response) => {
    const parsed = reminderSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid reminder data' });
      return;
    }

    const db = getDb();
    const id = generateUuid();
    const nowIso = new Date().toISOString();
    const remindAtIso = new Date(parsed.data.remindAt).toISOString();

    db.prepare(
      `INSERT INTO reminders (id, user_id, title, description, remind_at, recurrence, timezone, is_active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
    ).run(
      id,
      req.user!.id,
      parsed.data.title,
      parsed.data.description,
      remindAtIso,
      parsed.data.recurrence,
      parsed.data.timezone || req.user!.timezone || 'UTC',
      nowIso,
      nowIso
    );

    const reminder = db
      .prepare('SELECT * FROM reminders WHERE id = ? AND user_id = ?')
      .get(id, req.user!.id);
    res.status(201).json({ reminder });
  });

  router.patch('/:id', (req: AuthenticatedRequest, res: Response) => {
    const parsed = updateReminderSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid reminder update' });
      return;
    }

    const db = getDb();
    const existing = db
      .prepare('SELECT * FROM reminders WHERE id = ? AND user_id = ?')
      .get(req.params.id, req.user!.id) as
      | {
          id: string;
          title: string;
          description: string;
          remind_at: string;
          recurrence: string;
          timezone: string;
          is_active: number;
          triggered_at: string | null;
        }
      | undefined;

    if (!existing) {
      res.status(404).json({ error: 'Reminder not found' });
      return;
    }

    const nextRemindAt = parsed.data.remindAt
      ? new Date(parsed.data.remindAt).toISOString()
      : existing.remind_at;
    const resetTrigger = parsed.data.remindAt && nextRemindAt > new Date().toISOString();
    const nextIsActive =
      parsed.data.isActive !== undefined
        ? parsed.data.isActive
          ? 1
          : 0
        : resetTrigger
          ? 1
          : existing.is_active;

    db.prepare(
      `UPDATE reminders
       SET title = ?, description = ?, remind_at = ?, recurrence = ?, timezone = ?, is_active = ?,
           triggered_at = ?, updated_at = ?
       WHERE id = ? AND user_id = ?`
    ).run(
      parsed.data.title ?? existing.title,
      parsed.data.description ?? existing.description,
      nextRemindAt,
      parsed.data.recurrence ?? existing.recurrence,
      parsed.data.timezone ?? existing.timezone,
      nextIsActive,
      resetTrigger ? null : existing.triggered_at,
      new Date().toISOString(),
      req.params.id,
      req.user!.id
    );

    const reminder = db
      .prepare('SELECT * FROM reminders WHERE id = ? AND user_id = ?')
      .get(req.params.id, req.user!.id);
    res.json({ reminder });
  });

  router.delete('/:id', (req: AuthenticatedRequest, res: Response) => {
    const db = getDb();
    const result = db
      .prepare('DELETE FROM reminders WHERE id = ? AND user_id = ?')
      .run(req.params.id, req.user!.id);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Reminder not found' });
      return;
    }
    res.json({ message: 'Reminder deleted' });
  });

  return router;
}
