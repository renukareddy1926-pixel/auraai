import { Router, type Response } from 'express';
import { z } from 'zod';
import { getDb, withTransaction } from '../../db/database.ts';
import { generateUuid } from '../../lib/crypto.ts';
import { writeAuditLog } from '../../lib/audit.ts';
import { requireAuth, type AuthenticatedRequest } from '../../middleware/auth.ts';
import { generateAuraReply, isAiConfigured } from './aiService.ts';

const AURA_WELCOME_MESSAGE =
  "Hey! I'm AURA, your personal AI assistant. How can I help you today?";

const createConversationSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
});

const renameConversationSchema = z.object({
  title: z.string().trim().min(1, 'Title cannot be empty').max(120),
});

const sendMessageSchema = z.object({
  content: z.string().trim().min(1, 'Message cannot be empty').max(8000),
});

export function createChatRouter(): Router {
  const router = Router();
  router.use(requireAuth);

  router.get('/status', (_req: AuthenticatedRequest, res: Response) => {
    res.json(isAiConfigured());
  });

  router.get('/conversations', (req: AuthenticatedRequest, res: Response) => {
    const db = getDb();
    const search = typeof req.query.q === 'string' ? req.query.q.trim() : '';

    let rows;
    if (search) {
      rows = db
        .prepare(
          `SELECT DISTINCT c.*
           FROM conversations c
           LEFT JOIN messages m ON m.conversation_id = c.id
           WHERE c.user_id = ? AND (c.title LIKE ? OR m.content LIKE ?)
           ORDER BY c.updated_at DESC`
        )
        .all(req.user!.id, `%${search}%`, `%${search}%`);
    } else {
      rows = db
        .prepare('SELECT * FROM conversations WHERE user_id = ? ORDER BY updated_at DESC')
        .all(req.user!.id);
    }

    res.json({ conversations: rows });
  });

  router.post('/conversations', (req: AuthenticatedRequest, res: Response) => {
    const parsed = createConversationSchema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid conversation title' });
      return;
    }

    const db = getDb();
    const conversationId = generateUuid();
    const welcomeId = generateUuid();
    const nowIso = new Date().toISOString();
    const title = parsed.data.title || 'New conversation';

    withTransaction(db, () => {
      db.prepare(
        'INSERT INTO conversations (id, user_id, title, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
      ).run(conversationId, req.user!.id, title, nowIso, nowIso);

      db.prepare(
        `INSERT INTO messages (id, conversation_id, user_id, role, content, created_at)
         VALUES (?, ?, ?, 'assistant', ?, ?)`
      ).run(welcomeId, conversationId, req.user!.id, AURA_WELCOME_MESSAGE, nowIso);
    });

    const conversation = db
      .prepare('SELECT * FROM conversations WHERE id = ? AND user_id = ?')
      .get(conversationId, req.user!.id);
    const messages = db
      .prepare('SELECT * FROM messages WHERE conversation_id = ? AND user_id = ? ORDER BY created_at ASC')
      .all(conversationId, req.user!.id);

    res.status(201).json({ conversation, messages });
  });

  router.get('/conversations/:id', (req: AuthenticatedRequest, res: Response) => {
    const db = getDb();
    const conversation = db
      .prepare('SELECT * FROM conversations WHERE id = ? AND user_id = ?')
      .get(req.params.id, req.user!.id);

    if (!conversation) {
      res.status(404).json({ error: 'Conversation not found' });
      return;
    }

    const messages = db
      .prepare('SELECT * FROM messages WHERE conversation_id = ? AND user_id = ? ORDER BY created_at ASC')
      .all(req.params.id, req.user!.id);

    res.json({ conversation, messages });
  });

  router.patch('/conversations/:id', (req: AuthenticatedRequest, res: Response) => {
    const parsed = renameConversationSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid title' });
      return;
    }

    const db = getDb();
    const nowIso = new Date().toISOString();
    const result = db
      .prepare('UPDATE conversations SET title = ?, updated_at = ? WHERE id = ? AND user_id = ?')
      .run(parsed.data.title, nowIso, req.params.id, req.user!.id);

    if (result.changes === 0) {
      res.status(404).json({ error: 'Conversation not found' });
      return;
    }

    const conversation = db
      .prepare('SELECT * FROM conversations WHERE id = ? AND user_id = ?')
      .get(req.params.id, req.user!.id);

    res.json({ conversation });
  });

  router.delete('/conversations/:id', (req: AuthenticatedRequest, res: Response) => {
    const db = getDb();
    const result = db
      .prepare('DELETE FROM conversations WHERE id = ? AND user_id = ?')
      .run(req.params.id, req.user!.id);

    if (result.changes === 0) {
      res.status(404).json({ error: 'Conversation not found' });
      return;
    }

    res.json({ message: 'Conversation deleted' });
  });

  router.post('/conversations/:id/messages/stream', async (req: AuthenticatedRequest, res: Response) => {
    const parsed = sendMessageSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Message cannot be empty' });
      return;
    }

    const aiStatus = isAiConfigured();
    if (!aiStatus.configured) {
      res.status(503).json({
        error: 'AURA AI model is not configured on the server. Set GEMINI_API_KEY or OPENAI_API_KEY.',
      });
      return;
    }

    const db = getDb();
    const conversation = db
      .prepare('SELECT * FROM conversations WHERE id = ? AND user_id = ?')
      .get(req.params.id, req.user!.id) as { id: string; title: string } | undefined;

    if (!conversation) {
      res.status(404).json({ error: 'Conversation not found' });
      return;
    }

    const userMsgId = generateUuid();
    const userNowIso = new Date().toISOString();

    db.prepare(
      `INSERT INTO messages (id, conversation_id, user_id, role, content, created_at)
       VALUES (?, ?, ?, 'user', ?, ?)`
    ).run(userMsgId, conversation.id, req.user!.id, parsed.data.content, userNowIso);

    if (conversation.title === 'New conversation') {
      const autoTitle =
        parsed.data.content.length > 48
          ? `${parsed.data.content.slice(0, 45).trim()}...`
          : parsed.data.content;
      db.prepare('UPDATE conversations SET title = ?, updated_at = ? WHERE id = ? AND user_id = ?').run(
        autoTitle,
        userNowIso,
        conversation.id,
        req.user!.id
      );
    }

    const historyRows = db
      .prepare(
        `SELECT role, content FROM messages
         WHERE conversation_id = ? AND user_id = ? AND role IN ('user', 'assistant')
         ORDER BY created_at ASC LIMIT 30`
      )
      .all(conversation.id, req.user!.id) as Array<{ role: 'user' | 'assistant'; content: string }>;

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    const sendEvent = (event: string, data: unknown) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    try {
      sendEvent('user_message', {
        id: userMsgId,
        conversation_id: conversation.id,
        role: 'user',
        content: parsed.data.content,
        created_at: userNowIso,
      });

      const outcome = await generateAuraReply({
        user: req.user!,
        history: historyRows,
        onDelta: (delta) => {
          sendEvent('delta', { text: delta });
        },
      });

      const assistantMsgId = generateUuid();
      const assistantNowIso = new Date().toISOString();

      db.prepare(
        `INSERT INTO messages (id, conversation_id, user_id, role, content, tool_calls_json, pending_action_json, created_at)
         VALUES (?, ?, ?, 'assistant', ?, ?, ?, ?)`
      ).run(
        assistantMsgId,
        conversation.id,
        req.user!.id,
        outcome.text,
        outcome.toolCalls.length > 0 ? JSON.stringify(outcome.toolCalls) : null,
        outcome.pendingAction ? JSON.stringify(outcome.pendingAction) : null,
        assistantNowIso
      );

      db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ? AND user_id = ?').run(
        assistantNowIso,
        conversation.id,
        req.user!.id
      );

      sendEvent('done', {
        message: {
          id: assistantMsgId,
          conversation_id: conversation.id,
          role: 'assistant',
          content: outcome.text,
          tool_calls_json: outcome.toolCalls.length > 0 ? JSON.stringify(outcome.toolCalls) : null,
          pending_action_json: outcome.pendingAction ? JSON.stringify(outcome.pendingAction) : null,
          created_at: assistantNowIso,
        },
      });
      res.end();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to reach AURA AI service';
      sendEvent('error', { error: message });
      res.end();
    }
  });

  router.post('/conversations/:id/retry', async (req: AuthenticatedRequest, res: Response) => {
    const aiStatus = isAiConfigured();
    if (!aiStatus.configured) {
      res.status(503).json({
        error: 'AURA AI model is not configured on the server.',
      });
      return;
    }

    const db = getDb();
    const conversation = db
      .prepare('SELECT * FROM conversations WHERE id = ? AND user_id = ?')
      .get(req.params.id, req.user!.id);

    if (!conversation) {
      res.status(404).json({ error: 'Conversation not found' });
      return;
    }

    const allMessages = db
      .prepare(
        'SELECT id, role, content, created_at FROM messages WHERE conversation_id = ? AND user_id = ? ORDER BY created_at ASC'
      )
      .all(req.params.id, req.user!.id) as Array<{
      id: string;
      role: 'user' | 'assistant';
      content: string;
      created_at: string;
    }>;

    // Remove trailing assistant message if retrying the last reply
    const last = allMessages[allMessages.length - 1];
    if (last && last.role === 'assistant' && allMessages.length > 1) {
      db.prepare('DELETE FROM messages WHERE id = ? AND user_id = ?').run(last.id, req.user!.id);
      allMessages.pop();
    }

    try {
      const outcome = await generateAuraReply({
        user: req.user!,
        history: allMessages.map((m) => ({ role: m.role, content: m.content })),
      });

      const assistantMsgId = generateUuid();
      const nowIso = new Date().toISOString();
      db.prepare(
        `INSERT INTO messages (id, conversation_id, user_id, role, content, tool_calls_json, pending_action_json, created_at)
         VALUES (?, ?, ?, 'assistant', ?, ?, ?, ?)`
      ).run(
        assistantMsgId,
        req.params.id,
        req.user!.id,
        outcome.text,
        outcome.toolCalls.length > 0 ? JSON.stringify(outcome.toolCalls) : null,
        outcome.pendingAction ? JSON.stringify(outcome.pendingAction) : null,
        nowIso
      );

      const saved = db
        .prepare('SELECT * FROM messages WHERE id = ? AND user_id = ?')
        .get(assistantMsgId, req.user!.id);
      res.json({ message: saved });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to regenerate response',
      });
    }
  });

  router.patch('/conversations/:id/messages/:messageId', async (req: AuthenticatedRequest, res: Response) => {
    const parsed = sendMessageSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Message cannot be empty' });
      return;
    }

    const db = getDb();
    const target = db
      .prepare(
        `SELECT id, role, created_at FROM messages
         WHERE id = ? AND conversation_id = ? AND user_id = ?`
      )
      .get(req.params.messageId, req.params.id, req.user!.id) as
      | { id: string; role: string; created_at: string }
      | undefined;

    if (!target || target.role !== 'user') {
      res.status(404).json({ error: 'User message not found' });
      return;
    }

    // Update this user message and truncate any subsequent messages before regenerating
    withTransaction(db, () => {
      db.prepare('UPDATE messages SET content = ? WHERE id = ? AND user_id = ?').run(
        parsed.data.content,
        target.id,
        req.user!.id
      );
      db.prepare(
        'DELETE FROM messages WHERE conversation_id = ? AND user_id = ? AND created_at > ?'
      ).run(req.params.id, req.user!.id, target.created_at);
    });

    const historyRows = db
      .prepare(
        'SELECT role, content FROM messages WHERE conversation_id = ? AND user_id = ? ORDER BY created_at ASC'
      )
      .all(req.params.id, req.user!.id) as Array<{ role: 'user' | 'assistant'; content: string }>;

    try {
      const outcome = await generateAuraReply({
        user: req.user!,
        history: historyRows,
      });

      const assistantMsgId = generateUuid();
      const nowIso = new Date().toISOString();
      db.prepare(
        `INSERT INTO messages (id, conversation_id, user_id, role, content, tool_calls_json, pending_action_json, created_at)
         VALUES (?, ?, ?, 'assistant', ?, ?, ?, ?)`
      ).run(
        assistantMsgId,
        req.params.id,
        req.user!.id,
        outcome.text,
        outcome.toolCalls.length > 0 ? JSON.stringify(outcome.toolCalls) : null,
        outcome.pendingAction ? JSON.stringify(outcome.pendingAction) : null,
        nowIso
      );

      const messages = db
        .prepare('SELECT * FROM messages WHERE conversation_id = ? AND user_id = ? ORDER BY created_at ASC')
        .all(req.params.id, req.user!.id);

      res.json({ messages });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Failed to regenerate response' });
    }
  });

  router.post('/messages/:messageId/action', (req: AuthenticatedRequest, res: Response) => {
    const decision = req.body?.decision === 'confirm' ? 'confirmed' : 'cancelled';
    const db = getDb();
    const msg = db
      .prepare('SELECT id, pending_action_json FROM messages WHERE id = ? AND user_id = ?')
      .get(req.params.messageId, req.user!.id) as
      | { id: string; pending_action_json: string | null }
      | undefined;

    if (!msg || !msg.pending_action_json) {
      res.status(404).json({ error: 'Pending action not found' });
      return;
    }

    const action = JSON.parse(msg.pending_action_json) as {
      id: string;
      type: string;
      title: string;
      summary: string;
      payload: Record<string, unknown>;
      status: string;
    };

    action.status = decision;
    db.prepare('UPDATE messages SET pending_action_json = ? WHERE id = ? AND user_id = ?').run(
      JSON.stringify(action),
      msg.id,
      req.user!.id
    );

    writeAuditLog(db, {
      userId: req.user!.id,
      action: `automation.action_${decision}`,
      resourceType: action.type,
      resourceId: action.id,
      metadata: { title: action.title },
    });

    res.json({ action });
  });

  return router;
}
