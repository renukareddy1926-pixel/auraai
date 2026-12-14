import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { getDb, withTransaction } from '../../db/database.ts';
import {
  generateSecureToken,
  generateUuid,
  hashPassword,
  hashToken,
  timingSafeEqualHex,
  verifyPassword,
} from '../../lib/crypto.ts';
import { sendPasswordResetEmail } from '../../lib/mailer.ts';
import { writeAuditLog } from '../../lib/audit.ts';
import {
  ACCESS_COOKIE_NAME,
  CSRF_COOKIE_NAME,
  REFRESH_COOKIE_NAME,
  authRateLimiter,
  clearAuthCookies,
  getCookieOptions,
  passwordResetRateLimiter,
  requireAuth,
  type AuthenticatedRequest,
} from '../../middleware/auth.ts';

const ACCESS_TTL_MS = 15 * 60 * 1000;
const REFRESH_TTL_SHORT_MS = 7 * 24 * 60 * 60 * 1000;
const REFRESH_TTL_LONG_MS = 30 * 24 * 60 * 60 * 1000;
const RESET_TOKEN_TTL_MS = 15 * 60 * 1000;

export const passwordPolicySchema = z
  .string()
  .min(8, 'Password must be at least 8 characters long')
  .max(128, 'Password must be at most 128 characters long')
  .regex(/[A-Z]/, 'Password must include at least one uppercase letter')
  .regex(/[a-z]/, 'Password must include at least one lowercase letter')
  .regex(/[0-9]/, 'Password must include at least one number')
  .regex(/[^A-Za-z0-9]/, 'Password must include at least one special character');

