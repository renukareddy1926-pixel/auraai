import express, { type NextFunction, type Request, type Response } from 'express';
import cookieParser from 'cookie-parser';
import { getDb } from './db/database.ts';
import { getSmtpStatus } from './lib/mailer.ts';
import { requireCsrf } from './middleware/auth.ts';
import { createAuthRouter } from './modules/auth/routes.ts';
import { isAiConfigured } from './modules/chat/aiService.ts';
import { createChatRouter } from './modules/chat/routes.ts';
import { createMemoryRouter } from './modules/memory/routes.ts';
import { createTasksRouter } from './modules/tasks/routes.ts';
import { createRemindersRouter } from './modules/reminders/routes.ts';
import { createNotificationsRouter } from './modules/notifications/routes.ts';
import { createCalendarRouter } from './modules/calendar/routes.ts';
import { createNotesRouter } from './modules/notes/routes.ts';
import { createIntegrationsRouter } from './modules/integrations/routes.ts';
import { createAutomationRouter } from './modules/automation/routes.ts';
import { createSettingsRouter } from './modules/settings/routes.ts';
import { createDashboardRouter } from './modules/dashboard/routes.ts';

export function createApiApp(): express.Express {
  const app = express();
  app.set('trust proxy', 1);

  // Initialize database & run pending migrations at startup
  getDb();

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  app.get('/api/health', (_req, res) => {
    const ai = isAiConfigured();
    const smtp = getSmtpStatus();
    res.json({
      status: 'ok',
      aiConfigured: ai.configured,
      aiProvider: ai.provider,
      aiModel: ai.model,
      smtpConfigured: smtp.configured,
    });
  });

  app.use('/api', requireCsrf);

  app.use('/api/auth', createAuthRouter());
  app.use('/api/chat', createChatRouter());
  app.use('/api/memories', createMemoryRouter());
  app.use('/api/tasks', createTasksRouter());
  app.use('/api/reminders', createRemindersRouter());
  app.use('/api/notifications', createNotificationsRouter());
  app.use('/api/calendar', createCalendarRouter());
  app.use('/api/notes', createNotesRouter());
  app.use('/api/integrations', createIntegrationsRouter());
  app.use('/api/automation', createAutomationRouter());
  app.use('/api/settings', createSettingsRouter());
  app.use('/api/dashboard', createDashboardRouter());

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found' });
  });

  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    console.error('[api] Unhandled error:', err.message);
    res.status(500).json({ error: 'An unexpected server error occurred.' });
  });

  return app;
}
