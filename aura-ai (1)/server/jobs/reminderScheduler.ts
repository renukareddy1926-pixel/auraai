import { getDb, withTransaction } from '../db/database.ts';
import { generateUuid } from '../lib/crypto.ts';

function computeNextRecurrence(currentIso: string, recurrence: string): string {
  const date = new Date(currentIso);
  if (recurrence === 'daily') {
    date.setUTCDate(date.getUTCDate() + 1);
  } else if (recurrence === 'weekly') {
    date.setUTCDate(date.getUTCDate() + 7);
  } else if (recurrence === 'monthly') {
    date.setUTCMonth(date.getUTCMonth() + 1);
  }
  return date.toISOString();
}

export function processDueReminders(referenceTime = new Date()): number {
  const db = getDb();
  const nowIso = referenceTime.toISOString();

  const dueReminders = db
    .prepare(
      `SELECT r.id, r.user_id, r.title, r.description, r.remind_at, r.recurrence,
              COALESCE(p.reminder_notifications, 1) AS reminder_notifications
       FROM reminders r
       LEFT JOIN user_preferences p ON p.user_id = r.user_id
       WHERE r.is_active = 1 AND r.remind_at <= ? AND (r.triggered_at IS NULL OR r.recurrence != 'none')`
    )
    .all(nowIso) as Array<{
    id: string;
    user_id: string;
    title: string;
    description: string;
    remind_at: string;
    recurrence: string;
    reminder_notifications: number;
  }>;

  let dispatchedCount = 0;

  for (const rem of dueReminders) {
    const dispatched = withTransaction(db, () => {
      if (rem.recurrence === 'none') {
        const update = db
          .prepare(
            `UPDATE reminders
             SET triggered_at = ?, last_triggered_at = ?, is_active = 0, updated_at = ?
             WHERE id = ? AND triggered_at IS NULL AND is_active = 1`
          )
          .run(nowIso, nowIso, nowIso, rem.id);
        if (update.changes !== 1) return false;
      } else {
        let nextAt = computeNextRecurrence(rem.remind_at, rem.recurrence);
        // If multiple intervals were missed while offline, advance to the next future slot
        while (nextAt <= nowIso) {
          nextAt = computeNextRecurrence(nextAt, rem.recurrence);
        }
        const update = db
          .prepare(
            `UPDATE reminders
             SET remind_at = ?, last_triggered_at = ?, updated_at = ?
             WHERE id = ? AND remind_at = ? AND is_active = 1`
          )
          .run(nextAt, nowIso, nowIso, rem.id, rem.remind_at);
        if (update.changes !== 1) return false;
      }

      if (rem.reminder_notifications === 1) {
        db.prepare(
          `INSERT INTO notifications (id, user_id, reminder_id, title, message, type, is_read, created_at)
           VALUES (?, ?, ?, ?, ?, 'reminder', 0, ?)`
        ).run(
          generateUuid(),
          rem.user_id,
          rem.id,
          rem.title,
          rem.description || `Scheduled reminder: ${rem.title}`,
          nowIso
        );
      }
      return true;
    });

    if (dispatched) {
      dispatchedCount++;
    }
  }

  return dispatchedCount;
}

let schedulerTimer: NodeJS.Timeout | null = null;

export function startReminderScheduler(intervalMs = 15000): void {
  if (schedulerTimer) return;
  try {
    processDueReminders();
  } catch (err) {
    console.error('[scheduler] Initial reminder pass error:', err instanceof Error ? err.message : err);
  }
  schedulerTimer = setInterval(() => {
    try {
      processDueReminders();
    } catch (err) {
      console.error('[scheduler] Reminder pass error:', err instanceof Error ? err.message : err);
    }
  }, intervalMs);
  schedulerTimer.unref();
}

export function stopReminderScheduler(): void {
  if (schedulerTimer) {
    clearInterval(schedulerTimer);
    schedulerTimer = null;
  }
}
