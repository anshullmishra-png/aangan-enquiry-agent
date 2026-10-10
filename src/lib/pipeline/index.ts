import { and, asc, desc, eq, gte, isNull, lt, ne, or } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import type { Call, Designer, Enquiry } from "@/lib/db/schema";
import type { NormalizedEnquiry } from "@/lib/enquiry-source";
import { analyseEnquiry } from "@/lib/analysis";
import { AnalysisError, type GeminiUsage } from "@/lib/analysis/gemini";
import { assignDesigner } from "@/lib/assignment";
import { getSetting } from "@/lib/settings";
import { createDeal, dealConfig, hubspotConfigured, upsertContactByPhone } from "@/lib/integrations/hubspot";
import { sendTelegram, telegramConfigured } from "@/lib/integrations/telegram";
import { getEmailProvider } from "@/lib/integrations/email";
import { calendarConfigured, createEvent, findSlots, freeBusy } from "@/lib/integrations/calendar";
import { BlockedError, FinalError, recordEvent, runStage, type StageOutcome } from "./stage";
import { escalationMessage, frontDeskEmail, hotLeadMessage, enquiryUrl } from "./messages";
import { istDayStart } from "@/lib/time";

export const REDIAL_WINDOW_MS = 15 * 60_000;

const callEnd = (c: Pick<Call, "startedAt" | "endedAt" | "durationS">) =>
  c.endedAt ?? (c.startedAt ? new Date(c.startedAt.getTime() + (c.durationS ?? 0) * 1000) : null);

// ---------------------------------------------------------------- ingest

export type IngestResult = { callId: string; primaryCallId: string; duplicate: boolean; merged: boolean };

/**
 * Store a finished call. Keyed on the provider id, so a replayed webhook changes nothing. A call from
 * the same number within 15 minutes of an earlier call's end is merged into that earlier enquiry.
 */
export async function ingestCall(n: NormalizedEnquiry): Promise<IngestResult> {
  const db = await getDb();
  const [existing] = await db.select().from(schema.calls).where(eq(schema.calls.vaaniCallId, n.externalId));

  if (existing?.transcript != null || (existing && !n.transcript && existing.endedAt)) {
    return { callId: existing.id, primaryCallId: existing.mergedIntoCallId ?? existing.id, duplicate: true, merged: false };
  }

  const values = {
    fromNumber: n.fromNumber ?? existing?.fromNumber ?? null,
    startedAt: n.startedAt ?? existing?.startedAt ?? null,
    endedAt: n.endedAt ?? existing?.endedAt ?? null,
    durationS: n.durationS ?? existing?.durationS ?? null,
    transcript: n.transcript ?? "",
    vaaniRaw: { ...(existing?.vaaniRaw ?? {}), ...n.raw },
    answeredInS: n.answeredInS ?? existing?.answeredInS ?? null,
    source: n.source,
  };

  let call: Call;
  if (existing) {
    [call] = await db.update(schema.calls).set(values).where(eq(schema.calls.id, existing.id)).returning();
  } else {
    const inserted = await db
      .insert(schema.calls)
      .values({ vaaniCallId: n.externalId, ...values })
      .onConflictDoNothing({ target: schema.calls.vaaniCallId })
      .returning();
    if (!inserted[0]) {
      // Lost a race with a concurrent delivery of the same call.
      const [again] = await db.select().from(schema.calls).where(eq(schema.calls.vaaniCallId, n.externalId));
      return { callId: again.id, primaryCallId: again.mergedIntoCallId ?? again.id, duplicate: true, merged: false };
    }
    call = inserted[0];
  }

  await recordVaaniCost(call, n);

  // Redial merge.
  let primaryCallId = call.id;
  if (call.fromNumber && call.startedAt) {
    const windowStart = new Date(call.startedAt.getTime() - REDIAL_WINDOW_MS - 2 * 3_600_000);
    const candidates = await db
      .select()
      .from(schema.calls)
      .where(
        and(
          eq(schema.calls.fromNumber, call.fromNumber),
          ne(schema.calls.id, call.id),
          gte(schema.calls.startedAt, windowStart),
          lt(schema.calls.startedAt, call.startedAt),
        ),
      )
      .orderBy(desc(schema.calls.startedAt));
    const prior = candidates.find((c) => {
      const end = callEnd(c);
      return end && call.startedAt!.getTime() - end.getTime() <= REDIAL_WINDOW_MS;
    });
    if (prior) {
      primaryCallId = prior.mergedIntoCallId ?? prior.id;
      await db.update(schema.calls).set({ mergedIntoCallId: primaryCallId }).where(eq(schema.calls.id, call.id));
    }
  }

  await db.insert(schema.enquiries).values({ callId: primaryCallId }).onConflictDoNothing({ target: schema.enquiries.callId });
  await recordEvent(call.id, "ingest", "success", 1, null, primaryCallId !== call.id ? { merged_into_call_id: primaryCallId } : undefined);
  return { callId: call.id, primaryCallId, duplicate: false, merged: primaryCallId !== call.id };
}

