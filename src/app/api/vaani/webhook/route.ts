import { NextResponse, after } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/lib/db";
import {
  extractRanking,
  fetchCallDetails,
  findCallInHistory,
  isInbound,
  normalizeVaaniCall,
  vaaniConfigured,
  verifyVaaniSignature,
} from "@/lib/vaani";
import { ingestCall, processEnquiry } from "@/lib/pipeline";

export const maxDuration = 300;

const envelope = z.object({ event: z.string().min(1) }).passthrough();
const started = z.object({ room_name: z.string().min(1), phone_number: z.string().nullish() });
const ended = z.object({ room_name: z.string().min(1), call_duration: z.number().nullish() });
// The docs nest call data under `data`; their sample handler reads it at the top level. Accept both.
const ppData = z
  .object({
    call_id: z.string().nullish(),
    room_name: z.string().nullish(),
    call_duration: z.number().nullish(),
    transcript: z.string().nullish(),
    summary: z.string().nullish(),
    end_reason: z.string().nullish(),
    recording_url: z.string().nullish(),
    dispositions: z.unknown().optional(),
    entities: z.unknown().optional(),
  })
  .passthrough();
const postprocessing = z.object({ call_id: z.string().nullish(), data: ppData.nullish() }).passthrough();

export async function POST(req: Request) {
  const raw = await req.text();
  if (!verifyVaaniSignature(raw, req.headers.get("x-vaani-signature"), req.headers.get("x-vaani-timestamp"))) {
    return NextResponse.json({ error: "invalid signature" }, { status: 401 });
  }
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "invalid json" }, { status: 400 });
  }
  const env = envelope.safeParse(json);
  if (!env.success) return NextResponse.json({ error: "invalid payload" }, { status: 400 });
  const db = await getDb();

  switch (env.data.event) {
    case "call_started": {
      const p = started.safeParse(json);
      if (!p.success) return NextResponse.json({ error: "invalid call_started" }, { status: 400 });
      await db
        .insert(schema.calls)
        .values({ vaaniCallId: p.data.room_name, fromNumber: p.data.phone_number ?? null, startedAt: new Date(), vaaniRaw: { call_started: json } })
        .onConflictDoNothing({ target: schema.calls.vaaniCallId });
      return NextResponse.json({ ok: true });
    }

    case "call_ended": {
      const p = ended.safeParse(json);
      if (!p.success) return NextResponse.json({ error: "invalid call_ended" }, { status: 400 });
      const [row] = await db.select().from(schema.calls).where(eq(schema.calls.vaaniCallId, p.data.room_name));
      if (row && !row.endedAt) {
        await db
          .update(schema.calls)
          .set({
            endedAt: new Date(),
            durationS: p.data.call_duration != null ? Math.round(p.data.call_duration) : row.durationS,
            vaaniRaw: { ...(row.vaaniRaw ?? {}), call_ended: json },
          })
          .where(eq(schema.calls.id, row.id));
      }
      return NextResponse.json({ ok: true });
    }

    case "call_postprocessing": {
      const p = postprocessing.safeParse(json);
      const data = p.success ? (p.data.data ?? ppData.parse(json)) : null;
      const callId = (p.success && p.data.call_id) || data?.call_id || data?.room_name;
      if (!data || !callId) return NextResponse.json({ error: "invalid call_postprocessing" }, { status: 400 });

      const [existing] = await db.select().from(schema.calls).where(eq(schema.calls.vaaniCallId, callId));
      if (existing?.transcript != null) return NextResponse.json({ ok: true, duplicate: true });

      // Respond inside Vaani's 5 s window; fetch details and run the pipeline afterwards.
      after(async () => {
        try {
          const history = vaaniConfigured() ? await findCallInHistory(callId).catch(() => null) : null;
          if (history && !isInbound(history)) return;
          let transcript = data.transcript ?? null;
          let ranking = extractRanking({ dispositions: data.dispositions, entities: data.entities });
          // Fall back to call_details if the webhook lacked the transcript or the ranking.
          if ((!transcript || !ranking.label) && vaaniConfigured()) {
            const details = await fetchCallDetails(callId);
            transcript ??= details.transcription ?? null;
            if (!ranking.label) ranking = extractRanking({ entity: details.entity, conversationEval: details.conversation_eval, evalTag: details.call_eval_tag });
          }
          const result = await ingestCall(
            normalizeVaaniCall({
              callId,
              history,
              transcript,
              durationMsFromWebhook: data.call_duration ?? null,
              fromNumberFromWebhook: existing?.fromNumber ?? null,
              startedAtFromWebhook: existing?.startedAt ?? null,
              summary: data.summary ?? null,
              ranking,
              raw: { call_postprocessing: json, ...(history ? { call_history: history } : {}) },
            }),
          );
          if (!result.duplicate) await processEnquiry(result.primaryCallId, { forceAnalyse: result.merged });
        } catch (err) {
          // No transcript or phone number in logs.
          console.error("vaani webhook processing failed:", err instanceof Error ? err.message : "unknown error");
        }
      });
      return NextResponse.json({ ok: true });
    }

    default:
      // Transfers and other lifecycle events are acknowledged and ignored.
      return NextResponse.json({ ok: true, ignored: env.data.event });
  }
}
