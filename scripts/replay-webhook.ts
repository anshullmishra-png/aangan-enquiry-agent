// npm run replay -- T01 [T17 ...] [--url http://localhost:3000] [--twice] [--label some_label]
// Sends a fixture to the running app as signed Vaani webhooks (call_started, then call_postprocessing),
// exactly as Vaani would. --twice sends every postprocessing event a second time to prove idempotency.
// The ranking sent as Vaani's is the fixture's expected verdict, unless --label overrides it (use an
// unknown label to test "unclassified"). Field names follow VAANI_VERDICT_FIELD / VAANI_REASON_FIELD.
// Fixture call ids get a per-run suffix so you can replay them more than once.
import { config } from "dotenv";
config({ path: ".env.local" });
config();

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const urlIdx = args.indexOf("--url");
const base = urlIdx >= 0 ? args[urlIdx + 1] : process.env.APP_BASE_URL || "http://localhost:3000";
const twice = args.includes("--twice");
const labelIdx = args.indexOf("--label");
const labelOverride = labelIdx >= 0 ? args[labelIdx + 1] : null;
const ids = args.filter((a, i) => /^T\d+$/i.test(a) && !["--url", "--label"].includes(args[i - 1])).map((a) => a.toUpperCase());
const verdictField = process.env.VAANI_VERDICT_FIELD || "lead_verdict";
const reasonField = process.env.VAANI_REASON_FIELD || "verdict_reason";
const secret = process.env.VAANI_WEBHOOK_SECRET;
if (!secret) throw new Error("VAANI_WEBHOOK_SECRET is not set in .env.local");
if (!ids.length) throw new Error("Name at least one fixture, e.g. npm run replay -- T01");

const run = Date.now().toString(36);

async function send(body: unknown) {
  const raw = JSON.stringify(body);
  const ts = String(Math.floor(Date.now() / 1000));
  const sig = `sha256=${crypto.createHmac("sha256", secret!).update(`${ts}.${raw}`).digest("hex")}`;
  const res = await fetch(`${base}/api/vaani/webhook`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-vaani-signature": sig, "x-vaani-timestamp": ts },
    body: raw,
  });
  return `${res.status} ${await res.text()}`;
}

async function main() {
  for (const id of ids) {
    const fx = JSON.parse(fs.readFileSync(path.join("fixtures", `${id}.json`), "utf8"));
    for (const c of fx.calls as { vaaniCallId: string; fromNumber: string | null; durationS: number | null; transcript: string }[]) {
      const callId = `${c.vaaniCallId}-${run}`;
      // Fixtures are anonymised; give each one a test caller id so redial merge can be exercised.
      const phone = c.fromNumber ? `${c.fromNumber}-${run}` : `fixture:${id}-${run}`;
      console.log(id, "call_started       ", await send({ event: "call_started", room_name: callId, status: "active", phone_number: phone }));
      const pp = {
        event: "call_postprocessing",
        call_id: callId,
        timestamp: new Date().toISOString(),
        data: {
          room_name: callId,
          call_id: callId,
          call_duration: (c.durationS ?? 0) * 1000,
          end_reason: "Call ended",
          summary: null,
          transcript: c.transcript,
          dispositions: { [verdictField]: labelOverride ?? fx.expected.verdicts[0] },
          entities: { [reasonField]: fx.expected.note ?? "Meets the qualification rubric." },
        },
      };
      console.log(id, "call_postprocessing", await send(pp));
      if (twice) console.log(id, "replayed           ", await send(pp));
    }
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
