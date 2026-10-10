import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { extractRanking, fetchCallDetails, isInbound, listRecentCalls, normalizeVaaniCall, vaaniConfigured } from "@/lib/vaani";
import { ingestCall, processEnquiry } from "@/lib/pipeline";

/** Safety net for missed webhooks: pick up finished inbound calls we have not stored yet. */
export async function pollVaani(): Promise<{ ingested: number }> {
  if (!vaaniConfigured()) return { ingested: 0 };
  const db = await getDb();
  const page = await listRecentCalls(1, 50);
  let ingested = 0;
  for (const c of page.data) {
    if (!isInbound(c) || c.post_processing_status !== "completed") continue;
    const [existing] = await db.select().from(schema.calls).where(eq(schema.calls.vaaniCallId, c.call_id));
    if (existing?.transcript != null) continue;
    const details = await fetchCallDetails(c.call_id);
    const result = await ingestCall(
      normalizeVaaniCall({
        callId: c.call_id,
        history: c,
        transcript: details.transcription ?? "",
        summary: details.summary ?? null,
        ranking: extractRanking({ entity: details.entity ?? c.call_entity, conversationEval: details.conversation_eval, evalTag: details.call_eval_tag ?? c.call_eval_tag }),
        raw: { call_history: c, polled: true },
      }),
    );
    if (!result.duplicate) {
      ingested++;
      await processEnquiry(result.primaryCallId, { forceAnalyse: result.merged });
    }
  }
  return { ingested };
}
