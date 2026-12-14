import type { Request, Response, NextFunction } from 'express';
import { rateLimit } from 'express-rate-limit';
import { getDb } from '../db/database.ts';
import { hashToken } from '../lib/crypto.ts';

export interface AuthenticatedUser {
  id: string;
  fullName: string;
  email: string;
  role: string;
  timezone: string;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
  sessionId?: string;
}

export const ACCESS_COOKIE_NAME = 'aura_access_token';
export const REFRESH_COOKIE_NAME = 'aura_refresh_token';
export const CSRF_COOKIE_NAME = 'aura_csrf_token';

export function isHttpsRequest(req: Request): boolean {
  if (req.secure) return true;
  const proto = req.headers['x-forwarded-proto'];
  if (typeof proto === 'string') {
    return proto.split(',')[0].trim().toLowerCase() === 'https';
  }
  return false;
}

export function getCookieOptions(req: Request, opts: { httpOnly: boolean; maxAgeMs: number }) {
  const https = isHttpsRequest(req);
  return {
    httpOnly: opts.httpOnly,
    secure: https,
    sameSite: https ? ('none' as const) : ('lax' as const),
    ...(https ? { partitioned: true } : {}),
    path: '/',
    maxAge: opts.maxAgeMs,
  };
}

export function clearAuthCookies(req: Request, res: Response): void {
  const https = isHttpsRequest(req);
  const base = {
    secure: https,
    sameSite: https ? ('none' as const) : ('lax' as const),
    ...(https ? { partitioned: true } : {}),
    path: '/',
  };
  res.clearCookie(ACCESS_COOKIE_NAME, { ...base, httpOnly: true });
  res.clearCookie(REFRESH_COOKIE_NAME, { ...base, httpOnly: true });
  res.clearCookie(CSRF_COOKIE_NAME, { ...base, httpOnly: false });
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const rawToken = req.cookies?.[ACCESS_COOKIE_NAME] as string | undefined;
  if (!rawToken) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }

  const db = getDb();
  const tokenHash = hashToken(rawToken);
  const nowIso = new Date().toISOString();

  const row = db
    .prepare(
      `SELECT s.id AS session_id, s.access_expires_at, s.revoked_at,
              u.id, u.full_name, u.email, u.role, u.timezone
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.access_token_hash = ?`
    )
    .get(tokenHash) as
    | {
        session_id: string;
        access_expires_at: string;
        revoked_at: string | null;
        id: string;
        full_name: string;
        email: string;
        role: string;
        timezone: string;
      }
    | undefined;

  if (!row || row.revoked_at || row.access_expires_at <= nowIso) {
    res.status(401).json({ error: 'Session expired or invalid' });
    return;
  }

  db.prepare('UPDATE sessions SET last_used_at = ? WHERE id = ?').run(nowIso, row.session_id);

  req.user = {
    id: row.id,
    fullName: row.full_name,
    email: row.email,
    role: row.role,
    timezone: row.timezone,
  };
  req.sessionId = row.session_id;
  next();
}

export function requireCsrf(req: Request, res: Response, next: NextFunction): void {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    next();
    return;
  }

  // Verify Origin/Referer when present to prevent cross-site requests
  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] as string | undefined) || req.headers.host;
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost !== host.split(',')[0].trim()) {
        res.status(403).json({ error: 'Cross-origin request denied' });
        return;
      }
    } catch {
      res.status(403).json({ error: 'Invalid Origin header' });
      return;
    }
  }

  // Double-submit CSRF cookie check when authenticated via cookie
  const csrfCookie = req.cookies?.[CSRF_COOKIE_NAME] as string | undefined;
  const csrfHeader = req.headers['x-csrf-token'] as string | undefined;
  if (req.cookies?.[ACCESS_COOKIE_NAME] || req.cookies?.[REFRESH_COOKIE_NAME]) {
    if (!csrfCookie || !csrfHeader || csrfCookie !== csrfHeader) {
      res.status(403).json({ error: 'CSRF validation failed' });
      return;
    }
  }

  next();
}

export const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => process.env.DISABLE_RATE_LIMIT === 'true',
  message: { error: 'Too many authentication attempts. Please try again later.' },
});

export const passwordResetRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => process.env.DISABLE_RATE_LIMIT === 'true',
  message: { error: 'Too many password reset requests. Please try again in 15 minutes.' },
});
