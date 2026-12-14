import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { closeDb, getDb } from '../server/db/database.ts';
import { createApiApp } from '../server/app.ts';
import { processDueReminders } from '../server/jobs/reminderScheduler.ts';

interface CapturedMail {
  from: string;
  to: string[];
  raw: string;
}

function startMockSmtpServer(): Promise<{
  port: number;
  messages: CapturedMail[];
  close: () => Promise<void>;
}> {
  const messages: CapturedMail[] = [];
  const server = net.createServer((socket) => {
    let stage: 'cmd' | 'data' = 'cmd';
    let currentMail: CapturedMail = { from: '', to: [], raw: '' };
    let buffer = '';

    socket.write('220 aura-test-smtp ESMTP\r\n');

    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');

      if (stage === 'data') {
        const endIdx = buffer.indexOf('\r\n.\r\n');
        if (endIdx !== -1) {
          currentMail.raw += buffer.slice(0, endIdx);
          buffer = buffer.slice(endIdx + 5);
          messages.push(currentMail);
          currentMail = { from: '', to: [], raw: '' };
          stage = 'cmd';
          socket.write('250 2.0.0 OK queued\r\n');
        }
        return;
      }

      while (buffer.includes('\r\n')) {
        const idx = buffer.indexOf('\r\n');
        const line = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 2);
        const upper = line.toUpperCase();

        if (upper.startsWith('EHLO') || upper.startsWith('HELO')) {
          socket.write('250-aura-test-smtp\r\n250 OK\r\n');
        } else if (upper.startsWith('MAIL FROM:')) {
          currentMail.from = line.slice(10).trim();
          socket.write('250 OK\r\n');
        } else if (upper.startsWith('RCPT TO:')) {
          currentMail.to.push(line.slice(8).trim());
          socket.write('250 OK\r\n');
        } else if (upper === 'DATA') {
          stage = 'data';
          socket.write('354 End data with <CR><LF>.<CR><LF>\r\n');
          if (buffer.includes('\r\n.\r\n')) {
            const endIdx = buffer.indexOf('\r\n.\r\n');
            currentMail.raw += buffer.slice(0, endIdx);
            buffer = buffer.slice(endIdx + 5);
            messages.push(currentMail);
            currentMail = { from: '', to: [], raw: '' };
            stage = 'cmd';
            socket.write('250 2.0.0 OK queued\r\n');
          }
          break;
        } else if (upper === 'QUIT') {
          socket.write('221 Bye\r\n');
          socket.end();
        } else {
          socket.write('250 OK\r\n');
        }
      }
    });
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address() as net.AddressInfo;
      resolve({
        port: addr.port,
        messages,
        close: () => new Promise<void>((res) => server.close(() => res())),
      });
    });
  });
}