async function recordVaaniCost(call: Call, n: NormalizedEnquiry) {
  if (call.durationS == null) return;
  const db = await getDb();
  const [already] = await db
    .select({ id: schema.costLines.id })
    .from(schema.costLines)
    .where(and(eq(schema.costLines.callId, call.id), eq(schema.costLines.kind, "vaani")));
  if (already) return;
  const rate = await getSetting("vaani_rate");
  const minutes = call.durationS / 60;
  await db.insert(schema.costLines).values({
    callId: call.id,
    kind: "vaani",
    quantity: Number(minutes.toFixed(3)),
    unit: n.providerCost ? `minutes (${n.providerCost.quantity} ${n.providerCost.unit})` : "minutes",
    amountInr: rate ? Number((minutes * rate.inr_per_minute).toFixed(2)) : 0,
    at: call.endedAt ?? new Date(),
  });
}

async function recordGeminiCost(callId: string, usage: GeminiUsage[]) {
  if (!usage.length) return;
  const db = await getDb();
  const pricing = await getSetting("gemini_pricing");
  for (const u of usage) {
    const usd = pricing
      ? (u.promptTokens * pricing.input_usd_per_million + u.outputTokens * pricing.output_usd_per_million) / 1_000_000
      : 0;
    await db.insert(schema.costLines).values({
      callId,
      kind: "gemini",
      quantity: u.totalTokens,
      unit: `tokens (${u.model})`,
      amountInr: pricing ? Number((usd * pricing.usd_to_inr).toFixed(4)) : 0,
    });
  }
}

// ---------------------------------------------------------------- processing

type Ctx = { primary: Call; parts: Call[]; enquiry: Enquiry };

async function loadCtx(primaryCallId: string): Promise<Ctx> {
  const db = await getDb();
  const parts = await db
    .select()
    .from(schema.calls)
    .where(or(eq(schema.calls.id, primaryCallId), eq(schema.calls.mergedIntoCallId, primaryCallId)))
    .orderBy(asc(schema.calls.startedAt));
  const primary = parts.find((p) => p.id === primaryCallId);
  if (!primary) throw new Error(`call ${primaryCallId} not found`);
  let [enquiry] = await db.select().from(schema.enquiries).where(eq(schema.enquiries.callId, primaryCallId));
  if (!enquiry) [enquiry] = await db.insert(schema.enquiries).values({ callId: primaryCallId }).returning();
  return { primary, parts, enquiry };
}

async function updateEnquiry(id: string, set: Partial<Enquiry>) {
  const db = await getDb();
  const [row] = await db
    .update(schema.enquiries)
    .set({ ...set, updatedAt: new Date() })
    .where(eq(schema.enquiries.id, id))
    .returning();
  return row;
}

/**
 * Steps 4–7 for one enquiry: analyse, then HubSpot, notify and book in that order. Each stage is
 * idempotent: it skips work already recorded on the enquiry, so the whole chain can be replayed.
 */
export async function processEnquiry(primaryCallId: string, opts: { forceAnalyse?: boolean } = {}) {
  let ctx = await loadCtx(primaryCallId);

  const analysed = await runStage(primaryCallId, "analyse", () => analyseStage(ctx, opts.forceAnalyse ?? false));
  ctx = await loadCtx(primaryCallId);
  if (analysed === "failed" || !ctx.enquiry.verdict) return;

  await runStage(primaryCallId, "hubspot", () => hubspotStage(ctx));
  ctx = await loadCtx(primaryCallId);
  await runStage(primaryCallId, "notify", () => notifyStage(ctx));
  ctx = await loadCtx(primaryCallId);
  await runStage(primaryCallId, "book", () => bookStage(ctx));
}

async function analyseStage(ctx: Ctx, force: boolean): Promise<StageOutcome> {
  if (ctx.enquiry.analysedAt && !force) return { status: "skipped", note: "already analysed" };
  try {
    const { analysis, usage, usedModel } = await analyseEnquiry(
      ctx.parts.map((p) => ({ startedAt: p.startedAt, durationS: p.durationS, transcript: p.transcript })),
    );
    await recordGeminiCost(ctx.primary.id, usage);
    const fields = { ...analysis.fields, phone: analysis.fields.phone ?? ctx.primary.fromNumber };
    await updateEnquiry(ctx.enquiry.id, {
      verdict: analysis.verdict,
      score: analysis.score,
      reason: analysis.reason,
      headline: analysis.headline,
      fields,
      criteria: analysis.criteria,
      flags: analysis.flags,
      brief: analysis.brief,
      preferredSlot: analysis.preferred_slot,
      preferredDateFrom: analysis.preferred_date_from,
      pricingAsked: analysis.pricing_asked,
      analysedAt: new Date(),
    });
    return { status: "success", detail: { verdict: analysis.verdict, model_used: usedModel, calls: ctx.parts.length } };
  } catch (err) {
    if (err instanceof AnalysisError) {
      await recordGeminiCost(ctx.primary.id, err.usage);
      if (err.message.includes("rejected")) throw new FinalError(err.message);
      if (err.message.includes("not set")) throw new BlockedError(err.message);
    }
    throw err;
  }
}

