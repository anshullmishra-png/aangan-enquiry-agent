# Aangan enquiry desk

**After a voice agent takes a design-studio enquiry, this app writes the brief, books the right designer, updates the CRM and alerts the team.**

[![licence: MIT](https://img.shields.io/badge/licence-MIT-blue)](LICENSE)

[Live dashboard](https://aangan-enquiry-agent-two.vercel.app) · Built for Mesa School of Business. Aangan Studio and its team are a fictional case brief.

**Key decisions:** the voice agent ranks the lead and Gemini never does; the ranking is saved before Gemini runs, so an AI failure never drops a call; a hot lead that can't be booked is flagged in red and emailed to the front desk instead of silently waiting.

---


Post-call app for Aangan Studio's Vaani phone agent. **Vaani answers the call and ranks the lead**
(`super_hot`, `hot`, `nurture`, `decline`, `escalate`). This app takes the finished call and Vaani's
verdict, has Gemini extract the fields and write the designer brief and email intro (Gemini never ranks),
stores everything in Neon, copies it to HubSpot, books hot and super hot leads on the Google Calendar of
the designer with the earliest free slot, and notifies: Telegram for super hot leads (to that designer)
and for escalations (to Nikhil); a Resend email to the front desk for everything else.

```
Vaani call ends → POST /api/vaani/webhook (HMAC-verified, 200 at once)
  └ after(): fetch details → ingest (idempotent on call_id; redial merge within 15 min)
       → verdict (Vaani's; app sets missed / unclassified) + Gemini write-up
       → HubSpot → Google Calendar booking (hot, super hot) → notify (Telegram / Resend)
Daily cron /api/cron/sweep (Vercel Hobby): poll Vaani for missed webhooks, process stranded calls, retry failed stages.
```

Gemini is on the free tier for the demo: with `GEMINI_FREE_TIER_DEMO_ONLY=true` only the anonymised
fixtures are sent to it; real calls keep their verdict and are emailed without the write-up.

Every stage writes to `pipeline_events`: **done**, **skipped**, **failed** (retried with backoff) or
**blocked** (waiting on a setting; not retried until you press Retry). The verdict is saved before
Gemini runs, so a Gemini failure never drops a call. A hot or super hot lead that cannot be booked is
marked unbooked, emailed to the front desk with `[UNBOOKED]`, and shown with a red banner.

## Run it locally

```bash
npm install
cp .env.example .env.local   # fill in what you have
npm run db:migrate           # Neon if DATABASE_URL is set, otherwise a local dev DB in .pglite/
npm run dev
```

Without `DATABASE_URL` the app uses an embedded Postgres (PGlite) in `.pglite/`, for development only.
Stop `npm run dev` before running scripts against the local DB (PGlite allows one process at a time).

| Command | What it does |
|---|---|
| `npm run replay -- T01 T17 --twice` | Sends fixtures to the running app as signed Vaani webhooks, each twice, with the fixture's expected verdict as Vaani's ranking. `--label xyz` sends an unknown label. |
| `npm run vaani:ranking-config` | Builds Vaani's post-call ranking config from `content/*.md`, rubric inline. Prints JSON; changes nothing in Vaani. |
| `npm run setup:hubspot` | Creates the `aangan_*` contact properties; lists deal pipelines, stages and owners. |
| `npm run db:seed:designers` | Loads `seed/designers.json`. |
| `npm run db:seed:settings` | Loads `seed/settings.json`. |
| `npm run typecheck` | Route types + TypeScript. |

Ranking checks are Vaani's job and run as test calls: see `vaani/ranking-checklist.md`.

## Configuration

Variable names are in `.env.example`. Secrets go in `.env.local` locally and in Vercel environment
variables in production, never in the repo or in chat.

### Designer seed file

`seed/designers.json` (gitignored), supplied by Nikhil. Each designer shares their Google Calendar with the service account email ("Make changes to events"):

```json
[{ "name": "…", "telegram_chat_id": "…", "calendar_id": "…@group.calendar.google.com or their email", "active": true }]
```

### Settings

Copy `seed/settings.example.json` to `seed/settings.json`, fill every `null`, run `npm run db:seed:settings`.
Keys still `null` are skipped. It holds the consultation rules (30 min, Mon–Fri 10:00–19:00 IST, 30 min buffer,
2 h notice), how far ahead to book (14 days), the Vaani and Gemini rates and the fixed monthly costs. Rates apply to calls recorded after they are set.

## Runbook

### Dashboard sign-in (currently off)

Sign-in is off for the demo: with `DASHBOARD_PASSWORD` empty, anyone with the link can see every
enquiry. Before real calls (real names and phone numbers) come in, set `DASHBOARD_PASSWORD` in Vercel
and redeploy to turn it back on.

### Rotate the dashboard password

The password is shared by Nikhil, the front desk and every designer. There is no record of who viewed
what, and anyone who leaves keeps access until it changes. When someone leaves, or every few months:

1. Set a new `DASHBOARD_PASSWORD` in Vercel (Project → Settings → Environment Variables).
2. Also set a new `SESSION_SECRET`, which signs everyone out, including anyone already signed in.
3. Redeploy (`vercel --prod`), then share the new password with the team.

### Rotate other secrets

1. Generate a value: `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`.
2. Update it where it is used:
   - `VAANI_WEBHOOK_SECRET`: in Vaani and in Vercel at the same time. Webhooks signed with the old secret are rejected (401); Vaani retries for about 13 minutes, so change both within that window.
   - `CRON_SECRET`: Vercel only.
   - `AVAILABILITY_TOOL_SECRET`: Vercel and the Vaani custom tool.
   - API keys (Gemini, HubSpot, Google service account key, Resend, Telegram bot, Vaani): revoke in the provider, create a new one, update Vercel.
3. Redeploy.

### Replay a failed call

- **Dashboard:** open the enquiry, press **Retry pipeline**. Stages already done are skipped (an existing calendar booking, HubSpot deal, Telegram or email is never repeated). Tick "Also redo the write-up" to re-run Gemini.
- **Automatically:** the daily sweep retries failed stages with exponential backoff, up to 8 attempts. A Gemini output rejected twice, or a Resend validation error, is final and needs a manual retry.
- **A call that never arrived:** the sweep polls Vaani's call history. To run it now: `curl -H "Authorization: Bearer $CRON_SECRET" https://<app>/api/cron/sweep`.

To move a booking, move the event in the designer's Google Calendar; the dashboard keeps the original slot.

### Change a context file

`content/qualified.md`, `content/services.md` and `content/super-hot.md` are the source for what is
uploaded to Vaani. This app never reads them to decide anything.

1. Edit the file. Keep Nikhil's wording.
2. Upload it to Vaani's knowledge base again (as .txt or pasted text).
3. Run `npm run vaani:ranking-config` and apply the output as the agent's analysis config, because the ranking prompt carries the rubric inline.
4. Re-run the test calls in `vaani/ranking-checklist.md`, T07 and T14 first.

There is no pricing file anywhere in this repo, and there must never be one.

### Health

`GET /api/health` returns `{ ok, db }`. 503 means the database is unreachable.

## Repo map

- `src/app/api/vaani/webhook`: Vaani webhook (HMAC `X-Vaani-Signature` over `timestamp.body`)
- `src/lib/vaani`: the only code that knows about Vaani, including where its ranking lives
- `src/lib/ranking.ts`: reads Vaani's verdict; sets `missed` and `unclassified`
- `src/lib/analysis`: Gemini write-up (fields, notes, brief, email intro), Zod schema
- `src/lib/pipeline`: ingest, redial merge, stages, retries, message builders
- `src/lib/booking.ts`: designer assignment (earliest free slot) and slot rules
- `src/lib/integrations`: HubSpot, Google Calendar, Telegram, Resend
- `vaani/`: agent prompt and ranking checklist
- `fixtures/`: T01–T20 from the September 2026 transcripts, with expected verdicts
