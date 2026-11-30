# JobPilot AI

A configurable job-search dashboard. You describe who you are and what you want in a web UI; JobPilot discovers jobs from the sources you enable, scores them against your profile with AI, writes cover letters, and tracks your applications. **Every setting lives in PostgreSQL and is edited through forms — never in n8n nodes or JSON.**

```
React + Chakra UI ──► Node/Express API ──► PostgreSQL (source of truth)
   (nginx :8080)        │   ▲   encrypted credentials, jobs, settings
                        │   │
        authenticated   ▼   │  X-Internal-Token
        webhook ───►   n8n workflow  (orchestration only: reads its plan from the API)
                        │
              job APIs · OpenAI/Anthropic · Telegram · Google Sheets  (called by the backend)
```

* **Frontend** – React 18, TypeScript, Vite, Chakra UI, React Router, TanStack Query, React Hook Form + Zod, Recharts, drag-and-drop Kanban.
* **Backend** – Node 22, TypeScript, Express 5, Prisma, Zod. Session cookie auth, AES-256-GCM encrypted credentials, helmet, rate-limited login, CSRF origin check, server-side validation/sanitisation.
* **n8n** – `n8n/jobpilot-workflow.json`. It receives an authenticated webhook, asks the backend what to do (sources, limits), calls the backend per source and per batch of jobs, then finishes the run. Secrets and settings are read from the backend/environment (`$env`), nothing configurable is hardcoded in a node. Change a setting in the UI → saved in the DB → the **next** run uses it.
* **Scheduling** – the backend checks the DB-stored daily time + timezone every 30 s and triggers the workflow, so schedule changes need no n8n edit. n8n can also be triggered manually from the UI.
* **Real vs. demo data** – the app starts empty. Sample jobs exist only behind *Settings → Load demo data* (disabled in production), are flagged `isDemo`, labelled **DEMO** everywhere and hidden by default.

## Quick start (Docker, everything)

Requires Docker Desktop / Docker Engine with Compose v2.

```bash
cp .env.example .env
# edit .env: replace every CHANGE_ME (generate secrets with: openssl rand -hex 32)
docker compose up -d --build
```

| URL | What |
|---|---|
| http://localhost:8080 | JobPilot UI — sign in with `ADMIN_EMAIL` / `ADMIN_PASSWORD` from `.env` |
| http://localhost:4000/api/health | API health |
| http://localhost:5678 | n8n editor (create the owner account on first visit) |

On start the n8n container imports `n8n/jobpilot-workflow.json` and activates it. First-run checklist in the UI:

1. **Candidate Profile** – fill it in and upload/paste a resume.
2. **Job Preferences** – at least one job title or keyword.
3. **Job Sources** – enable one or more (Remotive, Arbeitnow and RemoteOK need no key; Adzuna/JSearch need credentials) and press *Test connection*.
4. **Integrations** – connect OpenAI or Anthropic for AI scoring & cover letters (without a key jobs are scored by a transparent keyword heuristic, flagged `heuristic`, and no cover letters are written). Optional: Telegram, Google Sheets.
5. **Automation** – *Run job search now*, or enable the daily schedule.

### Optional: n8n API key (workflow sync + execution status)
In n8n: *Settings → n8n API → Create API key*, put it in `.env` as `N8N_API_KEY`, then `docker compose up -d backend`. The Automation page then shows whether the workflow is active, offers **Sync workflow**, and marks runs failed if n8n reports a crashed execution.

## Local development (hot reload)

```bash
cp .env.example .env            # fill in secrets; DATABASE_URL points at localhost
docker compose up -d postgres   # just the database

cd backend
npm install
npm run prisma:deploy           # apply migrations  (use `npm run prisma:migrate` while changing schema.prisma)
N8N_MODE=local npm run dev      # API on :4000; "local" runs the pipeline in-process, no n8n required

cd ../frontend
npm install
npm run dev                     # UI on :5173, proxies /api → :4000
```

To exercise the real n8n workflow, use the full Docker stack (`docker compose up -d --build`): the n8n container reaches the API at `http://backend:4000`.

## Testing

```bash
cd backend  && npm test          # 36 tests: crypto, sanitising, filters, scoring, scheduler, validation, auth/CSRF/secret-masking (Prisma mocked)
cd frontend && npm test          # schemas, API client, shared components
cd backend  && npm run typecheck
cd frontend && npx tsc --noEmit && npm run build
```

Manual end-to-end check against a real stack: sign in → enable *Remotive* → add a job title → *Run job search now*. The run appears in *Automation → Execution history* with live status and logs; jobs appear in *Job Explorer* and on the Dashboard. (With `docker compose` the same flow goes through n8n; the run shows an n8n execution id.)

## Security notes

* Secrets (API keys, tokens, service-account JSON) are encrypted at rest with `ENCRYPTION_KEY`, decrypted only inside the backend when a call is made, and **never** returned by any endpoint or stored in the browser. Losing `ENCRYPTION_KEY` means re-entering them.
* The session is an `httpOnly` `SameSite=Lax` cookie. Set `COOKIE_SECURE=true` and put the stack behind HTTPS (reverse proxy) for anything beyond localhost.
* The internal API (`/internal/*`) needs `INTERNAL_API_TOKEN` and is not proxied by the web container. n8n's webhook rejects calls without `N8N_WEBHOOK_SECRET`.
* In `NODE_ENV=production` the backend refuses to start with placeholder (`CHANGE_ME`) secrets or an admin password under 12 characters.
* The compose file publishes Postgres, the API and n8n on `127.0.0.1` only.
* Job-site content is untrusted: HTML is stripped, links are restricted to http(s), and descriptions are only ever rendered as text.

## Backup & restore

```bash
docker compose exec -T postgres pg_dump -U jobpilot jobpilot > backup.sql
docker compose exec -T postgres psql -U jobpilot jobpilot < backup.sql   # restore into an empty DB
```
Back up `ENCRYPTION_KEY` too. *Settings → Export* downloads your data as JSON (without credentials).

## Project layout

```
backend/    Express API, Prisma schema + migrations, pipeline, scheduler, tests
frontend/   React app, nginx.conf, Dockerfile
n8n/        jobpilot-workflow.json (imported automatically by compose)
docs/       API.md
docker-compose.yml   .env.example
```

See [docs/API.md](docs/API.md) for every endpoint.

## Extending

* **New job source** – add an adapter in `backend/src/services/sources/adapters.ts` (returns normalised jobs) and register it in `ADAPTERS`; add its credential fields in `services/credentials.ts` if it needs a key. It appears in the UI automatically.
* **Schema change** – edit `backend/prisma/schema.prisma`, run `npm run prisma:migrate`.