async function hubspotStage({ enquiry, primary }: Ctx): Promise<StageOutcome> {
  if (!hubspotConfigured()) throw new BlockedError("HubSpot is not configured (HUBSPOT_PRIVATE_APP_TOKEN).");
  const phone = enquiry.fields?.phone ?? primary.fromNumber;
  if (!phone) return { status: "skipped", note: "No phone number, so no contact." };

  const contactId = await upsertContactByPhone({
    phone,
    firstname: enquiry.fields?.name,
    aangan_verdict: enquiry.verdict!,
    aangan_score: enquiry.score,
    aangan_source: "phone",
    aangan_summary: enquiry.brief ?? enquiry.reason ?? "",
    aangan_transcript_url: enquiryUrl(enquiry.id),
  });
  await updateEnquiry(enquiry.id, { hubspotContactId: contactId });

  if (enquiry.verdict === "hot" && !enquiry.hubspotDealId) {
    if (!dealConfig()) throw new BlockedError("Contact saved. Deal needs HUBSPOT_DEAL_PIPELINE_ID and HUBSPOT_DEAL_STAGE_ID (open item 7).");
    const dealId = await createDeal({
      name: `${enquiry.fields?.name ?? phone}: ${enquiry.fields?.project_type ?? "enquiry"}${enquiry.fields?.locality ? `, ${enquiry.fields.locality}` : ""}`,
      contactId,
      summary: enquiry.brief ?? "",
    });
    await updateEnquiry(enquiry.id, { hubspotDealId: dealId });
  }
  return { status: "success" };
}

async function ensureDesigner(enquiry: Enquiry): Promise<Designer> {
  const db = await getDb();
  if (enquiry.designerId) {
    const [d] = await db.select().from(schema.designers).where(eq(schema.designers.id, enquiry.designerId));
    if (d) return d;
  }
  const active = await db.select().from(schema.designers).where(eq(schema.designers.active, true));
  const result = await assignDesigner(enquiry, active);
  if (!result.designer) throw new BlockedError(result.why);
  await updateEnquiry(enquiry.id, { designerId: result.designer.id });
  return result.designer;
}

async function notifyStage({ enquiry, parts }: Ctx): Promise<StageOutcome> {
  if (enquiry.notifiedVerdict === enquiry.verdict) return { status: "skipped", note: `already notified for ${enquiry.verdict}` };
  const lastEnd = callEnd(parts[parts.length - 1]);
  const markSent = (set: Partial<Enquiry>) => {
    const now = new Date();
    return updateEnquiry(enquiry.id, {
      ...set,
      notifiedVerdict: enquiry.verdict,
      notifiedAt: now,
      handoffMs: lastEnd ? Math.max(0, now.getTime() - lastEnd.getTime()) : null,
    });
  };

  if (enquiry.verdict === "hot") {
    const designer = await ensureDesigner(enquiry);
    if (!designer.telegramChatId) throw new BlockedError(`${designer.name} has no Telegram chat id.`);
    if (!telegramConfigured()) throw new BlockedError("Telegram is not configured (TELEGRAM_BOT_TOKEN).");
    const { messageId } = await sendTelegram(designer.telegramChatId, hotLeadMessage(enquiry));
    await markSent({ telegramMessageId: messageId });
    return { status: "success", detail: { channel: "telegram", to: "designer", designer: designer.name } };
  }

  if (enquiry.verdict === "escalate") {
    const chat = process.env.TELEGRAM_ESCALATION_CHAT_ID;
    if (!chat) throw new BlockedError("TELEGRAM_ESCALATION_CHAT_ID (Nikhil) is not set.");
    if (!telegramConfigured()) throw new BlockedError("Telegram is not configured (TELEGRAM_BOT_TOKEN).");
    const { messageId } = await sendTelegram(chat, escalationMessage(enquiry));
    await markSent({ telegramMessageId: messageId });
    return { status: "success", detail: { channel: "telegram", to: "escalation" } };
  }

  // nurture, decline, missed → front desk email.
  const email = frontDeskEmail(enquiry);
  const provider = getEmailProvider();
  const to = process.env.FRONT_DESK_EMAIL || null;
  if (!provider || !to) {
    // Kept on the event so it can be read on the detail screen.
    throw new BlockedError(
      !provider ? "No email provider chosen yet (open item 5). Email recorded here, not sent." : "FRONT_DESK_EMAIL is not set.",
      { channel: "email", email: { ...email, to } },
    );
  }
  const { id } = await provider.send({ ...email, to });
  await markSent({ emailId: id });
  return { status: "success", detail: { channel: "email", provider: provider.name } };
}

