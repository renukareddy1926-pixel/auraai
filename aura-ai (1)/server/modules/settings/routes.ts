import { Router, type Response } from 'express';
import { z } from 'zod';
import { getDb, withTransaction } from '../../db/database.ts';
import { writeAuditLog } from '../../lib/audit.ts';
import { requireAuth, type AuthenticatedRequest } from '../../middleware/auth.ts';

const profileSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name must be at least 2 characters').max(100),
  timezone: z.string().trim().min(1).max(64),
});

const preferencesSchema = z.object({
  theme: z.enum(['light', 'dark', 'system']).optional(),
  timezone: z.string().trim().min(1).max(64).optional(),
  emailNotifications: z.boolean().optional(),
  reminderNotifications: z.boolean().optional(),
  aiTone: z.enum(['concise', 'balanced', 'detailed']).optional(),
  aiMemoryEnabled: z.boolean().optional(),
});

export function createSettingsRouter(): Router {
  const router = Router();
  router.use(requireAuth);

  router.get('/', (req: AuthenticatedRequest, res: Response) => {
    const db = getDb();
    const user = db
      .prepare('SELECT id, full_name, email, role, timezone, created_at, updated_at FROM users WHERE id = ?')
      .get(req.user!.id);
    const preferences = db
      .prepare('SELECT * FROM user_preferences WHERE user_id = ?')
      .get(req.user!.id);
    res.json({ user, preferences });
  });

  router.patch('/profile', (req: AuthenticatedRequest, res: Response) => {
    const parsed = profileSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid profile data' });
      return;
    }

    const db = getDb();
    const nowIso = new Date().toISOString();

    withTransaction(db, () => {
      db.prepare('UPDATE users SET full_name = ?, timezone = ?, updated_at = ? WHERE id = ?').run(
        parsed.data.fullName,
        parsed.data.timezone,
        nowIso,
        req.user!.id
      );
      db.prepare('UPDATE user_preferences SET timezone = ?, updated_at = ? WHERE user_id = ?').run(
        parsed.data.timezone,
        nowIso,
        req.user!.id
      );
    });

    writeAuditLog(db, {
      userId: req.user!.id,
      action: 'settings.profile_updated',
      resourceType: 'user',
      resourceId: req.user!.id,
    });

    const user = db
      .prepare('SELECT id, full_name, email, role, timezone FROM users WHERE id = ?')
      .get(req.user!.id) as {
      id: string;
      full_name: string;
      email: string;
      role: string;
      timezone: string;
    };

    res.json({
      user: {
        id: user.id,
        fullName: user.full_name,
        email: user.email,
        role: user.role,
        timezone: user.timezone,
      },
    });
  });

  router.patch('/preferences', (req: AuthenticatedRequest, res: Response) => {
    const parsed = preferencesSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid preferences' });
      return;
    }

    const db = getDb();
    const existing = db
      .prepare('SELECT * FROM user_preferences WHERE user_id = ?')
      .get(req.user!.id) as
      | {
          theme: string;
          timezone: string;
          email_notifications: number;
          reminder_notifications: number;
          ai_tone: string;
          ai_memory_enabled: number;
        }
      | undefined;

    const nowIso = new Date().toISOString();
    const nextTheme = parsed.data.theme ?? existing?.theme ?? 'system';
    const nextTz = parsed.data.timezone ?? existing?.timezone ?? req.user!.timezone ?? 'UTC';
    const nextEmailNotif =
      parsed.data.emailNotifications !== undefined
        ? parsed.data.emailNotifications
          ? 1
          : 0
        : (existing?.email_notifications ?? 1);
    const nextRemNotif =
      parsed.data.reminderNotifications !== undefined
        ? parsed.data.reminderNotifications
          ? 1
          : 0
        : (existing?.reminder_notifications ?? 1);
    const nextTone = parsed.data.aiTone ?? existing?.ai_tone ?? 'balanced';
    const nextMemEnabled =
      parsed.data.aiMemoryEnabled !== undefined
        ? parsed.data.aiMemoryEnabled
          ? 1
          : 0
        : (existing?.ai_memory_enabled ?? 1);

    withTransaction(db, () => {
      db.prepare(
        `INSERT INTO user_preferences (user_id, theme, timezone, email_notifications, reminder_notifications, ai_tone, ai_memory_enabled, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET
           theme = excluded.theme,
           timezone = excluded.timezone,
           email_notifications = excluded.email_notifications,
           reminder_notifications = excluded.reminder_notifications,
           ai_tone = excluded.ai_tone,
           ai_memory_enabled = excluded.ai_memory_enabled,
           updated_at = excluded.updated_at`
      ).run(
        req.user!.id,
        nextTheme,
        nextTz,
        nextEmailNotif,
        nextRemNotif,
        nextTone,
        nextMemEnabled,
        nowIso
      );

      if (parsed.data.timezone) {
        db.prepare('UPDATE users SET timezone = ?, updated_at = ? WHERE id = ?').run(
          nextTz,
          nowIso,
          req.user!.id
        );
      }
    });

    const preferences = db
      .prepare('SELECT * FROM user_preferences WHERE user_id = ?')
      .get(req.user!.id);
    res.json({ preferences });
  });

  return router;
}
