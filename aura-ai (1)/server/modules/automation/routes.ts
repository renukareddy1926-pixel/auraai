import { Router, type Response } from 'express';
import { z } from 'zod';
import { getDb } from '../../db/database.ts';
import { generateUuid } from '../../lib/crypto.ts';
import { writeAuditLog } from '../../lib/audit.ts';
import { requireAuth, type AuthenticatedRequest } from '../../middleware/auth.ts';

const ruleSchema = z.object({
  name: z.string().trim().min(2).max(120),
  triggerType: z.enum(['task_overdue', 'daily_digest', 'reminder_created', 'chat_command']),
  actionType: z.enum(['create_notification', 'create_task', 'summarize_tasks']),
  config: z.record(z.string(), z.unknown()).optional().default({}),
  isEnabled: z.boolean().optional().default(true),
});

export function createAutomationRouter(): Router {
  const router = Router();
  router.use(requireAuth);

  router.get('/rules', (req: AuthenticatedRequest, res: Response) => {
    const db = getDb();
    const rules = db
      .prepare('SELECT * FROM automation_rules WHERE user_id = ? ORDER BY created_at DESC')
      .all(req.user!.id);
    const auditLogs = db
      .prepare(
        `SELECT id, action, resource_type, resource_id, metadata_json, created_at
         FROM audit_logs
         WHERE user_id = ? AND action LIKE 'automation.%'
         ORDER BY created_at DESC LIMIT 25`
      )
      .all(req.user!.id);

    res.json({ rules, auditLogs });
  });

  router.post('/rules', (req: AuthenticatedRequest, res: Response) => {
    const parsed = ruleSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid automation rule' });
      return;
    }

    const db = getDb();
    const id = generateUuid();
    const nowIso = new Date().toISOString();

    db.prepare(
      `INSERT INTO automation_rules (id, user_id, name, trigger_type, action_type, config_json, is_enabled, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      req.user!.id,
      parsed.data.name,
      parsed.data.triggerType,
      parsed.data.actionType,
      JSON.stringify(parsed.data.config),
      parsed.data.isEnabled ? 1 : 0,
      nowIso,
      nowIso
    );

    writeAuditLog(db, {
      userId: req.user!.id,
      action: 'automation.rule_created',
      resourceType: 'automation_rule',
      resourceId: id,
    });

    const rule = db
      .prepare('SELECT * FROM automation_rules WHERE id = ? AND user_id = ?')
      .get(id, req.user!.id);
    res.status(201).json({ rule });
  });

  router.patch('/rules/:id', (req: AuthenticatedRequest, res: Response) => {
    const db = getDb();
    const existing = db
      .prepare('SELECT * FROM automation_rules WHERE id = ? AND user_id = ?')
      .get(req.params.id, req.user!.id) as { id: string; is_enabled: number; name: string } | undefined;

    if (!existing) {
      res.status(404).json({ error: 'Automation rule not found' });
      return;
    }

    const nextEnabled =
      typeof req.body?.isEnabled === 'boolean' ? (req.body.isEnabled ? 1 : 0) : existing.is_enabled;
    const nextName =
      typeof req.body?.name === 'string' && req.body.name.trim().length >= 2
        ? req.body.name.trim()
        : existing.name;

    db.prepare(
      'UPDATE automation_rules SET name = ?, is_enabled = ?, updated_at = ? WHERE id = ? AND user_id = ?'
    ).run(nextName, nextEnabled, new Date().toISOString(), req.params.id, req.user!.id);

    const rule = db
      .prepare('SELECT * FROM automation_rules WHERE id = ? AND user_id = ?')
      .get(req.params.id, req.user!.id);
    res.json({ rule });
  });

  router.delete('/rules/:id', (req: AuthenticatedRequest, res: Response) => {
    const db = getDb();
    const result = db
      .prepare('DELETE FROM automation_rules WHERE id = ? AND user_id = ?')
      .run(req.params.id, req.user!.id);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Automation rule not found' });
      return;
    }
    res.json({ message: 'Automation rule deleted' });
  });

  return router;
}
