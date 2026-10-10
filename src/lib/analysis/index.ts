import { CRITERIA_KEYS, type Analysis, type Criteria } from "./schema";
import { analyseWithGemini, type GeminiUsage } from "./gemini";
import { combineCalls, hasCallerSpeech, type CallPart } from "@/lib/transcript";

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
};

function missedAnalysis(): Analysis {
  const criteria = Object.fromEntries(
    CRITERIA_KEYS.map((k) => [k, { status: "unclear", evidence: "not discussed" }]),
  ) as Criteria;
  return {
    verdict: "missed",
    score: 0,
    reason: "The call connected but the caller did not speak, so there was nothing to assess. Call them back.",
    headline: "Call connected with no conversation",
    fields: emptyFields,
    criteria,
    flags: [],
    brief: "No conversation took place. The front desk should call this number back.",
    preferred_slot: null,
    preferred_date_from: null,
    pricing_asked: false,
  };
}

/**
 * Analyse one enquiry (one call, or a primary call plus merged redials, oldest first).
 * A call with no caller speech is marked missed without spending a model call.
 */
export async function analyseEnquiry(parts: CallPart[]): Promise<AnalysisResult> {
  if (!parts.some((p) => hasCallerSpeech(p.transcript))) {
    return { analysis: missedAnalysis(), usage: [], usedModel: false };
  }
  const durationS = parts.reduce((s, p) => s + (p.durationS ?? 0), 0) || null;
  const { analysis, usage } = await analyseWithGemini({
    transcript: combineCalls(parts),
    startedAt: parts[0].startedAt,
    durationS,
    callCount: parts.length,
  });
  return { analysis, usage, usedModel: true };
}
