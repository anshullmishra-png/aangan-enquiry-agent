import { VAANI_VERDICTS, type VaaniVerdict, type Verdict } from "@/lib/db/schema";
import { hasCallerSpeech } from "@/lib/transcript";

// Vaani ranks the lead. This module only reads what Vaani returned and applies the two verdicts the
// app owns: `missed` (no real conversation) and `unclassified` (a label we do not recognise).

export type VaaniRanking = { label: string | null; reason: string | null; score: number | null; raw: Record<string, unknown> };

export type Decision = { verdict: Verdict; reason: string | null; score: number | null; raw: Record<string, unknown> };

const normalise = (label: string) => label.trim().toLowerCase().replace(/[\s-]+/g, "_");

export function isVaaniVerdict(v: string): v is VaaniVerdict {
  return (VAANI_VERDICTS as readonly string[]).includes(v);
}

/** No real conversation: the caller never spoke on any of the enquiry's calls (rule confirmed 2026-10-10). */
export function isMissed(transcripts: (string | null)[]): boolean {
  return !transcripts.some((t) => hasCallerSpeech(t));
}

export function decideVerdict(input: { transcripts: (string | null)[]; ranking: VaaniRanking | null }): Decision {
  const raw = input.ranking?.raw ?? {};
  if (isMissed(input.transcripts)) {
    return { verdict: "missed", reason: "The call connected but there was no conversation.", score: null, raw };
  }
  const label = input.ranking?.label ? normalise(input.ranking.label) : null;
  if (label && isVaaniVerdict(label)) {
    return { verdict: label, reason: input.ranking?.reason ?? null, score: input.ranking?.score ?? null, raw };
  }
  return {
    verdict: "unclassified",
    reason: label
      ? `Vaani returned a label this app does not recognise: "${input.ranking!.label}".${input.ranking?.reason ? ` Vaani's reason: ${input.ranking.reason}` : ""}`
      : "Vaani returned no verdict for this call.",
    score: input.ranking?.score ?? null,
    raw,
  };
}
