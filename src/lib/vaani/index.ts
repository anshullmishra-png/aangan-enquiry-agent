import crypto from "node:crypto";
import { z } from "zod";
import type { NormalizedEnquiry } from "@/lib/enquiry-source";

// Vaani (vaanivoice.ai). Docs: https://docs.vaanivoice.ai/guides/webhook-setup,
// /api-reference/campaigns/webhooks (signing), /api-reference/call-history, /api-reference/call-details.
// The rest of the app only sees NormalizedEnquiry and the functions below, never the delivery method.

const apiBase = () => process.env.VAANI_API_BASE_URL || "https://api.vaanivoice.ai";

// ---------- Webhook verification ----------

const MAX_SKEW_S = 300;

/** HMAC-SHA256 over `${timestamp}.${rawBody}`, header `X-Vaani-Signature: sha256=<hex>`. */
export function verifyVaaniSignature(rawBody: string, signature: string | null, timestamp: string | null, now = Date.now()): boolean {
  const secret = process.env.VAANI_WEBHOOK_SECRET;
  if (!secret || !signature || !timestamp) return false;
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(now / 1000 - ts) > MAX_SKEW_S) return false;
  const expected = `sha256=${crypto.createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex")}`;
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// ---------- Webhook payloads ----------

const startedEvent = z.object({
  event: z.literal("call_started"),
  room_name: z.string().min(1),
  phone_number: z.string().nullish(),
  status: z.string().nullish(),
});

const endedEvent = z.object({
  event: z.literal("call_ended"),
  room_name: z.string().min(1),
  call_duration: z.number().nullish(), // seconds
  end_reason: z.string().nullish(),
});

const postprocessingData = z
  .object({
    room_name: z.string().nullish(),
    call_id: z.string().nullish(),
    call_duration: z.number().nullish(), // milliseconds
    end_reason: z.string().nullish(),
    summary: z.string().nullish(),
    transcript: z.string().nullish(),
    recording_url: z.string().nullish(),
  })
  .passthrough();

const postprocessingEvent = z.object({
  event: z.literal("call_postprocessing"),
  call_id: z.string().min(1),
  timestamp: z.string().nullish(),
  data: postprocessingData,
});

export const vaaniWebhookSchema = z.union([startedEvent, endedEvent, postprocessingEvent]);
export type VaaniWebhook = z.infer<typeof vaaniWebhookSchema>;

/** Events we do not act on (transfers, outbound-only states) still verify, and are acknowledged. */
export const anyVaaniEvent = z.object({ event: z.string() }).passthrough();

// ---------- REST API ----------

const historyCall = z
  .object({
    call_id: z.string(),
    call_type: z.string().nullish(),
    direction: z.string().nullish(),
    call_status: z.string().nullish(),
    from_number: z.string().nullish(),
    to_number: z.string().nullish(),
    Start_time: z.string().nullish(),
    End_time: z.string().nullish(),
    duration_ms: z.number().nullish(),
    call_cost: z.number().nullish(),
    call_summary: z.string().nullish(),
    post_processing_status: z.string().nullish(),
    call_dialing_at: z.string().nullish(),
    user_picked_up_at: z.string().nullish(),
  })
  .passthrough();
export type VaaniHistoryCall = z.infer<typeof historyCall>;

const historyPage = z.object({
  data: z.array(historyCall),
  pagination: z.object({ has_next: z.boolean() }).passthrough(),
});

const callDetails = z
  .object({
    transcription: z.string().nullish(),
    summary: z.string().nullish(),
    entity: z.unknown().optional(),
    conversation_eval: z.unknown().optional(),
    call_eval_tag: z.string().nullish(),
  })
  .passthrough();

async function vaaniGet<T>(path: string, schema: z.ZodType<T>): Promise<T> {
  const key = process.env.VAANI_API_KEY;
  if (!key) throw new Error("VAANI_API_KEY is not set");
  const res = await fetch(`${apiBase()}${path}`, { headers: { "X-API-Key": key }, cache: "no-store" });
  if (!res.ok) throw new Error(`Vaani ${path.split("?")[0]} returned ${res.status}`);
  return schema.parse(await res.json());
}

export const vaaniConfigured = () => Boolean(process.env.VAANI_API_KEY);

export async function listRecentCalls(page = 1, pageSize = 50) {
  return vaaniGet(`/api/call-history?page=${page}&page_size=${pageSize}`, historyPage);
}

