# JobPilot AI — API reference

Base URL: `http://localhost:8080/api` (via the web container) or `http://localhost:4000/api` (direct).

* **Auth**: `POST /api/auth/login` sets an `httpOnly`, `SameSite=Lax` cookie (`jp_session`, 7 days). Non-browser clients may send `Authorization: Bearer <jwt>`. The token is never returned in a response body.
* **CSRF**: state-changing requests carrying an `Origin` header must come from the API's own host or an origin in `CORS_ORIGIN`; otherwise `403 FORBIDDEN_ORIGIN`.
* **Errors** always use one shape:
  ```json
  { "error": { "code": "VALIDATION_ERROR", "message": "Validation failed",
               "fields": [{ "path": "dailyTime", "message": "Use HH:MM (24h)" }] } }
  ```
  Codes: `VALIDATION_ERROR` 400, `BAD_REQUEST` 400, `UNAUTHORIZED` 401, `FORBIDDEN_ORIGIN` 403, `NOT_FOUND` 404, `CONFLICT` 409, `TOO_LARGE` 413, `RATE_LIMITED` 429, `UPSTREAM_ERROR` 502 (a third party — OpenAI, n8n, a job API… — failed; the message says why), `INTERNAL` 500.
* **Secrets are write-only.** No endpoint ever returns an API key, token or service-account JSON — only `secretHints` such as `••••ab12`.
* All text input is validated with Zod, stripped of HTML/control characters and length-limited server-side.

## Public

| Method | Path | Notes |
|---|---|---|
| GET | `/health` | `{ ok, db, engine, time }`; 503 if the DB is unreachable |
| POST | `/auth/login` | `{ email, password }` → `{ user }` + cookie. 20 attempts / 15 min / IP |
| POST | `/auth/logout` | clears the cookie |

## Authenticated

### Session & dashboard
| Method | Path | Notes |
|---|---|---|
| GET | `/auth/me` | `{ user }` |
| GET | `/dashboard?includeDemo=false&days=30` | `{ totals:{discovered,matching,shortlisted,applied,interviews,averageScore}, threshold, recentJobs[], activity:[{date,discovered,matching}], lastRun, demoCount }` |

### Candidate profile & resumes
| Method | Path | Body / notes |
|---|---|---|
| GET / PUT | `/profile` | `fullName, email, phone, summary, yearsExperience, currentDesignation, skills[], education[], workExperience[], projects[]` |
| GET | `/resumes` | all versions (with `text`, without file bytes) |
| POST | `/resumes` | `multipart/form-data`: `file` (PDF/DOCX, ≤5 MB, magic bytes verified), optional `name`. Text is extracted |
| POST | `/resumes/text` | `{ name, text }` |
| PATCH | `/resumes/:id` | `{ name?, text?, isActive? }` — `isActive:true` deactivates the others |
| DELETE | `/resumes/:id` | |
| GET | `/resumes/:id/download` | original file |

### Preferences & AI settings
| Method | Path | Body / notes |
|---|---|---|
| GET / PUT | `/preferences` | `titles, skills, keywords, locations, workModes[REMOTE\|HYBRID\|ONSITE], employmentTypes[FULL_TIME\|PART_TIME\|CONTRACT\|INTERNSHIP\|FREELANCE], minExperience, maxExperience, minSalary, maxSalary, salaryCurrency, includeCompanies, excludeCompanies, restrictToIncludedCompanies, postedWithinDays, minMatchScore` |
| GET / PUT | `/ai-settings` | `provider (openai\|anthropic), model, matchScoreThreshold, scoringCriteria[{key,label,weight,description}], coverLetterWordLimit, coverLetterInstructions, recruiterMessageEnabled, recruiterMessageInstructions, scoringSystemPrompt, coverLetterSystemPrompt, recruiterSystemPrompt`. GET also returns `defaults`. `matchScoreThreshold` is the same value as `preferences.minMatchScore` |

### Sources, integrations, credentials
| Method | Path | Notes |
|---|---|---|
| GET | `/sources` | each: `key,label,description,enabled,settings,settingFields,requiresCredentials,credential,lastAttemptAt,lastSuccessAt,lastFetchCount,lastError,lastErrorAt` |
| PATCH | `/sources/:key` | `{ enabled?, settings? }` (enabling a credentialed source without credentials → 400) |
| POST | `/sources/:key/test` | live request, returns `{ ok, message }` or a 502 with the upstream reason |
| GET | `/integrations` | OpenAI, Anthropic, Google Sheets, Telegram: `fields` (form definition), `configured`, non-secret `values`, `secretHints`, `lastTested*` |
| PUT | `/credentials/:key` | `{ values:{ field: value } }`. Blank secret = keep existing. Keys: `openai, anthropic, google_sheets, telegram, source_adzuna, source_jsearch`. Encrypted with AES-256-GCM |
| POST | `/credentials/:key/test` | `{ ok, message }` |
| DELETE | `/credentials/:key` | disconnect (also disables the matching source) |
| POST | `/integrations/google_sheets/sync` | append unsynced matching jobs → `{ synced }` |

