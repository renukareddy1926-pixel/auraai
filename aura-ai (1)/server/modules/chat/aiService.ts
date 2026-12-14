import {
  GoogleGenAI,
  Type,
  type Content,
  type FunctionDeclaration,
} from '@google/genai';
import { getDb } from '../../db/database.ts';
import { generateUuid } from '../../lib/crypto.ts';
import { writeAuditLog } from '../../lib/audit.ts';
import type { AuthenticatedUser } from '../../middleware/auth.ts';

export interface ExecutedToolResult {
  name: string;
  args: Record<string, unknown>;
  result: Record<string, unknown>;
}

export interface PendingConfirmationAction {
  id: string;
  type: 'email_draft' | 'delete_resource';
  title: string;
  summary: string;
  payload: Record<string, unknown>;
  status: 'pending' | 'confirmed' | 'cancelled';
}

export interface AuraResponseOutcome {
  text: string;
  toolCalls: ExecutedToolResult[];
  pendingAction: PendingConfirmationAction | null;
}

const auraFunctionDeclarations: FunctionDeclaration[] = [
  {
    name: 'create_task',
    description: 'Create a new personal task for the authenticated user.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING, description: 'Clear short task title' },
        description: { type: Type.STRING, description: 'Optional detailed notes' },
        priority: {
          type: Type.STRING,
          description: 'Task priority: low, medium, high, or urgent',
        },
        dueDate: {
          type: Type.STRING,
          description: 'Optional due date in YYYY-MM-DD format',
        },
        dueTime: {
          type: Type.STRING,
          description: 'Optional due time in HH:MM 24h format',
        },
      },
      required: ['title'],
    },
  },
  {
    name: 'list_tasks',
    description: 'List tasks owned by the authenticated user.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        filter: {
          type: Type.STRING,
          description: 'One of: all, today, upcoming, completed',
        },
      },
    },
  },
  {
    name: 'create_reminder',
    description: 'Schedule a reminder notification for the user at an ISO date/time.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING, description: 'Reminder title' },
        description: { type: Type.STRING, description: 'Optional reminder details' },
        remindAt: {
          type: Type.STRING,
          description: 'ISO 8601 datetime string (e.g. 2026-12-14T15:30:00Z)',
        },
        recurrence: {
          type: Type.STRING,
          description: 'One of: none, daily, weekly, monthly',
        },
      },
      required: ['title', 'remindAt'],
    },
  },
  {
    name: 'schedule_event',
    description: 'Create a calendar event for the authenticated user.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING, description: 'Event title' },
        description: { type: Type.STRING, description: 'Optional description' },
        startTime: { type: Type.STRING, description: 'ISO 8601 start datetime' },
        endTime: { type: Type.STRING, description: 'ISO 8601 end datetime' },
        location: { type: Type.STRING, description: 'Optional meeting location or link' },
      },
      required: ['title', 'startTime', 'endTime'],
    },
  },
  {
    name: 'search_notes',
    description: 'Search the authenticated user notes by keyword to answer or summarize.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: { type: Type.STRING, description: 'Search keywords or topic' },
      },
      required: ['query'],
    },
  },
  {
    name: 'save_memory',
    description:
      'Save a non-sensitive user preference, ongoing project, or workflow detail to long-term memory. Never store passwords, secrets, or sensitive credentials, and never call if the user asked not to remember.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        category: {
          type: Type.STRING,
          description: 'One of: preference, project, workflow, profile, general',
        },
        content: {
          type: Type.STRING,
          description: 'Concise factual statement to remember about the user',
        },
      },
      required: ['category', 'content'],
    },
  },
  {
    name: 'stage_email_draft',
    description:
      'Prepare an email draft for user review and explicit confirmation. Never sends automatically.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        to: { type: Type.STRING, description: 'Recipient email address' },
        subject: { type: Type.STRING, description: 'Email subject line' },
        body: { type: Type.STRING, description: 'Email body text' },
      },
      required: ['to', 'subject', 'body'],
    },
  },
];

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export function isAiConfigured(): { configured: boolean; provider: string; model: string } {
  const provider = (process.env.AI_PROVIDER || 'gemini').toLowerCase();
  if (provider === 'openai' && process.env.OPENAI_API_KEY?.trim()) {
    return {
      configured: true,
      provider: 'openai',
      model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
    };
  }
  if (process.env.GEMINI_API_KEY?.trim()) {
    return {
      configured: true,
      provider: 'gemini',
      model: process.env.GEMINI_MODEL || 'gemini-4-hydrogen',
    };
  }
  if (process.env.OPENAI_API_KEY?.trim()) {
    return {
      configured: true,
      provider: 'openai',
      model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
    };
  }
  return { configured: false, provider: 'none', model: 'unconfigured' };
}

