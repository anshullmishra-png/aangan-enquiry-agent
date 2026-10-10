# aangan enquiry desk

Post-call app for Aangan Studio's Vaani phone agent. Vaani answers the call; this app takes the finished
call, has Gemini check it against `content/qualified.md` and `content/services.md`, stores it in Neon,
copies it to HubSpot, notifies the right person, books a callback, and shows it all on a three-screen
dashboard with running costs.

```
Vaani call ends → POST /api/vaani/webhook (HMAC-verified, 200 at once)
  └ after(): fetch call details → ingest (idempotent on call_id, redial merge within 15 min)
       → analyse (Gemini, Zod-validated JSON) → HubSpot → notify (Telegram / email) → book (Google Calendar)
Daily cron /api/cron/sweep: poll Vaani for missed webhooks, process stranded calls, retry failed stages.
```

Every stage writes to `pipeline_events`. A stage is **done**, **skipped**, **failed** (retried with
backoff) or **blocked** (waiting on a decision or a missing setting; not retried until you press Retry).

## Run it locally

```bash
npm install
cp .env.example .env.local   # fill in what you have; see below
npm run db:migrate           # Neon if DATABASE_URL is set, otherwise a local dev DB in .pglite/
npm run dev
```

Without `DATABASE_URL` the app uses an embedded Postgres (PGlite) in `.pglite/`, for development only.
Production refuses to start without `DATABASE_URL`. Stop `npm run dev` before running scripts against
the local DB, since PGlite allows one process at a time.

Useful scripts:

| Command | What it does |
|---|---|
| `npm run eval` | Runs fixtures T01–T20 through the Gemini analysis; prints expected vs actual. `-- --only T07,T10` for a subset. |
| `npm run replay -- T01 T17 --twice` | Sends fixtures to the running app as signed Vaani webhooks, each twice. |
| `npm run db:seed:designers` | Loads `seed/designers.json`. |
| `npm run db:seed:settings` | Loads `seed/settings.json` (cost rates, consultation rules). |
| `npm run setup:hubspot` | Creates the `aangan_*` contact properties; lists deal pipelines and stages. |
| `npm run typecheck` | Route types + TypeScript. |

## Configuration

All variable names are in `.env.example`. Secrets go in `.env.local` locally and in Vercel project
environment variables in production. Never in the repo or in chat.

### Designer seed file

`seed/designers.json` (gitignored), supplied by Nikhil:

```json
[{ "name": "…", "telegram_chat_id": "…", "calendar_id": "…", "active": true, "assignment_tags": {} }]
```

Upserted by name. Share each designer's Google Calendar with the service account email, with
"Make changes to events".

### Cost settings

Copy `seed/settings.example.json` to `seed/settings.json`, fill every `null`, run
`npm run db:seed:settings`. Keys left `null` are skipped and the dashboard says which costs are incomplete.
Rates apply to calls recorded after they are set.

## Runbook

### Rotate a secret

1. Generate a new value (`node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`).
2. Update it where it is used:
   - `VAANI_WEBHOOK_SECRET`: in Vaani **Settings → Webhooks** and in Vercel, at the same time. Webhooks signed with the old secret are rejected (401), so Vaani retries them for about 13 minutes. Change both within that window.
   - `SESSION_SECRET`: Vercel only. Everyone is signed out.
   - `DASHBOARD_PASSWORD`: Vercel only. Tell the team.
   - `CRON_SECRET`: Vercel only; Vercel Cron reads it automatically.
   - `AVAILABILITY_TOOL_SECRET`: Vercel and the Vaani tool config.
   - API keys (Gemini, HubSpot, Telegram bot, Google service account key, Vaani API key): revoke in the provider, create a new one, and update it in Vercel.
3. Redeploy (`vercel --prod`) so functions pick up the new values.

### Replay a failed call

- **From the dashboard:** open the enquiry, press **Retry pipeline**. Stages already done are skipped. Tick "Also re-run the Gemini analysis" to re-analyse, for example after changing a rule file.
- **Automatically:** the daily sweep retries failed stages with exponential backoff, up to 8 attempts. A Gemini output rejected twice is final and needs a manual retry.
- **A call that never arrived:** the sweep polls Vaani's call history for finished inbound calls it has not stored. To run it now: `curl -H "Authorization: Bearer $CRON_SECRET" https://<app>/api/cron/sweep`.

Replays are safe. Everything is keyed on Vaani's `call_id`, and HubSpot, Telegram and Calendar are each
skipped once recorded on the enquiry.

### Change a rule file

`content/qualified.md` and `content/services.md` are the only source of qualification rules. They are
passed verbatim to Gemini. No rule is copied into code.

1. Edit the file. Keep Nikhil's wording.
2. Run `npm run eval` and compare against the expected table. Investigate any change in verdict.
3. Commit and deploy. New calls use the new rules immediately. Old enquiries keep their verdict unless you retry them with re-analysis.
4. If the live agent's behaviour should change too, update the knowledge files in Vaani (and `vaani/agent-prompt.md` if needed).

There is no pricing file anywhere in this repo, and there must never be one.

### Health

`GET /api/health` returns `{ ok, db }`. 503 means the database is unreachable.

## Repo map

- `src/app/api/vaani/webhook`: Vaani webhook (HMAC `X-Vaani-Signature` over `timestamp.body`)
- `src/lib/vaani`: the only code that knows about Vaani; everything else sees `NormalizedEnquiry`
- `src/lib/analysis`: prompt, Zod schema, Gemini call
- `src/lib/pipeline`: ingest, redial merge, stages, retries, messages
- `src/lib/integrations`: HubSpot, Telegram, email (provider pending), Google Calendar, caller confirmation (off)
- `src/lib/assignment.ts`: designer assignment (rule pending)
- `vaani/agent-prompt.md`: the live agent's prompt
- `fixtures/`: T01–T20 from the September 2026 transcripts, with expected verdicts
