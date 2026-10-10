import { NextResponse } from "next/server";
import { checkBearer } from "@/lib/auth";
import { processStranded, retryDueStages } from "@/lib/pipeline";
import { pollVaani } from "@/lib/poll";
import { ensureFixedCosts } from "@/lib/costs";

export const maxDuration = 300;

// Vercel Cron sends `Authorization: Bearer $CRON_SECRET`. On Hobby, cron runs at most once a day,
// so this is a safety net; the webhook is the primary path.
export async function GET(req: Request) {
  if (!checkBearer(req, "CRON_SECRET")) return NextResponse.json({ error: "unauthorised" }, { status: 401 });
  const out: Record<string, unknown> = {};
  for (const [name, fn] of [
    ["polled", pollVaani],
    ["stranded", processStranded],
    ["retried", retryDueStages],
    ["fixed_costs", ensureFixedCosts],
  ] as const) {
    try {
      out[name] = await fn();
    } catch (err) {
      out[name] = { error: err instanceof Error ? err.message : "failed" };
    }
  }
  return NextResponse.json(out);
}
