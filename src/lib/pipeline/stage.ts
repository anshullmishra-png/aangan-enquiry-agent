import { and, eq, max } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import type { Stage, StageStatus } from "@/lib/db/schema";

export type StageOutcome = { status: Exclude<StageStatus, "started" | "failed">; detail?: Record<string, unknown>; note?: string };

/** "blocked" means a decision or config is missing; it is not retried automatically. */
export class BlockedError extends Error {
  constructor(
    message: string,
    readonly detail?: Record<string, unknown>,
  ) {
    super(message);
  }
}

/** A failure that retrying will not fix (e.g. model output rejected twice). Recorded as failed, final. */
export class FinalError extends Error {}

const INLINE_ATTEMPTS = 3;
const inlineDelayMs = (n: number) => Math.min(1000 * 4 ** (n - 1), 8000);

export async function recordEvent(callId: string, stage: Stage, status: StageStatus, attempt: number, error?: string | null, detail?: Record<string, unknown>) {
  const db = await getDb();
  await db.insert(schema.pipelineEvents).values({ callId, stage, status, attempt, error: error ?? null, detail: detail ?? null });
}

async function previousAttempts(callId: string, stage: Stage): Promise<number> {
  const db = await getDb();
  const [row] = await db
    .select({ n: max(schema.pipelineEvents.attempt) })
    .from(schema.pipelineEvents)
    .where(and(eq(schema.pipelineEvents.callId, callId), eq(schema.pipelineEvents.stage, stage)));
  return row?.n ?? 0;
}

const safeMessage = (err: unknown) => (err instanceof Error ? err.message : String(err)).slice(0, 500);

/**
 * Runs one pipeline stage with a few quick in-process retries (exponential backoff, capped), and
 * records every attempt. Longer-gap retries are done by the cron sweep. Never throws.
 */
export async function runStage(callId: string, stage: Stage, fn: () => Promise<StageOutcome>): Promise<StageStatus> {
  let attempt = await previousAttempts(callId, stage);
  for (let i = 1; i <= INLINE_ATTEMPTS; i++) {
    attempt++;
    try {
      const out = await fn();
      await recordEvent(callId, stage, out.status, attempt, out.note ?? null, out.detail);
      return out.status;
    } catch (err) {
      if (err instanceof BlockedError) {
        await recordEvent(callId, stage, "blocked", attempt, err.message, err.detail);
        return "blocked";
      }
      if (err instanceof FinalError) {
        await recordEvent(callId, stage, "failed", attempt, safeMessage(err), { final: true });
        return "failed";
      }
      await recordEvent(callId, stage, "failed", attempt, safeMessage(err));
      if (i < INLINE_ATTEMPTS) await new Promise((r) => setTimeout(r, inlineDelayMs(i)));
    }
  }
  return "failed";
}
