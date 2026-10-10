import { and, asc, desc, eq, gte, ilike, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { STAGES, VERDICTS, type PipelineEvent, type Stage, type StageStatus, type Verdict } from "@/lib/db/schema";

export type PipelineSummary = "done" | "failed" | "waiting" | "running" | "pending";

/** Latest event per stage. */
export function latestByStage(events: PipelineEvent[]): Partial<Record<Stage, PipelineEvent>> {
  const out: Partial<Record<Stage, PipelineEvent>> = {};
  for (const e of [...events].sort((a, b) => a.at.getTime() - b.at.getTime() || a.id - b.id)) out[e.stage] = e;
  return out;
}

export function summarise(latest: Partial<Record<Stage, PipelineEvent>>): PipelineSummary {
  const statuses = STAGES.map((s) => latest[s]?.status).filter(Boolean) as StageStatus[];
  if (!statuses.length) return "pending";
  if (statuses.includes("failed")) return "failed";
  if (statuses.includes("blocked")) return "waiting";
  if (!latest.analyse) return "running";
  return "done";
}

export async function listEnquiries(opts: { verdict?: string; designerId?: string; booking?: string; from?: Date; to?: Date; q?: string; limit?: number }) {
  const db = await getDb();
  const conds = [isNull(schema.calls.mergedIntoCallId)];
  if (opts.verdict === "pending") conds.push(isNull(schema.enquiries.verdict));
  else if (opts.verdict && (VERDICTS as readonly string[]).includes(opts.verdict)) conds.push(eq(schema.enquiries.verdict, opts.verdict as Verdict));
  if (opts.designerId && /^[0-9a-f-]{36}$/i.test(opts.designerId)) conds.push(eq(schema.enquiries.designerId, opts.designerId));
  if (opts.booking === "unbooked") conds.push(eq(schema.enquiries.bookingStatus, "unbooked"));
  if (opts.from) conds.push(gte(schema.calls.startedAt, opts.from));
  if (opts.to) conds.push(lt(schema.calls.startedAt, opts.to));
  if (opts.q?.trim()) {
    const like = `%${opts.q.trim().replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
    const digits = opts.q.replace(/\D/g, "");
    conds.push(
      or(
        sql`${schema.enquiries.fields}->>'name' ilike ${like}`,
        sql`${schema.enquiries.fields}->>'locality' ilike ${like}`,
        ilike(schema.calls.fromNumber, like),
        digits.length >= 4 ? ilike(schema.calls.fromNumber, `%${digits}%`) : undefined,
      )!,
    );
  }
  const rows = await db
    .select({ enquiry: schema.enquiries, call: schema.calls, designerName: schema.designers.name })
    .from(schema.enquiries)
    .innerJoin(schema.calls, eq(schema.calls.id, schema.enquiries.callId))
    .leftJoin(schema.designers, eq(schema.designers.id, schema.enquiries.designerId))
    .where(and(...conds))
    .orderBy(desc(schema.calls.startedAt))
    .limit(opts.limit ?? 200);

  const callIds = rows.map((r) => r.call.id);
  const events = callIds.length
    ? await db.select().from(schema.pipelineEvents).where(inArray(schema.pipelineEvents.callId, callIds)).orderBy(asc(schema.pipelineEvents.at))
    : [];
  const byCall = new Map<string, PipelineEvent[]>();
  for (const e of events) byCall.set(e.callId, [...(byCall.get(e.callId) ?? []), e]);

  return rows.map((r) => ({ ...r, pipeline: summarise(latestByStage(byCall.get(r.call.id) ?? [])) }));
}

export async function getEnquiryDetail(id: string) {
  const db = await getDb();
  const [row] = await db
    .select({ enquiry: schema.enquiries, designer: schema.designers })
    .from(schema.enquiries)
    .leftJoin(schema.designers, eq(schema.designers.id, schema.enquiries.designerId))
    .where(eq(schema.enquiries.id, id));
  if (!row) return null;
  const calls = await db
    .select()
    .from(schema.calls)
    .where(or(eq(schema.calls.id, row.enquiry.callId), eq(schema.calls.mergedIntoCallId, row.enquiry.callId)))
    .orderBy(asc(schema.calls.startedAt));
  const events = await db
    .select()
    .from(schema.pipelineEvents)
    .where(inArray(schema.pipelineEvents.callId, calls.map((c) => c.id)))
    .orderBy(asc(schema.pipelineEvents.at), asc(schema.pipelineEvents.id));
  const costs = await db
    .select()
    .from(schema.costLines)
    .where(inArray(schema.costLines.callId, calls.map((c) => c.id)));
  return { ...row, calls, events, costs };
}

export async function listDesigners() {
  const db = await getDb();
  return db.select({ id: schema.designers.id, name: schema.designers.name }).from(schema.designers).orderBy(asc(schema.designers.name));
}