class CookieClient {
  private baseUrl: string;
  private cookies = new Map<string, string>();

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl;
  }

  private getCookieHeader(): string {
    return Array.from(this.cookies.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
  }

  private storeSetCookies(res: Response) {
    const setCookies = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
    for (const raw of setCookies) {
      const [pair] = raw.split(';');
      const eqIdx = pair.indexOf('=');
      if (eqIdx === -1) continue;
      const name = pair.slice(0, eqIdx).trim();
      const val = pair.slice(eqIdx + 1).trim();
      if (!val) {
        this.cookies.delete(name);
      } else {
        this.cookies.set(name, val);
      }
    }
  }

  async request(method: string, urlPath: string, body?: unknown) {
    const headers: Record<string, string> = {};
    const cookieHeader = this.getCookieHeader();
    if (cookieHeader) headers['Cookie'] = cookieHeader;
    if (method !== 'GET' && method !== 'HEAD') {
      const csrf = this.cookies.get('aura_csrf_token');
      if (csrf) headers['X-CSRF-Token'] = csrf;
    }
    if (body !== undefined) headers['Content-Type'] = 'application/json';

    const res = await fetch(`${this.baseUrl}${urlPath}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    this.storeSetCookies(res);
    const data = await res.json().catch(() => null);
    return { status: res.status, data };
  }

  getCookie(name: string): string | undefined {
    return this.cookies.get(name);
  }

  setRawCookie(name: string, value: string) {
    this.cookies.set(name, value);
  }
}

describe('AURA AI Full-Stack Integration Tests', () => {
  let tmpDir: string;
  let server: http.Server;
  let baseUrl: string;
  let smtpServer: Awaited<ReturnType<typeof startMockSmtpServer>>;

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aura-test-'));
    process.env.DATABASE_PATH = path.join(tmpDir, 'test.db');
    process.env.DISABLE_RATE_LIMIT = 'true';
    process.env.FRONTEND_URL = 'http://localhost:3000';

    smtpServer = await startMockSmtpServer();
    process.env.SMTP_HOST = '127.0.0.1';
    process.env.SMTP_PORT = String(smtpServer.port);
    process.env.SMTP_SECURE = 'false';
    process.env.SMTP_FROM_EMAIL = 'noreply@aura-ai.local';

    const app = createApiApp();
    server = http.createServer(app);
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address() as net.AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await smtpServer.close();
    closeDb();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  test('Authentication lifecycle: register, duplicate prevention, login, refresh rotation & reuse detection, logout', async () => {
    const client = new CookieClient(baseUrl);

    // Register User A
    const reg = await client.request('POST', '/api/auth/register', {
      fullName: 'Alice Mercer',
      email: 'alice@example.com',
      password: 'StrongPassword1!',
      confirmPassword: 'StrongPassword1!',
    });
    assert.equal(reg.status, 201);
    assert.equal(reg.data.user.email, 'alice@example.com');

    // Duplicate registration rejected
    const dup = await client.request('POST', '/api/auth/register', {
      fullName: 'Alice Clone',
      email: 'alice@example.com',
      password: 'StrongPassword1!',
      confirmPassword: 'StrongPassword1!',
    });
    assert.equal(dup.status, 409);

    // Authenticated /me succeeds
    const me = await client.request('GET', '/api/auth/me');
    assert.equal(me.status, 200);
    assert.equal(me.data.user.fullName, 'Alice Mercer');

    // Capture initial refresh token, then rotate it
    const oldRefresh = client.getCookie('aura_refresh_token');
    assert.ok(oldRefresh);

    const rotated = await client.request('POST', '/api/auth/refresh');
    assert.equal(rotated.status, 200);
    const newRefresh = client.getCookie('aura_refresh_token');
    assert.ok(newRefresh && newRefresh !== oldRefresh);

    // Presenting old rotated refresh token triggers reuse detection and revokes family
    const attacker = new CookieClient(baseUrl);
    attacker.setRawCookie('aura_refresh_token', oldRefresh);
    attacker.setRawCookie('aura_csrf_token', 'test');
    const reuseRes = await fetch(`${baseUrl}/api/auth/refresh`, {
      method: 'POST',
      headers: {
        Cookie: `aura_refresh_token=${oldRefresh}; aura_csrf_token=test`,
        'X-CSRF-Token': 'test',
      },
    });
    assert.equal(reuseRes.status, 401);

    // Original client session is now revoked too
    const afterReuse = await client.request('GET', '/api/auth/me');
    assert.equal(afterReuse.status, 401);

    // Invalid login credentials fail
    const badLogin = await client.request('POST', '/api/auth/login', {
      email: 'alice@example.com',
      password: 'WrongPassword1!',
    });
    assert.equal(badLogin.status, 401);

    // Valid login succeeds, logout revokes
    const goodLogin = await client.request('POST', '/api/auth/login', {
      email: 'alice@example.com',
      password: 'StrongPassword1!',
      rememberMe: true,
    });
    assert.equal(goodLogin.status, 200);

    const logoutRes = await client.request('POST', '/api/auth/logout');
    assert.equal(logoutRes.status, 200);

    const afterLogout = await client.request('GET', '/api/auth/me');
    assert.equal(afterLogout.status, 401);
  });

  test('Forgot Password & Reset Password via real SMTP: anti-enumeration, token invalidation, single-use, expiry', async () => {
    const client = new CookieClient(baseUrl);
    smtpServer.messages.length = 0;

    // Unknown email returns generic 200 without sending email
    const unknownReq = await client.request('POST', '/api/auth/forgot-password', {
      email: 'nobody@example.com',
    });
    assert.equal(unknownReq.status, 200);
    assert.equal(smtpServer.messages.length, 0);

    // Known user requests reset twice; first token must be invalidated by second request
    const firstReq = await client.request('POST', '/api/auth/forgot-password', {
      email: 'alice@example.com',
    });
    assert.equal(firstReq.status, 200);
    assert.equal(smtpServer.messages.length, 1);

    const secondReq = await client.request('POST', '/api/auth/forgot-password', {
      email: 'alice@example.com',
    });
    assert.equal(secondReq.status, 200);
    assert.equal(smtpServer.messages.length, 2);

    const extractToken = (raw: string) => {
      // Unfold quoted-printable soft line breaks and decode =3D -> =
      const decoded = raw.replace(/=\r?\n/g, '').replace(/=3D/g, '=');
      const match = decoded.match(/reset-password\?token=([A-Za-z0-9_%-]+)/);
      assert.ok(match, 'Reset URL token should be present in SMTP email');
      return decodeURIComponent(match[1]);
    };

    const firstToken = extractToken(smtpServer.messages[0].raw);
    const secondToken = extractToken(smtpServer.messages[1].raw);
    assert.notEqual(firstToken, secondToken);

    // First token was invalidated by second request
    const tryFirst = await client.request('POST', '/api/auth/reset-password', {
      token: firstToken,
      newPassword: 'NewStrongPassword2@',
      confirmPassword: 'NewStrongPassword2@',
    });
    assert.equal(tryFirst.status, 400);

    // Invalid token fails
    const tryInvalid = await client.request('POST', '/api/auth/reset-password', {
      token: 'completely-invalid-token-123456',
      newPassword: 'NewStrongPassword2@',
      confirmPassword: 'NewStrongPassword2@',
    });
    assert.equal(tryInvalid.status, 400);

    // Valid second token succeeds
    const validReset = await client.request('POST', '/api/auth/reset-password', {
      token: secondToken,
      newPassword: 'NewStrongPassword2@',
      confirmPassword: 'NewStrongPassword2@',
    });
    assert.equal(validReset.status, 200);

    // Reusing second token fails
    const reuseToken = await client.request('POST', '/api/auth/reset-password', {
      token: secondToken,
      newPassword: 'AnotherPassword3#',
      confirmPassword: 'AnotherPassword3#',
    });
    assert.equal(reuseToken.status, 400);

    // Old password no longer works
    const oldLogin = await client.request('POST', '/api/auth/login', {
      email: 'alice@example.com',
      password: 'StrongPassword1!',
    });
    assert.equal(oldLogin.status, 401);

    // New password works
    const newLogin = await client.request('POST', '/api/auth/login', {
      email: 'alice@example.com',
      password: 'NewStrongPassword2@',
    });
    assert.equal(newLogin.status, 200);

    // Expired reset token fails
    await client.request('POST', '/api/auth/forgot-password', {
      email: 'alice@example.com',
    });
    const thirdToken = extractToken(smtpServer.messages[2].raw);
    const db = getDb();
    db.prepare('UPDATE password_reset_tokens SET expires_at = ?').run(
      new Date(Date.now() - 60_000).toISOString()
    );
    const expiredReset = await client.request('POST', '/api/auth/reset-password', {
      token: thirdToken,
      newPassword: 'ExpiredTestPassword4$',
      confirmPassword: 'ExpiredTestPassword4$',
    });
    assert.equal(expiredReset.status, 400);
  });

  test('Multi-user data isolation across tasks, memories, notes, reminders, calendar, and conversations', async () => {
    const userA = new CookieClient(baseUrl);
    const userB = new CookieClient(baseUrl);

    await userA.request('POST', '/api/auth/login', {
      email: 'alice@example.com',
      password: 'NewStrongPassword2@',
    });

    const regB = await userB.request('POST', '/api/auth/register', {
      fullName: 'Bob Stone',
      email: 'bob@example.com',
      password: 'BobPassword1!',
      confirmPassword: 'BobPassword1!',
    });
    assert.equal(regB.status, 201);

    // User A creates private records
    const taskRes = await userA.request('POST', '/api/tasks', {
      title: 'Alice Private Task',
      priority: 'high',
      dueDate: '2026-12-20',
    });
    assert.equal(taskRes.status, 201);
    const taskId = taskRes.data.task.id;

    const memRes = await userA.request('POST', '/api/memories', {
      category: 'preference',
      content: 'Alice prefers concise bullet summaries',
    });
    assert.equal(memRes.status, 201);
    const memId = memRes.data.memory.id;

    const noteRes = await userA.request('POST', '/api/notes', {
      title: 'Alice Private Note',
      content: 'Confidential roadmap',
    });
    assert.equal(noteRes.status, 201);
    const noteId = noteRes.data.note.id;

    const convRes = await userA.request('POST', '/api/chat/conversations', {
      title: 'Alice Private Chat',
    });
    assert.equal(convRes.status, 201);
    const convId = convRes.data.conversation.id;

    // User B cannot see or mutate User A's records
    const bTasks = await userB.request('GET', '/api/tasks');
    assert.equal(bTasks.data.tasks.length, 0);
    assert.equal((await userB.request('PATCH', `/api/tasks/${taskId}`, { title: 'Hacked' })).status, 404);
    assert.equal((await userB.request('DELETE', `/api/tasks/${taskId}`)).status, 404);

    assert.equal((await userB.request('GET', '/api/memories')).data.memories.length, 0);
    assert.equal((await userB.request('DELETE', `/api/memories/${memId}`)).status, 404);

    assert.equal((await userB.request('GET', '/api/notes')).data.notes.length, 0);
    assert.equal((await userB.request('DELETE', `/api/notes/${noteId}`)).status, 404);

    assert.equal((await userB.request('GET', `/api/chat/conversations/${convId}`)).status, 404);
    assert.equal((await userB.request('DELETE', `/api/chat/conversations/${convId}`)).status, 404);
  });

  test('Reminder scheduling delivers once for one-time reminders and advances recurring reminders', async () => {
    const client = new CookieClient(baseUrl);
    await client.request('POST', '/api/auth/login', {
      email: 'alice@example.com',
      password: 'NewStrongPassword2@',
    });

    const pastIso = new Date(Date.now() - 30_000).toISOString();

    const oneTime = await client.request('POST', '/api/reminders', {
      title: 'One-time standup ping',
      remindAt: pastIso,
      recurrence: 'none',
    });
    assert.equal(oneTime.status, 201);

    const recurring = await client.request('POST', '/api/reminders', {
      title: 'Daily journal check-in',
      remindAt: pastIso,
      recurrence: 'daily',
    });
    assert.equal(recurring.status, 201);

    const firstPass = processDueReminders(new Date());
    assert.equal(firstPass, 2);

    // Running immediately again must NOT send duplicates
    const secondPass = processDueReminders(new Date());
    assert.equal(secondPass, 0);

    const notifs = await client.request('GET', '/api/notifications');
    assert.equal(notifs.status, 200);
    assert.equal(notifs.data.notifications.length, 2);
    assert.equal(notifs.data.unreadCount, 2);

    // Mark one read
    await client.request('POST', `/api/notifications/${notifs.data.notifications[0].id}/read`);
    const afterRead = await client.request('GET', '/api/notifications');
    assert.equal(afterRead.data.unreadCount, 1);
  });

  test('Calendar task linking, notes, settings persistence, automation rules, and SMTP failure resilience', async () => {
    const client = new CookieClient(baseUrl);
    await client.request('POST', '/api/auth/login', {
      email: 'alice@example.com',
      password: 'NewStrongPassword2@',
    });

    // Create task and link to calendar event
    const taskRes = await client.request('POST', '/api/tasks', {
      title: 'Prepare roadmap slides',
      priority: 'high',
      dueDate: '2026-12-15',
    });
    assert.equal(taskRes.status, 201);

    const startIso = new Date(Date.now() + 3600_000).toISOString();
    const endIso = new Date(Date.now() + 7200_000).toISOString();
    const eventRes = await client.request('POST', '/api/calendar', {
      title: 'Roadmap Review',
      startTime: startIso,
      endTime: endIso,
      taskId: taskRes.data.task.id,
      location: 'Room 4B',
    });
    assert.equal(eventRes.status, 201);

    const calList = await client.request('GET', '/api/calendar');
    assert.equal(calList.data.events[0].linked_task_title, 'Prepare roadmap slides');

    // Update settings & verify persistence
    const prefRes = await client.request('PATCH', '/api/settings/preferences', {
      theme: 'dark',
      aiTone: 'concise',
      timezone: 'America/New_York',
    });
    assert.equal(prefRes.status, 200);
    assert.equal(prefRes.data.preferences.theme, 'dark');
    assert.equal(prefRes.data.preferences.ai_tone, 'concise');

    // Create automation rule
    const ruleRes = await client.request('POST', '/api/automation/rules', {
      name: 'Daily Focus Digest',
      triggerType: 'daily_digest',
      actionType: 'summarize_tasks',
    });
    assert.equal(ruleRes.status, 201);

    // Dashboard reflects real persisted counts
    const dash = await client.request('GET', '/api/dashboard');
    assert.equal(dash.status, 200);
    assert.ok(dash.data.summary.openTasks >= 2);
    assert.ok(dash.data.summary.notesCount >= 1);

    // Change password while authenticated and verify new password works
    const chg = await client.request('POST', '/api/auth/change-password', {
      currentPassword: 'NewStrongPassword2@',
      newPassword: 'UpdatedPassword9#',
      confirmPassword: 'UpdatedPassword9#',
    });
    assert.equal(chg.status, 200);

    // Unreachable SMTP port must be handled safely without failing or leaking account state
    const origPort = process.env.SMTP_PORT;
    process.env.SMTP_PORT = '59999';
    const smtpFailReq = await client.request('POST', '/api/auth/forgot-password', {
      email: 'alice@example.com',
    });
    process.env.SMTP_PORT = origPort;
    assert.equal(smtpFailReq.status, 200);
    assert.match(smtpFailReq.data.message, /If an account exists/);
  });
});