function buildUserContextPrompt(user: AuthenticatedUser, latestUserQuery: string): string {
  const db = getDb();
  const prefs = db
    .prepare('SELECT timezone, ai_tone, ai_memory_enabled FROM user_preferences WHERE user_id = ?')
    .get(user.id) as { timezone: string; ai_tone: string; ai_memory_enabled: number } | undefined;

  const tone = prefs?.ai_tone || 'balanced';
  const memoryEnabled = prefs ? prefs.ai_memory_enabled === 1 : true;
  const tz = prefs?.timezone || user.timezone || 'UTC';

  let memoriesBlock = 'Long-term memory is currently disabled by user preference.';
  if (memoryEnabled) {
    const memories = db
      .prepare('SELECT category, content FROM memories WHERE user_id = ? ORDER BY importance DESC, updated_at DESC LIMIT 20')
      .all(user.id) as Array<{ category: string; content: string }>;
    if (memories.length > 0) {
      memoriesBlock = memories.map((m) => `- [${m.category}] ${m.content}`).join('\n');
    } else {
      memoriesBlock = 'No saved memories yet.';
    }
  }

  // Retrieve only relevant notes if the user mentions notes/summarize/knowledge or matching keywords
  const terms = latestUserQuery
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length >= 4)
    .slice(0, 4);

  let notesBlock = '';
  if (terms.length > 0) {
    const allNotes = db
      .prepare('SELECT title, content, folder FROM notes WHERE user_id = ? ORDER BY is_pinned DESC, updated_at DESC LIMIT 15')
      .all(user.id) as Array<{ title: string; content: string; folder: string }>;

    const matched = allNotes.filter((n) => {
      const hay = `${n.title} ${n.content} ${n.folder}`.toLowerCase();
      return terms.some((t) => hay.includes(t)) || /note|notes|summar/.test(latestUserQuery.toLowerCase());
    });

    if (matched.length > 0) {
      notesBlock =
        '\nRelevant user notes (private to this user):\n' +
        matched
          .slice(0, 5)
          .map((n) => `• ${n.title} (${n.folder}): ${n.content.slice(0, 350)}`)
          .join('\n');
    }
  }

  const openTasksCount = (
    db
      .prepare("SELECT COUNT(*) as c FROM tasks WHERE user_id = ? AND status != 'completed'")
      .get(user.id) as { c: number }
  ).c;

  const toneInstruction =
    tone === 'concise'
      ? 'Keep responses brief, crisp, and direct.'
      : tone === 'detailed'
        ? 'Provide thorough explanations, clear structure, and actionable steps.'
        : 'Be clear, warm, practical, and well-structured.';

  return [
    `You are AURA, the personal AI assistant inside the AURA AI productivity platform.`,
    `User: ${user.fullName} (timezone: ${tz}, open tasks: ${openTasksCount}).`,
    `Current UTC time: ${new Date().toISOString()}.`,
    toneInstruction,
    `Rules:`,
    `1. Only act on data belonging to this user. You have tools to create tasks, list tasks, create reminders, schedule calendar events, search notes, save non-sensitive memories, and stage email drafts.`,
    `2. Always ask for explicit confirmation before sending emails or deleting data; use stage_email_draft for email requests.`,
    `3. Respect requests NOT to remember specific information; never store passwords, API keys, or sensitive personal secrets in memory.`,
    `4. Never claim to have performed an action unless the tool call actually succeeded.`,
    ``,
    `User-specific saved memories:`,
    memoriesBlock,
    notesBlock,
  ]
    .filter(Boolean)
    .join('\n');
}

