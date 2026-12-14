import { Router, type Response } from 'express';
import { getDb } from '../../db/database.ts';
import { requireAuth, type AuthenticatedRequest } from '../../middleware/auth.ts';

export function createDashboardRouter(): Router {
  const router = Router();
  router.use(requireAuth);

  router.get('/', (req: AuthenticatedRequest, res: Response) => {
    const db = getDb();
    const userId = req.user!.id;
    const todayStr = new Date().toISOString().slice(0, 10);
    const todayStart = `${todayStr}T00:00:00.000Z`;
    const todayEnd = `${todayStr}T23:59:59.999Z`;

    const openTasksCount = (
      db
        .prepare("SELECT COUNT(*) as c FROM tasks WHERE user_id = ? AND status != 'completed'")
        .get(userId) as { c: number }
    ).c;

    const completedTasksCount = (
      db
        .prepare("SELECT COUNT(*) as c FROM tasks WHERE user_id = ? AND status = 'completed'")
        .get(userId) as { c: number }
    ).c;

    const overdueTasksCount = (
      db
        .prepare(
          "SELECT COUNT(*) as c FROM tasks WHERE user_id = ? AND status != 'completed' AND due_date IS NOT NULL AND due_date < ?"
        )
        .get(userId, todayStr) as { c: number }
    ).c;

    const activeRemindersCount = (
      db
        .prepare('SELECT COUNT(*) as c FROM reminders WHERE user_id = ? AND is_active = 1')
        .get(userId) as { c: number }
    ).c;

    const notesCount = (
      db.prepare('SELECT COUNT(*) as c FROM notes WHERE user_id = ?').get(userId) as { c: number }
    ).c;

    const memoriesCount = (
      db.prepare('SELECT COUNT(*) as c FROM memories WHERE user_id = ?').get(userId) as { c: number }
    ).c;

    const tasksPreview = db
      .prepare(
        `SELECT * FROM tasks
         WHERE user_id = ? AND status != 'completed'
         ORDER BY CASE WHEN due_date IS NULL THEN 1 ELSE 0 END ASC, due_date ASC, created_at DESC
         LIMIT 6`
      )
      .all(userId);

    const upcomingReminders = db
      .prepare(
        `SELECT * FROM reminders
         WHERE user_id = ? AND is_active = 1
         ORDER BY remind_at ASC
         LIMIT 5`
      )
      .all(userId);

    const todaysEvents = db
      .prepare(
        `SELECT * FROM calendar_events
         WHERE user_id = ? AND end_time >= ? AND start_time <= ?
         ORDER BY start_time ASC
         LIMIT 6`
      )
      .all(userId, todayStart, todayEnd);

    const recentConversations = db
      .prepare(
        `SELECT * FROM conversations
         WHERE user_id = ?
         ORDER BY updated_at DESC
         LIMIT 5`
      )
      .all(userId);

    // Real 7-day productivity summary derived exclusively from user's persisted tasks
    const days: Array<{ date: string; label: string; completed: number; created: number }> = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setUTCDate(d.getUTCDate() - i);
      const isoDay = d.toISOString().slice(0, 10);
      const label = d.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });

      const completedOnDay = (
        db
          .prepare(
            "SELECT COUNT(*) as c FROM tasks WHERE user_id = ? AND completed_at LIKE ?"
          )
          .get(userId, `${isoDay}%`) as { c: number }
      ).c;

      const createdOnDay = (
        db
          .prepare('SELECT COUNT(*) as c FROM tasks WHERE user_id = ? AND created_at LIKE ?')
          .get(userId, `${isoDay}%`) as { c: number }
      ).c;

      days.push({
        date: isoDay,
        label,
        completed: completedOnDay,
        created: createdOnDay,
      });
    }

    res.json({
      summary: {
        openTasks: openTasksCount,
        completedTasks: completedTasksCount,
        overdueTasks: overdueTasksCount,
        activeReminders: activeRemindersCount,
        notesCount,
        memoriesCount,
      },
      tasksPreview,
      upcomingReminders,
      todaysEvents,
      recentConversations,
      productivitySeries: days,
    });
  });

  return router;
}
