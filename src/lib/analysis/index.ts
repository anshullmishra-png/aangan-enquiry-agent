import type { Analysis } from "./schema";
import { analyseWithGemini, type GeminiUsage } from "./gemini";
import { combineCalls, type CallPart } from "@/lib/transcript";
import type { Verdict } from "@/lib/db/schema";

export type AnalysisResult = { analysis: Analysis; usage: GeminiUsage[]; usedModel: boolean };

const emptyFields: Analysis["fields"] = {
  name: null,
  phone: null,
  locality: null,
  project_type: null,
  scope: null,
  carpet_area: null,
  timeline: null,
  budget_if_volunteered: null,
  decision_maker: null,
  referral: null,
  email_if_given: null,
  email_confirmed: false,
};

/** A missed call has nothing to extract, so it is written up without a model call. */
export function missedWriteUp(fromNumber: string | null): Analysis {
  const who = fromNumber ?? "an unknown number";
  return {
    fields: { ...emptyFields, phone: fromNumber },
    notes: [],
    brief: "The call connected but there was no conversation. Nothing to brief.",
    email: {
      subject: `Missed call from ${who}`.slice(0, 90),
      intro: `A call from ${who} connected but there was no real conversation, so there is nothing to assess. Please call this number back.`,
    },
    preferred_slot: null,
    preferred_date_from: null,
  };
}

/**
 * Gemini write-up for one enquiry (one call, or a primary call plus merged redials, oldest first),
 * given the verdict that Vaani (or the app, for missed/unclassified) has already set.
 */
export async function writeUpEnquiry(input: {
  parts: CallPart[];
  verdict: Verdict;
  verdictReason: string | null;
  vaaniSummary: string | null;
  fromNumber: string | null;
}): Promise<AnalysisResult> {
  if (input.verdict === "missed") return { analysis: missedWriteUp(input.fromNumber), usage: [], usedModel: false };
  const durationS = input.parts.reduce((s, p) => s + (p.durationS ?? 0), 0) || null;
  const { analysis, usage } = await analyseWithGemini({
    transcript: combineCalls(input.parts),
    startedAt: input.parts[0]?.startedAt ?? null,
    durationS,
    callCount: input.parts.length,
    verdict: input.verdict,
    verdictReason: input.verdictReason,
    vaaniSummary: input.vaaniSummary,
  });
  return { analysis, usage, usedModel: true };
}