/** call-history has no lookup by id, so we scan the newest pages. */
export async function findCallInHistory(callId: string, maxPages = 3): Promise<VaaniHistoryCall | null> {
  for (let page = 1; page <= maxPages; page++) {
    const res = await listRecentCalls(page, 100);
    const hit = res.data.find((c) => c.call_id === callId);
    if (hit) return hit;
    if (!res.pagination.has_next) break;
  }
  return null;
}

export async function fetchCallDetails(callId: string) {
  return vaaniGet(`/api/call_details/${encodeURIComponent(callId)}`, callDetails);
}

// ---------- Ranking ----------
// Vaani ranks the lead in its post-call analysis: a prompt-based disposition with tags
// (super_hot, hot, nurture, decline, escalate) and a data point for the one-line reason. They arrive in
// call_postprocessing as flat maps, `data.dispositions` and `data.entities`. call_details has `entity`
// but no documented `dispositions`, so the polling path also looks there. Names are configurable.

const verdictKey = () => process.env.VAANI_VERDICT_FIELD || "lead_verdict";
const reasonKey = () => process.env.VAANI_REASON_FIELD || "verdict_reason";
const scoreKey = () => process.env.VAANI_SCORE_FIELD || "";

const asMap = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const asText = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : typeof v === "number" || typeof v === "boolean" ? String(v) : null);

export function extractRanking(sources: { dispositions?: unknown; entities?: unknown; entity?: unknown; conversationEval?: unknown; evalTag?: unknown }) {
  const d = asMap(sources.dispositions);
  const e = { ...asMap(sources.entity), ...asMap(sources.entities) };
  const label = asText(d[verdictKey()]) ?? asText(e[verdictKey()]);
  const reason = asText(e[reasonKey()]) ?? asText(d[reasonKey()]);
  const rawScore = scoreKey() ? (d[scoreKey()] ?? e[scoreKey()]) : undefined;
  const score = rawScore != null && Number.isFinite(Number(rawScore)) ? Math.round(Number(rawScore)) : null;
  const raw = {
    dispositions: sources.dispositions ?? null,
    entities: sources.entities ?? sources.entity ?? null,
    ...(sources.conversationEval ? { conversation_eval: sources.conversationEval } : {}),
    ...(sources.evalTag ? { call_eval_tag: sources.evalTag } : {}),
  };
  return { label, reason, score, raw };
}

// Vaani timestamps in call-history carry no zone in the docs' examples; we treat them as UTC.
const parseTime = (s: string | null | undefined) => {
  if (!s) return null;
  const d = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : `${s}Z`);
  return Number.isNaN(d.getTime()) ? null : d;
};

export const isInbound = (c: VaaniHistoryCall) => /^(incoming|inbound)$/i.test(c.direction ?? c.call_type ?? "");

/** Merge what we know from the webhook, call-history and call_details into one normalised record. */
export function normalizeVaaniCall(input: {
  callId: string;
  history: VaaniHistoryCall | null;
  transcript: string | null;
  durationMsFromWebhook?: number | null;
  fromNumberFromWebhook?: string | null;
  startedAtFromWebhook?: Date | null;
  summary?: string | null;
  ranking: ReturnType<typeof extractRanking> | null;
  raw: Record<string, unknown>;
}): NormalizedEnquiry {
  const h = input.history;
  const startedAt = parseTime(h?.Start_time) ?? input.startedAtFromWebhook ?? null;
  const historyEnd = parseTime(h?.End_time);
  // call-history's duration_ms disagrees with its own start/end times in the docs' example, so prefer
  // the timestamps, then the webhook's call_duration (milliseconds in call_postprocessing).
  const durationS =
    startedAt && historyEnd
      ? Math.round((historyEnd.getTime() - startedAt.getTime()) / 1000)
      : input.durationMsFromWebhook != null
        ? Math.round(input.durationMsFromWebhook / 1000)
        : null;
  const endedAt = historyEnd ?? (startedAt && durationS != null ? new Date(startedAt.getTime() + durationS * 1000) : null);
  const dialing = parseTime(h?.call_dialing_at);
  const picked = parseTime(h?.user_picked_up_at);
  return {
    source: "phone",
    externalId: input.callId,
    fromNumber: h?.from_number ?? input.fromNumberFromWebhook ?? null,
    startedAt,
    endedAt,
    durationS,
    answeredInS: dialing && picked ? Math.max(0, Math.round((picked.getTime() - dialing.getTime()) / 1000)) : null,
    transcript: input.transcript,
    summary: input.summary ?? h?.call_summary ?? null,
    ranking: input.ranking,
    providerCost: h?.call_cost != null ? { quantity: h.call_cost, unit: "vaani_credits" } : null,
    raw: input.raw,
  };
}