### Jobs & applications
| Method | Path | Notes |
|---|---|---|
| GET | `/jobs` | query: `search,status,source,workMode,minScore,sort(score\|recent\|salary),page,pageSize,includeDemo` → `{ items,total,page,pageSize,sources }` (list omits description / cover letter) |
| GET | `/jobs/:id` | full job incl. `scoreBreakdown, matchedSkills, missingSkills, coverLetter, history[]` |
| PATCH | `/jobs/:id/status` | `{ status, note? }` — appends to history |
| PATCH | `/jobs/:id/notes` | `{ notes }` |
| POST | `/jobs/:id/cover-letter` | regenerate (needs a connected AI provider) |
| POST | `/jobs/:id/rescore` | re-run scoring |
| GET | `/applications?includeDemo=` | Kanban data: `{ DISCOVERED, SHORTLISTED, APPLIED, INTERVIEW, OFFER, REJECTED }` (Discovered is capped at the 100 best-scoring) |

### Automation
| Method | Path | Notes |
|---|---|---|
| GET / PUT | `/automation` | `enabled, dailyTime "HH:MM", timezone (IANA), maxJobsPerRun, retryAttempts, retryBackoffSeconds` |
| POST | `/automation/run` | manual run → 202 + run. 400 with a helpful message if no source is enabled / no titles; 409 if a run is active; 502 if n8n rejects/doesn't answer |
| GET | `/automation/n8n` | n8n reachability, workflow found/active, webhook URL |
| POST | `/automation/n8n/sync` | import/update + activate the bundled workflow through the n8n public API (needs `N8N_API_KEY`) |
| GET | `/runs?page=` | history `{ items,total }` |
| GET | `/runs/:id` | run + last 1000 log lines (oldest first) |
| GET | `/logs?level=WARN\|ERROR` | recent log lines across runs |

Run `status`: `QUEUED → RUNNING → SUCCEEDED \| PARTIAL \| FAILED`. `stats`: `fetched, new, filtered, duplicates, scored, matched, errors, sources{}`.

### Settings & data
| Method | Path | Notes |
|---|---|---|
| GET / PUT | `/settings` | `theme, itemsPerPage, compactMode`; GET also returns `demoDataAllowed, demoJobCount, environment` |
| POST / DELETE | `/settings/demo-data` | load / clear clearly-flagged sample jobs (`isDemo=true`). Disabled in production unless `ALLOW_DEMO_DATA=true` |
| GET | `/settings/export` | JSON download of all data (never includes credentials) |
| POST | `/settings/delete-all` | `{ confirm:"DELETE", includeCredentials? }` |

## Internal API (n8n → backend)

Mounted at `/internal`, authenticated with header `X-Internal-Token: $INTERNAL_API_TOKEN` (constant-time compare). A user session is **not** accepted. Not exposed by the web container's nginx.

| Method | Path | Purpose |
|---|---|---|
| POST | `/internal/runs/:id/start` | marks the run RUNNING; returns `{ runId, sources[], batchSize, maxJobsPerRun, retryAttempts }` read from the DB |
| POST | `/internal/runs/:id/sources/:key/fetch` | fetch + filter + de-duplicate + store; returns `{ ok, fetched, inserted, jobIds[] }` (source failures return `ok:false`, never abort the run) |
| POST | `/internal/runs/:id/score` | `{ jobIds[] }` → AI/heuristic score, cover letters |
| POST | `/internal/runs/:id/finish` | `{ errors?[] }` → final status, Telegram + Google Sheets notifications |
| POST | `/internal/runs/:id/fail` | `{ error }` |
| POST | `/internal/runs/:id/log` | `{ level, message }` |

## Backend → n8n

`POST {N8N_BASE_URL}/webhook/{N8N_WEBHOOK_PATH}` with header `x-jobpilot-secret: $N8N_WEBHOOK_SECRET` and body `{ runId, trigger }`. The workflow's first node rejects any other secret with 401 and otherwise answers `202 { ok, executionId }`. With `N8N_API_KEY` the backend also uses the n8n public API (`/api/v1/workflows`, `/api/v1/executions/:id`) to sync the workflow and detect crashed executions.
