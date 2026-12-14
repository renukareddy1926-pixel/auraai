# AURA AI

**Your Personal AI. Your Everyday Automation.**

AURA AI is a full-stack personal AI productivity platform featuring **AURA**, a streaming AI assistant with persistent per-user memory, task management, scheduled and recurring reminders, calendar planning, personal notes, and workflow automation.

---

## Architecture Overview

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4, React Router, TanStack Query, React Hook Form, Zod, Recharts, Lucide icons.
- **Backend:** Express + TypeScript (`server.ts`, `server/app.ts`) with modular API routers (`auth`, `chat`, `memories`, `tasks`, `reminders`, `notifications`, `calendar`, `notes`, `integrations`, `automation`, `settings`, `dashboard`).
- **Database:** Embedded `node:sqlite` (`data/aura.db`) with versioned SQL migrations (`server/db/migrations.ts`), foreign keys, WAL mode, and atomic transactions (`BEGIN IMMEDIATE`).
- **AI Engine:** Server-side `@google/genai` (`gemini-4-hydrogen` default) with streaming SSE and strict tool-calling schemas, plus optional OpenAI-compatible provider support via environment variables.
- **Background Jobs:** In-process reminder scheduler (`server/jobs/reminderScheduler.ts`) running every 15 seconds with idempotent single-delivery and recurring interval advancement.
- **Email Delivery:** Real SMTP integration via Nodemailer (`server/lib/mailer.ts`), pre-wired for local Mailpit (`localhost:1025` / `localhost:8025`) or production SMTP.

---

## Quick Start (Local Node.js)

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Configure environment:**
   Copy `.env.example` to `.env` and fill in your credentials:
   ```bash
   cp .env.example .env
   ```
   - Set `GEMINI_API_KEY` (or `AI_PROVIDER=openai` and `OPENAI_API_KEY`) for AURA chat.
   - Set `SMTP_HOST=localhost` and `SMTP_PORT=1025` when testing password reset emails with Mailpit.

3. **Start the full-stack development server (port 3000):**
   ```bash
   npm run dev
   ```
   Database migrations run automatically on startup.

4. **Build and run in production mode:**
   ```bash
   npm run build
   NODE_ENV=production npm start
   ```

---

## Local Email Testing with Mailpit & Docker Compose

To run Mailpit (plus PostgreSQL and Redis services) locally with Docker Compose:

```bash
docker compose up -d mailpit
```

Then configure `.env`:
```env
SMTP_HOST=localhost
SMTP_PORT=1025
SMTP_FROM_EMAIL=noreply@aura-ai.local
SMTP_FROM_NAME=AURA AI
FRONTEND_URL=http://localhost:3000
```

- **SMTP Server:** `localhost:1025`
- **Mailpit Web UI:** `http://localhost:8025`

Request a password reset at `/forgot-password`, inspect the HTML email in Mailpit (`http://localhost:8025`), click **Reset Password**, set a new password, and sign in.

To stop Docker services:
```bash
docker compose down
```

---

## Automated Tests & Verification

Run TypeScript type-checking, Vite production build, and the automated integration test suite:

```bash
npm run lint
npm run build
npm test
```

The automated test suite (`tests/aura.test.ts`) spins up the Express API with an isolated temporary SQLite database and a live ephemeral TCP SMTP server to verify:
- Registration, duplicate registration rejection, login, logout, and Argon2id hashing.
- Refresh token rotation and token-reuse family revocation.
- Complete Forgot Password -> SMTP email dispatch -> Reset Password -> one-time token enforcement -> invalidation of prior reset tokens -> expired token rejection -> session revocation.
- Cross-user data isolation across tasks, memories, notes, reminders, calendar events, and conversations.
- Idempotent reminder scheduling and recurring reminder advancement.
