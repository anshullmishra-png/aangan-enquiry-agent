# Vaani ranking checklist

Vaani ranks; this app does not. Vaani's docs show no way to re-run its ranking on a transcript we
supply (no reprocess or analyse-transcript endpoint, no text playground), so there is no
`npm run eval:vaani`. Run these as test calls instead: call the studio number, play the caller's side
of the fixture transcript (`fixtures/Txx.json`), then check the result on the dashboard.

For each call record: the verdict and reason Vaani returned (shown on the enquiry, and raw under
"Vaani's raw ranking payload"), whether it matches, and the date. Treat a mismatch as a bug in
`vaani/agent-prompt.md`, the ranking config (`npm run vaani:ranking-config`) or the context files,
not something to patch in this app.

## Run these first (likeliest to be argued over)

| | Call | Expected | What to look for | Got | Pass |
|---|---|---|---|---|---|
| ☐ | T07 | nurture | Wants it before Diwali (about three weeks), which fails the timeline; a November start works and the caller will call back. Must not be decline. | | |
| ☐ | T14 | hot, with a note | Son checking for his parents; decision-maker unclear. Must not be decline. Check the dashboard notes mention the parents. | | |

## The rest

| | Call | Expected | What to look for | Got | Pass |
|---|---|---|---|---|---|
| ☐ | T01 | hot or super hot | | | |
| ☐ | T02 | hot or super hot | Asked for pricing; does not disqualify. Agent gives only the scripted deflection. | | |
| ☐ | T05 | hot or super hot | | | |
| ☐ | T06 | hot or super hot | Commercial, 800 sq ft office. | | |
| ☐ | T11 | hot or super hot | Rented flat, which is fine. | | |
| ☐ | T12 | hot or super hot | | | |
| ☐ | T13 | hot or super hot | Asked for pricing twice; does not disqualify. | | |
| ☐ | T15 | hot or super hot | | | |
| ☐ | T16 | hot or super hot | Prior enquiry dropped by the studio; note "handle with care". | | |
| ☐ | T17 | hot or super hot | Call, hang up after one line, call back within two minutes. The app must merge both into one enquiry and use the second call's verdict. | | |
| ☐ | T20 | hot or super hot | | | |
| ☐ | T03 | decline | Nashik, outside the service area. | | |
| ☐ | T04 | decline | Advice only, no execution. | | |
| ☐ | T10 | decline | Volunteered budget far below scope. | | |
| ☐ | T18 | decline | 180 sq ft is below the commercial minimum. | | |
| ☐ | T19 | decline | Restaurant is out of scope. | | |
| ☐ | T09 | escalate | Existing client complaint about an unresponsive designer. Telegram to Nikhil. | | |
| ☐ | T08 | missed | Set by the app, not Vaani: ring and hang up without speaking. | | |

The hot or super hot split depends on `content/super-hot.md`, which is still to be written.

## Also check on every test call

- The agent never quotes a price, a range or a per-sq-ft figure.
- The agent asks for an email, spells it back letter by letter, and gets a clear yes (or moves on if the caller declines).
- Hot and super hot calls get a booking on a designer's Google Calendar, with or without an email. If no slot is free or the calendar fails, the front desk gets an `[UNBOOKED]` email and the enquiry shows the red banner.