const registerSchema = z
  .object({
    fullName: z.string().trim().min(2, 'Full name must be at least 2 characters').max(100),
    email: z.string().trim().email('Please enter a valid email address').max(254),
    password: passwordPolicySchema,
    confirmPassword: z.string(),
    timezone: z.string().trim().max(64).optional(),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

const loginSchema = z.object({
  email: z.string().trim().email('Please enter a valid email address'),
  password: z.string().min(1, 'Password is required'),
  rememberMe: z.boolean().optional().default(false),
});

const forgotPasswordSchema = z.object({
  email: z.string().trim().email('Please enter a valid email address'),
});

const resetPasswordSchema = z
  .object({
    token: z.string().trim().min(10, 'Invalid reset token'),
    newPassword: passwordPolicySchema,
    confirmPassword: z.string(),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Current password is required'),
    newPassword: passwordPolicySchema,
    confirmPassword: z.string(),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length > 0) {
    return fwd.split(',')[0].trim();
  }
  return req.ip || 'unknown';
}

function getFrontendBaseUrl(req: Request): string {
  const configured = (process.env.FRONTEND_URL || process.env.APP_URL || '').trim();
  if (configured) {
    return configured.replace(/\/+$/, '');
  }
  const proto = req.headers['x-forwarded-proto'] || req.protocol || 'http';
  const host = (req.headers['x-forwarded-host'] as string | undefined) || req.headers.host || 'localhost:3000';
  return `${String(proto).split(',')[0].trim()}://${host.split(',')[0].trim()}`;
}

function issueSessionCookies(req: Request, res: Response, userId: string, rememberMe: boolean): string {
  const db = getDb();
  const sessionId = generateUuid();
  const familyId = generateUuid();
  const rawAccess = generateSecureToken(32);
  const rawRefresh = generateSecureToken(32);
  const rawCsrf = generateSecureToken(24);
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const refreshTtl = rememberMe ? REFRESH_TTL_LONG_MS : REFRESH_TTL_SHORT_MS;

  db.prepare(
    `INSERT INTO sessions (
      id, user_id, family_id, access_token_hash, refresh_token_hash,
      access_expires_at, refresh_expires_at, remember_me, user_agent, ip_address, created_at, last_used_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    sessionId,
    userId,
    familyId,
    hashToken(rawAccess),
    hashToken(rawRefresh),
    new Date(now + ACCESS_TTL_MS).toISOString(),
    new Date(now + refreshTtl).toISOString(),
    rememberMe ? 1 : 0,
    (req.headers['user-agent'] || '').slice(0, 255),
    getClientIp(req),
    nowIso,
    nowIso
  );

  res.cookie(ACCESS_COOKIE_NAME, rawAccess, getCookieOptions(req, { httpOnly: true, maxAgeMs: ACCESS_TTL_MS }));
  res.cookie(REFRESH_COOKIE_NAME, rawRefresh, getCookieOptions(req, { httpOnly: true, maxAgeMs: refreshTtl }));
  res.cookie(CSRF_COOKIE_NAME, rawCsrf, getCookieOptions(req, { httpOnly: false, maxAgeMs: refreshTtl }));

  return sessionId;
}

export function createAuthRouter(): Router {
  const router = Router();

  router.post('/register', authRateLimiter, async (req: Request, res: Response) => {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Validation failed',
        fieldErrors: parsed.error.flatten().fieldErrors,
      });
      return;
    }

    const { fullName, email, password, timezone } = parsed.data;
    const normalizedEmail = email.toLowerCase();
    const db = getDb();

    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(normalizedEmail) as
      | { id: string }
      | undefined;
    if (existing) {
      res.status(409).json({
        error: 'An account with this email already exists.',
        fieldErrors: { email: ['An account with this email already exists.'] },
      });
      return;
    }

    const passwordHash = await hashPassword(password);
    const userId = generateUuid();
    const nowIso = new Date().toISOString();
    const tz = timezone || 'UTC';

    withTransaction(db, () => {
      db.prepare(
        `INSERT INTO users (id, full_name, email, password_hash, role, timezone, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'user', ?, ?, ?)`
      ).run(userId, fullName, normalizedEmail, passwordHash, tz, nowIso, nowIso);

      db.prepare(
        `INSERT INTO user_preferences (user_id, theme, timezone, email_notifications, reminder_notifications, ai_tone, ai_memory_enabled, updated_at)
         VALUES (?, 'system', ?, 1, 1, 'balanced', 1, ?)`
      ).run(userId, tz, nowIso);
    });

    const sessionId = issueSessionCookies(req, res, userId, false);
    writeAuditLog(db, {
      userId,
      action: 'auth.register',
      resourceType: 'user',
      resourceId: userId,
      metadata: { sessionId },
      ipAddress: getClientIp(req),
    });

    res.status(201).json({
      user: {
        id: userId,
        fullName,
        email: normalizedEmail,
        role: 'user',
        timezone: tz,
      },
    });
  });

  router.post('/login', authRateLimiter, async (req: Request, res: Response) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid credentials format',
        fieldErrors: parsed.error.flatten().fieldErrors,
      });
      return;
    }

    const { email, password, rememberMe } = parsed.data;
    const normalizedEmail = email.toLowerCase();
    const db = getDb();

    const user = db
      .prepare('SELECT id, full_name, email, password_hash, role, timezone FROM users WHERE email = ?')
      .get(normalizedEmail) as
      | {
          id: string;
          full_name: string;
          email: string;
          password_hash: string;
          role: string;
          timezone: string;
        }
      | undefined;

    if (!user || !(await verifyPassword(user.password_hash, password))) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const sessionId = issueSessionCookies(req, res, user.id, Boolean(rememberMe));
    writeAuditLog(db, {
      userId: user.id,
      action: 'auth.login',
      resourceType: 'session',
      resourceId: sessionId,
      ipAddress: getClientIp(req),
    });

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

  router.post('/refresh', (req: Request, res: Response) => {
    const rawRefresh = req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined;
    if (!rawRefresh) {
      clearAuthCookies(req, res);
      res.status(401).json({ error: 'Refresh token missing' });
      return;
    }

    const db = getDb();
    const refreshHash = hashToken(rawRefresh);
    const now = Date.now();
    const nowIso = new Date(now).toISOString();

    const session = db
      .prepare(
        `SELECT s.*, u.full_name, u.email, u.role, u.timezone
         FROM sessions s
         JOIN users u ON u.id = s.user_id
         WHERE s.refresh_token_hash = ?`
      )
      .get(refreshHash) as
      | {
          id: string;
          user_id: string;
          family_id: string;
          refresh_expires_at: string;
          remember_me: number;
          revoked_at: string | null;
          full_name: string;
          email: string;
          role: string;
          timezone: string;
        }
      | undefined;

    if (!session) {
      // Check if this was a previously rotated refresh token (reuse attack detection)
      const reused = db
        .prepare('SELECT family_id, user_id FROM sessions WHERE previous_refresh_hash = ?')
        .get(refreshHash) as { family_id: string; user_id: string } | undefined;

      if (reused) {
        db.prepare('UPDATE sessions SET revoked_at = ? WHERE family_id = ? AND revoked_at IS NULL').run(
          nowIso,
          reused.family_id
        );
        writeAuditLog(db, {
          userId: reused.user_id,
          action: 'auth.refresh_reuse_detected',
          resourceType: 'session_family',
          resourceId: reused.family_id,
          ipAddress: getClientIp(req),
        });
      }

      clearAuthCookies(req, res);
      res.status(401).json({ error: 'Invalid refresh token' });
      return;
    }

    if (session.revoked_at || session.refresh_expires_at <= nowIso) {
      clearAuthCookies(req, res);
      res.status(401).json({ error: 'Refresh token expired or revoked' });
      return;
    }

    const newAccess = generateSecureToken(32);
    const newRefresh = generateSecureToken(32);
    const newCsrf = generateSecureToken(24);
    const refreshTtl = session.remember_me ? REFRESH_TTL_LONG_MS : REFRESH_TTL_SHORT_MS;

    db.prepare(
      `UPDATE sessions
       SET access_token_hash = ?,
           refresh_token_hash = ?,
           previous_refresh_hash = ?,
           access_expires_at = ?,
           refresh_expires_at = ?,
           last_used_at = ?
       WHERE id = ?`
    ).run(
      hashToken(newAccess),
      hashToken(newRefresh),
      refreshHash,
      new Date(now + ACCESS_TTL_MS).toISOString(),
      new Date(now + refreshTtl).toISOString(),
      nowIso,
      session.id
    );

    res.cookie(ACCESS_COOKIE_NAME, newAccess, getCookieOptions(req, { httpOnly: true, maxAgeMs: ACCESS_TTL_MS }));
    res.cookie(REFRESH_COOKIE_NAME, newRefresh, getCookieOptions(req, { httpOnly: true, maxAgeMs: refreshTtl }));
    res.cookie(CSRF_COOKIE_NAME, newCsrf, getCookieOptions(req, { httpOnly: false, maxAgeMs: refreshTtl }));

    res.json({
      user: {
        id: session.user_id,
        fullName: session.full_name,
        email: session.email,
        role: session.role,
        timezone: session.timezone,
      },
    });
  });

  router.post('/logout', (req: Request, res: Response) => {
    const rawAccess = req.cookies?.[ACCESS_COOKIE_NAME] as string | undefined;
    const rawRefresh = req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined;
    const db = getDb();
    const nowIso = new Date().toISOString();

    if (rawAccess) {
      db.prepare('UPDATE sessions SET revoked_at = ? WHERE access_token_hash = ? AND revoked_at IS NULL').run(
        nowIso,
        hashToken(rawAccess)
      );
    }
    if (rawRefresh) {
      db.prepare('UPDATE sessions SET revoked_at = ? WHERE refresh_token_hash = ? AND revoked_at IS NULL').run(
        nowIso,
        hashToken(rawRefresh)
      );
    }

    clearAuthCookies(req, res);
    res.json({ message: 'Logged out successfully' });
  });

  router.get('/me', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const db = getDb();
    const prefs = db
      .prepare(
        `SELECT theme, timezone, email_notifications, reminder_notifications, ai_tone, ai_memory_enabled
         FROM user_preferences WHERE user_id = ?`
      )
      .get(req.user!.id);

    res.json({
      user: req.user,
      preferences: prefs || {
        theme: 'system',
        timezone: req.user!.timezone,
        email_notifications: 1,
        reminder_notifications: 1,
        ai_tone: 'balanced',
        ai_memory_enabled: 1,
      },
    });
  });

  router.get('/sessions', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const db = getDb();
    const nowIso = new Date().toISOString();
    const rows = db
      .prepare(
        `SELECT id, user_agent, ip_address, created_at, last_used_at, refresh_expires_at
         FROM sessions
         WHERE user_id = ? AND revoked_at IS NULL AND refresh_expires_at > ?
         ORDER BY last_used_at DESC`
      )
      .all(req.user!.id, nowIso) as Array<{
      id: string;
      user_agent: string | null;
      ip_address: string | null;
      created_at: string;
      last_used_at: string;
      refresh_expires_at: string;
    }>;

    res.json({
      sessions: rows.map((row) => ({
        ...row,
        isCurrent: row.id === req.sessionId,
      })),
    });
  });

  router.delete('/sessions/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const db = getDb();
    const nowIso = new Date().toISOString();
    const result = db
      .prepare('UPDATE sessions SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL')
      .run(nowIso, req.params.id, req.user!.id);

    if (result.changes === 0) {
      res.status(404).json({ error: 'Session not found' });
      return;
    }

    if (req.params.id === req.sessionId) {
      clearAuthCookies(req, res);
    }

    res.json({ message: 'Session revoked' });
  });

  router.post('/change-password', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const parsed = changePasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Validation failed',
        fieldErrors: parsed.error.flatten().fieldErrors,
      });
      return;
    }

    const db = getDb();
    const userRow = db
      .prepare('SELECT password_hash FROM users WHERE id = ?')
      .get(req.user!.id) as { password_hash: string } | undefined;

    if (!userRow || !(await verifyPassword(userRow.password_hash, parsed.data.currentPassword))) {
      res.status(400).json({
        error: 'Current password is incorrect.',
        fieldErrors: { currentPassword: ['Current password is incorrect.'] },
      });
      return;
    }

    const newHash = await hashPassword(parsed.data.newPassword);
    const nowIso = new Date().toISOString();

    withTransaction(db, () => {
      db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?').run(
        newHash,
        nowIso,
        req.user!.id
      );
      db.prepare(
        'UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND id != ? AND revoked_at IS NULL'
      ).run(nowIso, req.user!.id, req.sessionId || '');
    });

    writeAuditLog(db, {
      userId: req.user!.id,
      action: 'auth.change_password',
      resourceType: 'user',
      resourceId: req.user!.id,
      ipAddress: getClientIp(req),
    });

    res.json({ message: 'Password updated successfully.' });
  });

  router.post('/forgot-password', passwordResetRateLimiter, async (req: Request, res: Response) => {
    const parsed = forgotPasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Please enter a valid email address',
        fieldErrors: parsed.error.flatten().fieldErrors,
      });
      return;
    }

    const genericMessage =
      'If an account exists for that email address, password reset instructions have been sent.';
    const normalizedEmail = parsed.data.email.toLowerCase();
    const db = getDb();

    const user = db
      .prepare('SELECT id, full_name, email FROM users WHERE email = ?')
      .get(normalizedEmail) as { id: string; full_name: string; email: string } | undefined;

    if (!user) {
      res.json({ message: genericMessage });
      return;
    }

    const rawToken = generateSecureToken(32);
    const tokenHash = hashToken(rawToken);
    const now = Date.now();
    const nowIso = new Date(now).toISOString();
    const expiresIso = new Date(now + RESET_TOKEN_TTL_MS).toISOString();
    const tokenId = generateUuid();

    withTransaction(db, () => {
      db.prepare(
        'UPDATE password_reset_tokens SET used_at = ? WHERE user_id = ? AND used_at IS NULL'
      ).run(nowIso, user.id);

      db.prepare(
        `INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at, created_at)
         VALUES (?, ?, ?, ?, ?)`
      ).run(tokenId, user.id, tokenHash, expiresIso, nowIso);
    });

    const baseUrl = getFrontendBaseUrl(req);
    const resetUrl = `${baseUrl}/reset-password?token=${encodeURIComponent(rawToken)}`;

    const mailResult = await sendPasswordResetEmail({
      toEmail: user.email,
      fullName: user.full_name,
      resetUrl,
    });

    writeAuditLog(db, {
      userId: user.id,
      action: 'auth.forgot_password_requested',
      resourceType: 'password_reset_token',
      resourceId: tokenId,
      metadata: { emailDelivered: mailResult.delivered },
      ipAddress: getClientIp(req),
    });

    // Always return the same generic response to prevent account enumeration
    res.json({ message: genericMessage });
  });

  router.get('/reset-password/validate', passwordResetRateLimiter, (req: Request, res: Response) => {
    const rawToken = typeof req.query.token === 'string' ? req.query.token.trim() : '';
    if (!rawToken) {
      res.status(400).json({ valid: false, error: 'Missing password reset token.' });
      return;
    }

    const db = getDb();
    const submittedHash = hashToken(rawToken);
    const nowIso = new Date().toISOString();

    const row = db
      .prepare('SELECT id, token_hash, expires_at, used_at FROM password_reset_tokens WHERE token_hash = ?')
      .get(submittedHash) as
      | { id: string; token_hash: string; expires_at: string; used_at: string | null }
      | undefined;

    if (!row || !timingSafeEqualHex(row.token_hash, submittedHash) || row.used_at || row.expires_at <= nowIso) {
      res.status(400).json({
        valid: false,
        error: 'This password reset link is invalid, expired, or has already been used.',
      });
      return;
    }

    res.json({ valid: true });
  });

  router.post('/reset-password', passwordResetRateLimiter, async (req: Request, res: Response) => {
    const parsed = resetPasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Validation failed',
        fieldErrors: parsed.error.flatten().fieldErrors,
      });
      return;
    }

    const db = getDb();
    const submittedHash = hashToken(parsed.data.token);
    const nowIso = new Date().toISOString();

    const tokenRow = db
      .prepare(
        'SELECT id, user_id, token_hash, expires_at, used_at FROM password_reset_tokens WHERE token_hash = ?'
      )
      .get(submittedHash) as
      | { id: string; user_id: string; token_hash: string; expires_at: string; used_at: string | null }
      | undefined;

    if (
      !tokenRow ||
      !timingSafeEqualHex(tokenRow.token_hash, submittedHash) ||
      tokenRow.used_at !== null ||
      tokenRow.expires_at <= nowIso
    ) {
      res.status(400).json({
        error: 'This password reset link is invalid, expired, or has already been used.',
      });
      return;
    }

    const newHash = await hashPassword(parsed.data.newPassword);

    const updated = withTransaction(db, () => {
      // Atomic check-and-mark to prevent concurrent reuse race conditions
      const markUsed = db
        .prepare(
          'UPDATE password_reset_tokens SET used_at = ? WHERE id = ? AND used_at IS NULL AND expires_at > ?'
        )
        .run(nowIso, tokenRow.id, nowIso);

      if (markUsed.changes !== 1) {
        return false;
      }

      db.prepare('UPDATE password_reset_tokens SET used_at = ? WHERE user_id = ? AND used_at IS NULL').run(
        nowIso,
        tokenRow.user_id
      );

      db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?').run(
        newHash,
        nowIso,
        tokenRow.user_id
      );

      db.prepare('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL').run(
        nowIso,
        tokenRow.user_id
      );

      return true;
    });

    if (!updated) {
      res.status(400).json({
        error: 'This password reset link is invalid, expired, or has already been used.',
      });
      return;
    }

    writeAuditLog(db, {
      userId: tokenRow.user_id,
      action: 'auth.password_reset_completed',
      resourceType: 'user',
      resourceId: tokenRow.user_id,
      ipAddress: getClientIp(req),
    });

    clearAuthCookies(req, res);
    res.json({
      message: 'Your password has been reset successfully. Please log in with your new password.',
    });
  });

  return router;
}