async function bookStage({ enquiry, primary }: Ctx): Promise<StageOutcome> {
  if (enquiry.verdict !== "hot") return { status: "skipped", note: `no booking for ${enquiry.verdict}` };
  if (enquiry.calendarEventId) return { status: "skipped", note: "already booked" };
  const designer = await ensureDesigner(enquiry);
  if (!designer.calendarId) throw new BlockedError(`${designer.name} has no calendar id.`);
  if (!calendarConfigured()) throw new BlockedError("Google service account is not configured.");
  const rules = await getSetting("consultation_rules");
  if (!rules) throw new BlockedError("Consultation rules are not set (open item 4).");

  const now = new Date();
  const preferred = enquiry.preferredDateFrom ? istDayStart(enquiry.preferredDateFrom) : null;
  const notBefore = preferred && preferred > now ? preferred : now;
  const horizonEnd = new Date(now.getTime() + rules.horizon_days * 86_400_000);
  const busy = await freeBusy(designer.calendarId, now, horizonEnd);
  const [slot] = findSlots(rules, busy, notBefore, now, 1);
  if (!slot) throw new BlockedError(`No free slot for ${designer.name} within ${rules.horizon_days} days.`);

  const end = new Date(slot.getTime() + rules.duration_minutes * 60_000);
  const who = enquiry.fields?.name ?? enquiry.fields?.phone ?? primary.fromNumber ?? "caller";
  const ev = await createEvent({
    calendarId: designer.calendarId,
    start: slot,
    end,
    summary: `Aangan callback: ${who}${enquiry.fields?.locality ? `, ${enquiry.fields.locality}` : ""}`,
    description: `${enquiry.brief ?? ""}\n\nPhone: ${enquiry.fields?.phone ?? primary.fromNumber ?? "unknown"}\nFlags: ${(enquiry.flags ?? []).join("; ") || "none"}\nFull details: ${enquiryUrl(enquiry.id)}`,
  });
  await updateEnquiry(enquiry.id, { bookedSlot: slot, calendarEventId: ev.id, calendarEventUrl: ev.url });
  return { status: "success", detail: { slot: slot.toISOString() } };
}

// ---------------------------------------------------------------- sweep (cron)

const MAX_ATTEMPTS = 8;
const sweepBackoffMs = (attempt: number) => Math.min(2 ** attempt * 60_000, 60 * 60_000);

/** Re-run enquiries whose latest stage attempt failed (non-final) once their backoff has passed. */
export async function retryDueStages(now = new Date()) {
  const db = await getDb();
  const since = new Date(now.getTime() - 7 * 86_400_000);
  const events = await db
    .select()
    .from(schema.pipelineEvents)
    .where(gte(schema.pipelineEvents.at, since))
    .orderBy(asc(schema.pipelineEvents.at));
  const latest = new Map<string, (typeof events)[number]>();
  for (const e of events) latest.set(`${e.callId}:${e.stage}`, e);
  const due = new Set<string>();
  for (const e of latest.values()) {
    if (e.status !== "failed" || e.detail?.final || e.attempt >= MAX_ATTEMPTS) continue;
    if (now.getTime() - e.at.getTime() >= sweepBackoffMs(e.attempt)) due.add(e.callId);
  }
  for (const callId of due) await processEnquiry(callId);
  return [...due];
}

/** Calls stored but never processed (e.g. the function was stopped before `after()` ran). */
export async function processStranded(now = new Date()) {
  const db = await getDb();
  const rows = await db
    .select({ callId: schema.enquiries.callId })
    .from(schema.enquiries)
    .innerJoin(schema.calls, eq(schema.calls.id, schema.enquiries.callId))
    .where(and(isNull(schema.enquiries.analysedAt), lt(schema.calls.createdAt, new Date(now.getTime() - 2 * 60_000))));
  const stranded: string[] = [];
  for (const r of rows) {
    const [ev] = await db
      .select({ id: schema.pipelineEvents.id })
      .from(schema.pipelineEvents)
      .where(and(eq(schema.pipelineEvents.callId, r.callId), eq(schema.pipelineEvents.stage, "analyse")))
      .limit(1);
    if (!ev) {
      stranded.push(r.callId);
      await processEnquiry(r.callId);
    }
  }
  return stranded;
}
