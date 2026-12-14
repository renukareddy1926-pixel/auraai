import { Router, type Request, type Response } from 'express';
import { getDb } from '../../db/database.ts';
import { encryptSecret, generateSecureToken, generateUuid } from '../../lib/crypto.ts';
import { getSmtpStatus } from '../../lib/mailer.ts';
import { writeAuditLog } from '../../lib/audit.ts';
import {
  getCookieOptions,
  requireAuth,
  type AuthenticatedRequest,
} from '../../middleware/auth.ts';
import { isAiConfigured } from '../chat/aiService.ts';

const OAUTH_STATE_COOKIE = 'aura_oauth_state';

function isGoogleOAuthConfigured(): boolean {
  return Boolean(process.env.GOOGLE_CLIENT_ID?.trim() && process.env.GOOGLE_CLIENT_SECRET?.trim());
}

function getCallbackUrl(req: Request): string {
  const base = (process.env.APP_URL || process.env.FRONTEND_URL || '').trim().replace(/\/+$/, '');
  if (base) return `${base}/api/integrations/google/callback`;
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'localhost:3000').split(',')[0].trim();
  return `${proto}://${host}/api/integrations/google/callback`;
}

export function createIntegrationsRouter(): Router {
  const router = Router();

  router.get('/', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const db = getDb();
    const accounts = db
      .prepare(
        `SELECT id, provider, account_email, scopes, expires_at, status, created_at, updated_at
         FROM connected_accounts
         WHERE user_id = ?`
      )
      .all(req.user!.id) as Array<{
      id: string;
      provider: string;
      account_email: string | null;
      scopes: string;
      expires_at: string | null;
      status: string;
      created_at: string;
      updated_at: string;
    }>;

    const byProvider = new Map(accounts.map((a) => [a.provider, a]));
    const googleConfigured = isGoogleOAuthConfigured();
    const smtpStatus = getSmtpStatus();
    const aiStatus = isAiConfigured();

    res.json({
      integrations: [
        {
          provider: 'google_calendar',
          name: 'Google Calendar',
          description: 'Sync calendar events and allow AURA to read or schedule meetings with confirmation.',
          configured: googleConfigured,
          requiredEnv: ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'],
          connection: byProvider.get('google_calendar') || null,
        },
        {
          provider: 'gmail',
          name: 'Gmail',
          description: 'Draft and send emails through your Google mailbox after explicit confirmation.',
          configured: googleConfigured,
          requiredEnv: ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'],
          connection: byProvider.get('gmail') || null,
        },
        {
          provider: 'smtp_email',
          name: 'SMTP Email Delivery',
          description: 'Transactional password reset and alert delivery via configured SMTP server or Mailpit.',
          configured: smtpStatus.configured,
          requiredEnv: ['SMTP_HOST', 'SMTP_PORT', 'SMTP_FROM_EMAIL'],
          details: smtpStatus.configured ? `${smtpStatus.host}:${smtpStatus.port}` : null,
          connection: smtpStatus.configured
            ? {
                id: 'system-smtp',
                provider: 'smtp_email',
                account_email: smtpStatus.fromEmail,
                scopes: 'transactional_mail',
                status: 'configured',
              }
            : null,
        },
        {
          provider: 'aura_ai_engine',
          name: 'AURA Language Model',
          description: 'Server-side AI model provider powering AURA chat, streaming, and tool automation.',
          configured: aiStatus.configured,
          requiredEnv: ['GEMINI_API_KEY'],
          details: aiStatus.configured ? `${aiStatus.provider} (${aiStatus.model})` : null,
          connection: aiStatus.configured
            ? {
                id: 'system-ai',
                provider: 'aura_ai_engine',
                account_email: aiStatus.model,
                scopes: 'chat,tools,streaming',
                status: 'configured',
              }
            : null,
        },
      ],
    });
  });

  router.get('/google/connect', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    if (!isGoogleOAuthConfigured()) {
      res.status(503).json({
        error: 'Google OAuth is not configured. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET on the server.',
      });
      return;
    }

    const provider = req.query.provider === 'gmail' ? 'gmail' : 'google_calendar';
    const scope =
      provider === 'gmail'
        ? 'openid email profile https://www.googleapis.com/auth/gmail.compose'
        : 'openid email profile https://www.googleapis.com/auth/calendar.events';

    const stateNonce = generateSecureToken(24);
    const statePayload = JSON.stringify({
      nonce: stateNonce,
      userId: req.user!.id,
      provider,
    });

    res.cookie(
      OAUTH_STATE_COOKIE,
      encryptSecret(statePayload),
      getCookieOptions(req, { httpOnly: true, maxAgeMs: 10 * 60 * 1000 })
    );

    const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    authUrl.searchParams.set('client_id', process.env.GOOGLE_CLIENT_ID!);
    authUrl.searchParams.set('redirect_uri', getCallbackUrl(req));
    authUrl.searchParams.set('response_type', 'code');
    authUrl.searchParams.set('scope', scope);
    authUrl.searchParams.set('access_type', 'offline');
    authUrl.searchParams.set('prompt', 'consent');
    authUrl.searchParams.set('state', stateNonce);

    res.json({ authorizationUrl: authUrl.toString() });
  });

  router.get('/google/callback', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    if (!isGoogleOAuthConfigured()) {
      res.status(503).send('Google OAuth is not configured.');
      return;
    }

    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    const encryptedState = req.cookies?.[OAUTH_STATE_COOKIE] as string | undefined;

    if (!code || !state || !encryptedState) {
      res.status(400).send('Invalid OAuth callback parameters.');
      return;
    }

    const { decryptSecret } = await import('../../lib/crypto.ts');
    const decrypted = decryptSecret(encryptedState);
    if (!decrypted) {
      res.status(400).send('Expired or invalid OAuth state.');
      return;
    }

    const parsedState = JSON.parse(decrypted) as {
      nonce: string;
      userId: string;
      provider: string;
    };

    if (parsedState.nonce !== state || parsedState.userId !== req.user!.id) {
      res.status(403).send('OAuth state validation failed.');
      return;
    }

    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: process.env.GOOGLE_CLIENT_ID!,
        client_secret: process.env.GOOGLE_CLIENT_SECRET!,
        redirect_uri: getCallbackUrl(req),
        grant_type: 'authorization_code',
      }),
    });

    if (!tokenRes.ok) {
      res.status(502).send('Failed to exchange authorization code.');
      return;
    }

    const tokens = (await tokenRes.json()) as {
      access_token: string;
      refresh_token?: string;
      expires_in?: number;
      scope?: string;
    };

    let accountEmail: string | null = null;
    try {
      const profileRes = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
        headers: { Authorization: `Bearer ${tokens.access_token}` },
      });
      if (profileRes.ok) {
        const profile = (await profileRes.json()) as { email?: string };
        accountEmail = profile.email || null;
      }
    } catch {
      // Optional email lookup
    }

    const db = getDb();
    const nowIso = new Date().toISOString();
    const expiresAt = tokens.expires_in
      ? new Date(Date.now() + tokens.expires_in * 1000).toISOString()
      : null;

    db.prepare(
      `INSERT INTO connected_accounts (
         id, user_id, provider, account_email, scopes, encrypted_access_token, encrypted_refresh_token, expires_at, status, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'connected', ?, ?)
       ON CONFLICT(user_id, provider) DO UPDATE SET
         account_email = excluded.account_email,
         scopes = excluded.scopes,
         encrypted_access_token = excluded.encrypted_access_token,
         encrypted_refresh_token = COALESCE(excluded.encrypted_refresh_token, connected_accounts.encrypted_refresh_token),
         expires_at = excluded.expires_at,
         status = 'connected',
         updated_at = excluded.updated_at`
    ).run(
      generateUuid(),
      req.user!.id,
      parsedState.provider,
      accountEmail,
      tokens.scope || '',
      encryptSecret(tokens.access_token),
      tokens.refresh_token ? encryptSecret(tokens.refresh_token) : null,
      expiresAt,
      nowIso,
      nowIso
    );

    writeAuditLog(db, {
      userId: req.user!.id,
      action: 'integration.connected',
      resourceType: 'connected_account',
      resourceId: parsedState.provider,
    });

    res.clearCookie(OAUTH_STATE_COOKIE, { path: '/' });
    res.redirect('/integrations?connected=1');
  });

  router.delete('/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const db = getDb();
    const result = db
      .prepare('DELETE FROM connected_accounts WHERE id = ? AND user_id = ?')
      .run(req.params.id, req.user!.id);

    if (result.changes === 0) {
      res.status(404).json({ error: 'Connected account not found' });
      return;
    }

    writeAuditLog(db, {
      userId: req.user!.id,
      action: 'integration.disconnected',
      resourceType: 'connected_account',
      resourceId: req.params.id,
    });

    res.json({ message: 'Integration disconnected' });
  });

  return router;
}
