import { and, asc, desc, eq, gte, isNull, lt, ne, or } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import type { BookingStatus, Call, Designer, Enquiry } from "@/lib/db/schema";
import type { NormalizedEnquiry, NormalizedRanking } from "@/lib/enquiry-source";
import { writeUpEnquiry } from "@/lib/analysis";
import { AnalysisError, type GeminiUsage } from "@/lib/analysis/gemini";
import { decideVerdict } from "@/lib/ranking";
import { getSetting } from "@/lib/settings";
import { createDeal, dealConfig, hubspotConfigured, upsertContactByPhone } from "@/lib/integrations/hubspot";
import { sendTelegram, telegramConfigured } from "@/lib/integrations/telegram";
import { EmailError, resendConfigured, sendFrontDeskEmail } from "@/lib/integrations/email";
import { availableTimes, bookInvitee, calendlyConfigured, CalendlyError } from "@/lib/integrations/calendly";
import { BlockedError, FinalError, recordEvent, runStage, type StageOutcome } from "./stage";
import { enquiryUrl, escalationTelegram, frontDeskEmail, superHotTelegram } from "./messages";
import { istDayStart } from "@/lib/time";

export const REDIAL_WINDOW_MS = 15 * 60_000;

const BOOKED_VERDICTS = new Set(["super_hot", "hot"]);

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

  if (existing?.transcript != null) {
    return { callId: existing.id, primaryCallId: existing.mergedIntoCallId ?? existing.id, duplicate: true, merged: false };
  }

  const values = {
    fromNumber: n.fromNumber ?? existing?.fromNumber ?? null,
    startedAt: n.startedAt ?? existing?.startedAt ?? null,
    endedAt: n.endedAt ?? existing?.endedAt ?? null,
    durationS: n.durationS ?? existing?.durationS ?? null,
    transcript: n.transcript ?? "",
    vaaniRaw: { ...(existing?.vaaniRaw ?? {}), ...n.raw, ranking: n.ranking, summary: n.summary },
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

type Ctx = { primary: Call; parts: Call[]; enquiry: Enquiry; designer: Designer | null };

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
  const [designer] = enquiry.designerId ? await db.select().from(schema.designers).where(eq(schema.designers.id, enquiry.designerId)) : [];
  return { primary, parts, enquiry, designer: designer ?? null };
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
 * Steps 4–8 for one enquiry: verdict + write-up, HubSpot, booking, notify, in that order. Each stage
 * is idempotent: it skips work already recorded on the enquiry, so the chain can be replayed.
 * The verdict is saved before the model runs, so a Gemini failure never drops the call.
 */
export async function processEnquiry(primaryCallId: string, opts: { forceAnalyse?: boolean } = {}) {
  let ctx = await loadCtx(primaryCallId);
  await runStage(primaryCallId, "analyse", () => analyseStage(ctx, opts.forceAnalyse ?? false));
  ctx = await loadCtx(primaryCallId);
  if (!ctx.enquiry.verdict) return;

  await runStage(primaryCallId, "hubspot", () => hubspotStage(ctx));
  ctx = await loadCtx(primaryCallId);
  await runStage(primaryCallId, "book", () => bookStage(ctx));
  ctx = await loadCtx(primaryCallId);
  await runStage(primaryCallId, "notify", () => notifyStage(ctx));
}

/** The merged enquiry carries the latest call's ranking (decided 2026-10-10). */
function latestRanking(parts: Call[]): NormalizedRanking | null {
  const last = parts[parts.length - 1];
  return ((last?.vaaniRaw as { ranking?: NormalizedRanking } | null)?.ranking ?? null) as NormalizedRanking | null;
}

async function analyseStage(ctx: Ctx, force: boolean): Promise<StageOutcome> {
  if (ctx.enquiry.analysedAt && !force) return { status: "skipped", note: "already written up" };

  const decision = decideVerdict({ transcripts: ctx.parts.map((p) => p.transcript), ranking: latestRanking(ctx.parts) });
  const verdictChanged = ctx.enquiry.verdict !== decision.verdict;
  await updateEnquiry(ctx.enquiry.id, {
    verdict: decision.verdict,
    verdictReason: decision.reason,
    rankingRaw: decision.raw,
    score: decision.score,
    ...(verdictChanged || !ctx.enquiry.bookingStatus
      ? { bookingStatus: (BOOKED_VERDICTS.has(decision.verdict) ? null : "not_needed") as BookingStatus | null }
      : {}),
  });

  const last = ctx.parts[ctx.parts.length - 1];
  try {
    const { analysis, usage, usedModel } = await writeUpEnquiry({
      parts: ctx.parts.map((p) => ({ startedAt: p.startedAt, durationS: p.durationS, transcript: p.transcript })),
      verdict: decision.verdict,
      verdictReason: decision.reason,
      vaaniSummary: ((last?.vaaniRaw as { summary?: string } | null)?.summary ?? null) as string | null,
      fromNumber: ctx.primary.fromNumber,
    });
    await recordGeminiCost(ctx.primary.id, usage);
    await updateEnquiry(ctx.enquiry.id, {
      fields: { ...analysis.fields, phone: analysis.fields.phone ?? ctx.primary.fromNumber },
      notes: analysis.notes,
      brief: analysis.brief,
      emailDraft: analysis.email,
      preferredSlot: analysis.preferred_slot,
      preferredDateFrom: analysis.preferred_date_from,
      analysedAt: new Date(),
    });
    return { status: "success", detail: { verdict: decision.verdict, model_used: usedModel, calls: ctx.parts.length } };
  } catch (err) {
    if (err instanceof AnalysisError) {
      await recordGeminiCost(ctx.primary.id, err.usage);
      if (err.kind === "rejected") throw new FinalError(`${err.message}. Verdict saved; email goes without the write-up.`);
      if (err.kind === "config") throw new BlockedError(`${err.message}. Verdict saved; email goes without the write-up.`);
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
    ...(enquiry.score != null ? { aangan_score: enquiry.score } : {}),
    aangan_source: "phone",
    aangan_summary: enquiry.brief ?? enquiry.verdictReason ?? "",
    aangan_transcript_url: enquiryUrl(enquiry.id),
  });
  await updateEnquiry(enquiry.id, { hubspotContactId: contactId });

  if (BOOKED_VERDICTS.has(enquiry.verdict!) && !enquiry.hubspotDealId) {
    if (!dealConfig()) throw new BlockedError("Contact saved. Deal needs HUBSPOT_DEAL_PIPELINE_ID and HUBSPOT_DEAL_STAGE_ID (open item 8).");
    const dealId = await createDeal({
      name: `${enquiry.fields?.name ?? phone}: ${enquiry.fields?.project_type ?? "enquiry"}${enquiry.fields?.locality ? `, ${enquiry.fields.locality}` : ""}`,
      contactId,
      summary: enquiry.brief ?? enquiry.verdictReason ?? "",
    });
    await updateEnquiry(enquiry.id, { hubspotDealId: dealId });
  }
  return { status: "success" };
}

/** Hot and super hot leads only. A lead that cannot be booked is marked unbooked, never dropped. */
async function bookStage({ enquiry, primary }: Ctx): Promise<StageOutcome> {
  if (!BOOKED_VERDICTS.has(enquiry.verdict!)) {
    if (enquiry.bookingStatus !== "not_needed") await updateEnquiry(enquiry.id, { bookingStatus: "not_needed" });
    return { status: "skipped", note: `no booking for ${enquiry.verdict}` };
  }
  if (enquiry.bookingStatus === "booked" && enquiry.calendlyEventUri) return { status: "skipped", note: "already booked" };

  const unbooked = async (problem: string, kind: "blocked" | "done" = "done"): Promise<StageOutcome> => {
    await updateEnquiry(enquiry.id, { bookingStatus: "unbooked", bookingProblem: problem });
    if (kind === "blocked") throw new BlockedError(problem);
    return { status: "success", note: `unbooked: ${problem}` };
  };

  const f = enquiry.fields;
  if (!f?.email_if_given || !f.email_confirmed) return unbooked("No confirmed email from the call, so Calendly cannot book it.");
  // Calendly needs a name; with none from the call, the phone number stands in (decided 2026-10-10).
  const inviteeName = f.name ?? f.phone ?? primary.fromNumber;
  if (!inviteeName) return unbooked("No caller name or phone number, and Calendly needs a name to book.");
  if (!calendlyConfigured()) return unbooked("Calendly is not set up (CALENDLY_PAT).", "blocked");
  const eventType = await getSetting("calendly_event_type_uri");
  if (!eventType) return unbooked("The Calendly team event type is not set (setting calendly_event_type_uri).", "blocked");
  const horizon = await getSetting("booking_horizon_days");
  if (!horizon) return unbooked("How far ahead to book is not set (setting booking_horizon_days, open item 6).", "blocked");

  const now = new Date();
  const preferred = enquiry.preferredDateFrom ? istDayStart(enquiry.preferredDateFrom) : null;
  const notBefore = preferred && preferred > now ? preferred : now;
  const horizonEnd = new Date(now.getTime() + horizon * 86_400_000);
  if (notBefore >= horizonEnd) return unbooked(`The caller's preferred date is more than ${horizon} days away.`);

  try {
    const slots = await availableTimes(eventType, notBefore, horizonEnd);
    if (!slots.length) return unbooked(`No free consultation slot in Calendly within ${horizon} days.`);
    const booking = await bookInvitee({ eventTypeUri: eventType, start: slots[0], name: inviteeName, email: f.email_if_given });

    const db = await getDb();
    const [designer] = booking.hostUserUri
      ? await db.select().from(schema.designers).where(eq(schema.designers.calendlyUserUri, booking.hostUserUri))
      : [];
    await updateEnquiry(enquiry.id, {
      bookingStatus: "booked",
      bookingProblem: designer ? null : `Booked, but the host Calendly assigned (${booking.hostName ?? booking.hostUserUri ?? "unknown"}) is not in the designers table.`,
      bookedSlot: booking.startTime,
      calendlyEventUri: booking.eventUri,
      calendlyInviteeUri: booking.inviteeUri,
      designerId: designer?.id ?? null,
    });
    return { status: "success", detail: { slot: booking.startTime.toISOString(), host_mapped: Boolean(designer) } };
  } catch (err) {
    // Record the lead as unbooked now; runStage retries, and the sweep tries again later.
    await updateEnquiry(enquiry.id, {
      bookingStatus: "unbooked",
      bookingProblem: `Calendly booking failed: ${err instanceof Error ? err.message : "unknown error"}`.slice(0, 300),
    });
    if (err instanceof CalendlyError && err.status === 403) throw new BlockedError(err.message);
    throw err;
  }
}

async function notifyStage({ enquiry, parts, designer }: Ctx): Promise<StageOutcome> {
  if (enquiry.notifiedVerdict === enquiry.verdict) return { status: "skipped", note: `already notified for ${enquiry.verdict}` };
  // Booking failed in a retryable way and is still being retried inline: wait for the outcome.
  if (BOOKED_VERDICTS.has(enquiry.verdict!) && enquiry.bookingStatus == null) throw new Error("Booking has not finished yet.");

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
  const unbooked = enquiry.bookingStatus === "unbooked";

  const email = async (reason?: string): Promise<StageOutcome> => {
    if (!resendConfigured()) throw new BlockedError("Resend is not configured (RESEND_API_KEY, RESEND_FROM, FRONT_DESK_EMAIL).");
    const msg = frontDeskEmail({ enquiry, calls: parts, designer, unbooked });
    try {
      const { id } = await sendFrontDeskEmail(msg, `enquiry/${enquiry.id}/${enquiry.verdict}/${unbooked ? "unbooked" : "ok"}`);
      await markSent({ resendEmailId: id });
      return { status: "success", detail: { channel: "email", subject: msg.subject, ...(reason ? { fallback: reason } : {}) } };
    } catch (err) {
      if (err instanceof EmailError && !err.retryable) throw new FinalError(err.message);
      throw err;
    }
  };

  if (enquiry.verdict === "super_hot" && !unbooked) {
    // Booked: Telegram to the designer Calendly assigned. If that can't be delivered, the front desk
    // gets the email instead so the lead is never dropped (confirmed 2026-10-10).
    const problem = !designer
      ? "the assigned host is not mapped to a designer"
      : !designer.telegramChatId
        ? `${designer.name} has no Telegram chat id`
        : !telegramConfigured()
          ? "Telegram is not configured"
          : null;
    if (problem) return email(`Telegram not sent: ${problem}.`);
    const { messageId } = await sendTelegram(designer!.telegramChatId!, superHotTelegram(enquiry));
    await markSent({ telegramMessageId: messageId });
    return { status: "success", detail: { channel: "telegram", to: designer!.name } };
  }

  if (enquiry.verdict === "escalate") {
    const chat = process.env.TELEGRAM_ESCALATION_CHAT_ID;
    if (!chat || !telegramConfigured()) return email("Telegram to Nikhil not configured.");
    const { messageId } = await sendTelegram(chat, escalationTelegram(enquiry));
    await markSent({ telegramMessageId: messageId });
    return { status: "success", detail: { channel: "telegram", to: "escalation" } };
  }

  // hot (booked or [UNBOOKED]), unbooked super_hot, nurture, decline, missed, unclassified.
  return email();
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
    .where(and(isNull(schema.enquiries.verdict), lt(schema.calls.createdAt, new Date(now.getTime() - 2 * 60_000))));
  for (const r of rows) await processEnquiry(r.callId);
  return rows.map((r) => r.callId);
}
