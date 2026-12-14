# AURA AI — Development Status

## Environment Note
This workspace runs on Node.js 22 (`tsx` / `node`) with Vite on port 3000. Python `pip`, PostgreSQL, Redis, and Docker daemons are not pre-installed in the runtime container, so the live application uses an Express + TypeScript backend (`server.ts`), embedded `node:sqlite` (`data/aura.db`) with versioned SQL migrations, Argon2id password hashing, Nodemailer SMTP, an in-process background reminder worker, and `@google/genai` (`gemini-4-hydrogen`) for AURA AI. A `docker-compose.yml` is included for local Mailpit/PostgreSQL/Redis development outside the sandbox.

## Completed Phases

- **Phase 1 & 2 — Workspace & Configuration:** Configured `package.json`, `metadata.json`, `index.html`, `src/index.css` (Tailwind v4 dual-theme `@custom-variant dark`), `.env.example`, and `docker-compose.yml`.
- **Phase 3 — Database Schema & Migrations:** Implemented 16 tables in `server/db/migrations.ts` (`users`, `sessions`, `password_reset_tokens`, `conversations`, `messages`, `memories`, `tasks`, `reminders`, `notifications`, `calendar_events`, `notes`, `user_preferences`, `connected_accounts`, `automation_rules`, `audit_logs`, `schema_migrations`).
- **Phase 4 — Authentication & Session Security:** Argon2id password hashing, HttpOnly access/refresh cookies, refresh token rotation with reuse detection, CSRF double-submit + Origin validation, rate limiting, and active session management.
- **Phase 5 — Forgot & Reset Password:** Single-use 15-minute hashed reset tokens, atomic transaction consumption, automatic invalidation of prior tokens and active sessions, anti-enumeration response, and real Nodemailer HTML email dispatch.
- **Phase 6 — Dashboard & Dual-Theme UI:** Responsive sidebar/drawer layout, light/dark theme persistence, real aggregated metrics, Recharts 7-day productivity chart, and AURA quick chat.
- **Phase 7 & 8 — AURA Chat & User Memory:** Streaming SSE chat (`@google/genai` server-side + optional OpenAI-compatible mode), Markdown rendering, copy/retry/edit-and-resend, tool calling (`create_task`, `list_tasks`, `create_reminder`, `schedule_event`, `search_notes`, `save_memory`, `stage_email_draft`), and per-user memory drawer.
- **Phase 9, 10, 11 — Productivity Modules & Settings:** Complete Tasks, Reminders & Notifications (with atomic idempotent background scheduler), Calendar (Month/Week/Day + task linking), Notes, Integrations & Automation Rules + Audit Trail, and Settings (`/settings/profile`, `/settings/security`, `/settings/notifications`).
- **Phase 12 & 13 — Automated Tests & Verification:** End-to-end API, SMTP reset flow, reminder scheduler, and multi-user isolation tests in `tests/aura.test.ts`.

## External Configuration Notes
- **AI Chat (`GEMINI_API_KEY`):** Active in server environment when provided by AI Studio Secrets.
- **SMTP Email (`SMTP_HOST`, `SMTP_PORT`):** Implemented via Nodemailer; requires external SMTP or local Mailpit (`localhost:1025`) to deliver emails outside the test harness.
- **Google Calendar / Gmail OAuth (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`):** Implemented with encrypted token storage and state validation; remains in "Not configured" state until OAuth credentials are supplied.