function executeAuraTool(
  user: AuthenticatedUser,
  name: string,
  rawArgs: Record<string, unknown>
): { result: Record<string, unknown>; pendingAction?: PendingConfirmationAction } {
  const db = getDb();
  const nowIso = new Date().toISOString();

  if (name === 'create_task') {
    const title = String(rawArgs.title || '').trim();
    if (!title) return { result: { error: 'Task title is required' } };
    const priority = ['low', 'medium', 'high', 'urgent'].includes(String(rawArgs.priority))
      ? String(rawArgs.priority)
      : 'medium';
    const dueDate = rawArgs.dueDate ? String(rawArgs.dueDate).slice(0, 10) : null;
    const dueTime = rawArgs.dueTime ? String(rawArgs.dueTime).slice(0, 5) : null;
    const description = String(rawArgs.description || '').slice(0, 2000);
    const id = generateUuid();

    db.prepare(
      `INSERT INTO tasks (id, user_id, title, description, priority, due_date, due_time, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'todo', ?, ?)`
    ).run(id, user.id, title.slice(0, 200), description, priority, dueDate, dueTime, nowIso, nowIso);

    writeAuditLog(db, {
      userId: user.id,
      action: 'automation.create_task',
      resourceType: 'task',
      resourceId: id,
      metadata: { title, priority, dueDate },
    });

    return { result: { ok: true, task: { id, title, priority, dueDate, dueTime, status: 'todo' } } };
  }

  if (name === 'list_tasks') {
    const filter = String(rawArgs.filter || 'all');
    const today = new Date().toISOString().slice(0, 10);
    let sql = 'SELECT id, title, priority, due_date, due_time, status FROM tasks WHERE user_id = ?';
    const params: string[] = [user.id];

    if (filter === 'completed') {
      sql += " AND status = 'completed'";
    } else if (filter === 'today') {
      sql += " AND status != 'completed' AND due_date = ?";
      params.push(today);
    } else if (filter === 'upcoming') {
      sql += " AND status != 'completed' AND due_date >= ?";
      params.push(today);
    }
    sql += ' ORDER BY due_date ASC, created_at DESC LIMIT 20';

    const tasks = db.prepare(sql).all(...params);
    return { result: { ok: true, count: tasks.length, tasks } };
  }

  if (name === 'create_reminder') {
    const title = String(rawArgs.title || '').trim();
    const remindAtRaw = String(rawArgs.remindAt || '').trim();
    const parsedDate = new Date(remindAtRaw);
    if (!title || Number.isNaN(parsedDate.getTime())) {
      return { result: { error: 'Valid title and ISO remindAt datetime are required' } };
    }
    const recurrence = ['none', 'daily', 'weekly', 'monthly'].includes(String(rawArgs.recurrence))
      ? String(rawArgs.recurrence)
      : 'none';
    const id = generateUuid();
    db.prepare(
      `INSERT INTO reminders (id, user_id, title, description, remind_at, recurrence, timezone, is_active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
    ).run(
      id,
      user.id,
      title.slice(0, 200),
      String(rawArgs.description || '').slice(0, 1000),
      parsedDate.toISOString(),
      recurrence,
      user.timezone || 'UTC',
      nowIso,
      nowIso
    );

    writeAuditLog(db, {
      userId: user.id,
      action: 'automation.create_reminder',
      resourceType: 'reminder',
      resourceId: id,
      metadata: { title, remindAt: parsedDate.toISOString(), recurrence },
    });

    return {
      result: {
        ok: true,
        reminder: { id, title, remindAt: parsedDate.toISOString(), recurrence },
      },
    };
  }

  if (name === 'schedule_event') {
    const title = String(rawArgs.title || '').trim();
    const start = new Date(String(rawArgs.startTime || ''));
    const end = new Date(String(rawArgs.endTime || ''));
    if (!title || Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      return { result: { error: 'Valid title, startTime, and endTime are required' } };
    }
    const id = generateUuid();
    db.prepare(
      `INSERT INTO calendar_events (id, user_id, title, description, start_time, end_time, timezone, location, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      user.id,
      title.slice(0, 200),
      String(rawArgs.description || '').slice(0, 2000),
      start.toISOString(),
      end.toISOString(),
      user.timezone || 'UTC',
      String(rawArgs.location || '').slice(0, 255),
      nowIso,
      nowIso
    );

    writeAuditLog(db, {
      userId: user.id,
      action: 'automation.schedule_event',
      resourceType: 'calendar_event',
      resourceId: id,
      metadata: { title, startTime: start.toISOString(), endTime: end.toISOString() },
    });

    return {
      result: {
        ok: true,
        event: { id, title, startTime: start.toISOString(), endTime: end.toISOString() },
      },
    };
  }

  if (name === 'search_notes') {
    const query = String(rawArgs.query || '').trim();
    const notes = db
      .prepare(
        `SELECT id, title, content, folder, updated_at FROM notes
         WHERE user_id = ? AND (title LIKE ? OR content LIKE ? OR folder LIKE ?)
         ORDER BY is_pinned DESC, updated_at DESC LIMIT 8`
      )
      .all(user.id, `%${query}%`, `%${query}%`, `%${query}%`);
    return { result: { ok: true, notes } };
  }

  if (name === 'save_memory') {
    const prefs = db
      .prepare('SELECT ai_memory_enabled FROM user_preferences WHERE user_id = ?')
      .get(user.id) as { ai_memory_enabled: number } | undefined;

    if (prefs && prefs.ai_memory_enabled === 0) {
      return { result: { error: 'User has disabled AI memory in settings.' } };
    }

    const content = String(rawArgs.content || '').trim();
    if (!content) return { result: { error: 'Memory content cannot be empty' } };
    const category = ['preference', 'project', 'workflow', 'profile', 'general'].includes(
      String(rawArgs.category)
    )
      ? String(rawArgs.category)
      : 'general';
    const id = generateUuid();
    db.prepare(
      `INSERT INTO memories (id, user_id, category, content, importance, created_at, updated_at)
       VALUES (?, ?, ?, ?, 2, ?, ?)`
    ).run(id, user.id, category, content.slice(0, 1000), nowIso, nowIso);

    writeAuditLog(db, {
      userId: user.id,
      action: 'automation.save_memory',
      resourceType: 'memory',
      resourceId: id,
    });

    return { result: { ok: true, memory: { id, category, content } } };
  }

  if (name === 'stage_email_draft') {
    const to = String(rawArgs.to || '').trim();
    const subject = String(rawArgs.subject || '').trim();
    const body = String(rawArgs.body || '').trim();
    const pendingAction: PendingConfirmationAction = {
      id: generateUuid(),
      type: 'email_draft',
      title: `Email draft to ${to || 'recipient'}`,
      summary: `Subject: ${subject}`,
      payload: { to, subject, body },
      status: 'pending',
    };
    writeAuditLog(db, {
      userId: user.id,
      action: 'automation.stage_email_draft',
      resourceType: 'email_draft',
      resourceId: pendingAction.id,
    });
    return {
      result: {
        ok: true,
        stagedForConfirmation: true,
        message: 'Email draft staged for user review and explicit confirmation before sending.',
      },
      pendingAction,
    };
  }

  return { result: { error: `Unknown tool: ${name}` } };
}

export async function generateAuraReply(params: {
  user: AuthenticatedUser;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  onDelta?: (chunk: string) => void;
}): Promise<AuraResponseOutcome> {
  const aiStatus = isAiConfigured();
  if (!aiStatus.configured) {
    throw new Error(
      'AI provider is not configured. Set GEMINI_API_KEY or OPENAI_API_KEY in the server environment.'
    );
  }

  const latestUserMessage = params.history[params.history.length - 1]?.content || '';
  const systemInstruction = buildUserContextPrompt(params.user, latestUserMessage);

  if (aiStatus.provider === 'openai') {
    const baseUrl = (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '');
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
      },
      body: JSON.stringify({
        model: aiStatus.model,
        messages: [
          { role: 'system', content: systemInstruction },
          ...params.history.map((m) => ({ role: m.role, content: m.content })),
        ],
      }),
    });
    if (!res.ok) {
      const errBody = await res.text();
      throw new Error(`OpenAI API error (${res.status}): ${errBody.slice(0, 200)}`);
    }
    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const text = json.choices?.[0]?.message?.content || '';
    if (params.onDelta && text) params.onDelta(text);
    return { text, toolCalls: [], pendingAction: null };
  }

  const ai = getGeminiClient();
  if (!ai) {
    throw new Error('GEMINI_API_KEY is missing.');
  }

  const contents: Content[] = params.history.map((msg) => ({
    role: msg.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: msg.content }],
  }));

  const executedTools: ExecutedToolResult[] = [];
  let pendingAction: PendingConfirmationAction | null = null;
  let currentContents: Content[] = [...contents];

  // Up to 3 tool-calling rounds before streaming final prose response
  for (let round = 0; round < 3; round++) {
    const response = await ai.models.generateContent({
      model: aiStatus.model,
      contents: currentContents,
      config: {
        systemInstruction,
        tools: [{ functionDeclarations: auraFunctionDeclarations }],
      },
    });

    const fnCalls = response.functionCalls;
    const modelContent = response.candidates?.[0]?.content;

    if (!fnCalls || fnCalls.length === 0) {
      const finalText = (response.text || '').trim();
      if (params.onDelta && finalText) {
        // Emit progressive chunks smoothly so the client receives clean SSE streaming frames
        const step = 24;
        for (let i = 0; i < finalText.length; i += step) {
          params.onDelta(finalText.slice(i, i + step));
        }
      }
      return {
        text: finalText,
        toolCalls: executedTools,
        pendingAction,
      };
    }

    if (modelContent) {
      currentContents.push(modelContent);
    }

    const responseParts = fnCalls.map((fc) => {
      const args = (fc.args || {}) as Record<string, unknown>;
      const outcome = executeAuraTool(params.user, fc.name || '', args);
      executedTools.push({
        name: fc.name || 'unknown',
        args,
        result: outcome.result,
      });
      if (outcome.pendingAction) {
        pendingAction = outcome.pendingAction;
      }
      return {
        functionResponse: {
          id: fc.id,
          name: fc.name || '',
          response: outcome.result,
        },
      };
    });

    currentContents.push({
      role: 'user',
      parts: responseParts,
    });
  }

  // Final streaming generation after tool loop
  const stream = await ai.models.generateContentStream({
    model: aiStatus.model,
    contents: currentContents,
    config: {
      systemInstruction,
    },
  });

  let fullText = '';
  for await (const chunk of stream) {
    const delta = chunk.text || '';
    if (delta) {
      fullText += delta;
      if (params.onDelta) params.onDelta(delta);
    }
  }

  return {
    text: fullText.trim(),
    toolCalls: executedTools,
    pendingAction,
  };
}
